using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Gnezdo.Api.Data;
using Gnezdo.Api.Desktop;
using Gnezdo.Api.Endpoints;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Gnezdo.Api.Tests;

/// <summary>
/// The desktop build (Gnezdo:Desktop): its data in its own folder (SQLite), no sign-in, the PC's
/// user name. The window and stopping after it closes are tested on the real builds (windows-build.yml).
/// </summary>
public sealed class DesktopTests : IAsyncLifetime
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "gnezdo-desktop-test-" + Guid.NewGuid().ToString("N")[..8]);
    private WebApplicationFactory<Program> _factory = null!;
    private HttpClient _client = null!;

    public Task InitializeAsync()
    {
        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment("Testing");
            b.UseSetting("ConnectionStrings:Gnezdo", "");      // the desktop build picks its own SQLite file
            b.UseSetting("Gnezdo:Desktop", "true");
            b.UseSetting("Gnezdo:DesktopRoot", _root);
            b.UseSetting("Gnezdo:Browser", OperatingSystem.IsWindows() ? @"C:\Windows\System32\whoami.exe" : "/bin/true");
        });
        _client = _factory.CreateClient();
        return Task.CompletedTask;
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    [Fact]
    public async Task Runs_on_its_own_file_without_sign_in()
    {
        var h = (await _client.GetFromJsonAsync<JsonObject>("/api/health"))!;
        Assert.True(h["desktop"]!.GetValue<bool>());
        Assert.False(h["demo"]!.GetValue<bool>());
        Assert.Equal(Environment.UserName, h["user"]!.GetValue<string>());
        Assert.True(File.Exists(Path.Combine(_root, "data", "gnezdo.db")));
        Assert.True(File.Exists(Path.Combine(_root, "data", "desktop.json")));

        var state = (await _client.GetFromJsonAsync<JsonObject>("/api/auth/state"))!;
        Assert.False(state["required"]!.GetValue<bool>());
        // shared settings: the one person may change them
        var put = await _client.PutSettingAsync("machines", new JsonArray());
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _client.GetAsync("/api/parts")).StatusCode);
        // the log is in the desktop's folder too
        Assert.True(Directory.EnumerateFiles(Path.Combine(_root, "logs"), "gnezdo-*.log").Any());
    }

    [Fact]
    public async Task Data_shows_the_folder_and_a_backup_is_a_whole_database()
    {
        var d = (await _client.GetFromJsonAsync<JsonObject>("/api/data"))!;
        Assert.Equal("file", d["kind"]!.GetValue<string>());
        Assert.Equal(_root, d["folder"]!.GetValue<string>());

        await _client.PutSettingAsync("machines", new JsonArray());
        var res = await _client.GetAsync("/api/data/backup");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.StartsWith("gnezdo-backup-", res.Content.Headers.ContentDisposition!.FileName!.Trim('"'));
        var copy = Path.Combine(_root, "copy.db");
        await File.WriteAllBytesAsync(copy, await res.Content.ReadAsByteArrayAsync());
        // a real SQLite database with GNEZDO's tables
        await using var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={copy}");
        await con.OpenAsync();
        await using var cmd = con.CreateCommand();
        cmd.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('Parts', 'Jobs', 'Settings', '__EFMigrationsHistory')";
        Assert.Equal(4L, (long)(await cmd.ExecuteScalarAsync())!);
    }

    [Fact]
    public async Task Automatic_backup_when_due_and_only_the_last_ones_are_kept()
    {
        Assert.Equal(HttpStatusCode.OK, (await _client.PutSettingAsync("backup", new JsonObject { ["everyWeeks"] = 1, ["keep"] = 2 })).StatusCode);
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GnezdoDb>();
        var config = scope.ServiceProvider.GetRequiredService<IConfiguration>();
        var dataDir = _factory.Services.GetRequiredService<DesktopHost>().DataDir;
        var first = await AutoBackup.CheckAsync(db, config, dataDir, TimeProvider.System, default);
        Assert.NotNull(first);
        Assert.StartsWith(AutoBackup.Prefix, Path.GetFileName(first));
        Assert.Null(await AutoBackup.CheckAsync(db, config, dataDir, TimeProvider.System, default));   // not due again for a week

        // older automatic ones: only the newest 2 stay; a Back up now one is never deleted
        var dir = Path.GetDirectoryName(first)!;
        for (var i = 1; i <= 3; i++)
        {
            var f = Path.Combine(dir, $"{AutoBackup.Prefix}old{i}.db");
            await File.WriteAllTextAsync(f, "");
            File.SetLastWriteTimeUtc(f, DateTime.UtcNow.AddDays(-7 * i));
        }
        var mine = Path.Combine(dir, "gnezdo-backup-mine.db");
        await File.WriteAllTextAsync(mine, "");
        File.SetLastWriteTimeUtc(mine, DateTime.UtcNow.AddDays(-60));
        Assert.Equal(2, AutoBackup.Prune(dir, 2));
        Assert.Equal(2, Directory.GetFiles(dir, AutoBackup.Prefix + "*").Length);
        Assert.True(File.Exists(first));
        Assert.True(File.Exists(mine));

        var info = (await _client.GetFromJsonAsync<JsonObject>("/api/data/auto-backup"))!;
        Assert.True(info["available"]!.GetValue<bool>());
        Assert.NotNull(info["last"]);
    }

    [Fact]
    public async Task Start_fresh_backs_up_then_empties_every_table()
    {
        var put = await _client.PutSettingAsync("machines", new JsonArray(1, 2));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        // not without the word
        var no = await _client.PostAsJsonAsync("/api/data/start-fresh", new { confirm = "yes" });
        Assert.Equal(HttpStatusCode.BadRequest, no.StatusCode);
        Assert.Equal("[1,2]", (await _client.GetStringAsync("/api/settings/machines")).Replace(" ", ""));

        var res = await _client.PostAsJsonAsync("/api/data/start-fresh", new { confirm = "DELETE" });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var backup = (await res.Content.ReadFromJsonAsync<JsonObject>())!["backup"]!.GetValue<string>();
        Assert.StartsWith(Path.Combine(_root, "backups"), backup);   // the folder Automatic backup uses too

        // the data is gone, GNEZDO goes on working on the same file
        Assert.Equal("null", await _client.GetStringAsync("/api/settings/machines"));
        Assert.Equal(HttpStatusCode.OK, (await _client.GetAsync("/api/parts")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _client.PutSettingAsync("machines", new JsonArray())).StatusCode);

        // the backup still holds it
        await using var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={backup};Pooling=False");
        await con.OpenAsync();
        await using var cmd = con.CreateCommand();
        cmd.CommandText = "SELECT COUNT(*) FROM Settings WHERE Key = 'machines'";
        Assert.Equal(1L, (long)(await cmd.ExecuteScalarAsync())!);
    }
    [Fact]
    public async Task Tools_folder_hands_over_the_tools_files()
    {
        // nothing there yet: an empty list (the folder is made by Open folder)
        var empty = (await _client.GetFromJsonAsync<JsonObject>("/api/tools/folder"))!;
        Assert.Empty(empty["tools"]!.AsArray());
        Assert.Equal(Path.Combine(_root, "tools"), empty["folder"]!.GetValue<string>());

        var dir = Path.Combine(_root, "tools");
        Directory.CreateDirectory(Path.Combine(dir, "plate"));
        await File.WriteAllTextAsync(Path.Combine(dir, "plate", "tool.json"), "{\"id\":\"plate\"}");
        await File.WriteAllTextAsync(Path.Combine(dir, "plate", "tool.js"), "function parts(v, gz) {}");
        await File.WriteAllTextAsync(Path.Combine(dir, "plate", "notes.txt"), "not handed over");
        Directory.CreateDirectory(Path.Combine(dir, "_off", "old"));                 // _ and . folders: not tools
        Directory.CreateDirectory(Path.Combine(dir, "half"));                        // no tool.json: a problem
        await File.WriteAllTextAsync(Path.Combine(dir, "half", "tool.js"), "x");
        using (var z = System.IO.Compression.ZipFile.Open(Path.Combine(dir, "ring.gnezdo-tool.zip"), System.IO.Compression.ZipArchiveMode.Create))
        {
            await using var w = new StreamWriter(z.CreateEntry("tool.json").Open());
            await w.WriteAsync("{\"id\":\"ring\"}");
        }

        var res = (await _client.GetFromJsonAsync<JsonObject>("/api/tools/folder"))!;
        var tools = res["tools"]!.AsArray();
        Assert.Equal(2, tools.Count);
        var plate = tools.First(t => t!["name"]!.GetValue<string>() == "plate")!;
        Assert.Equal("function parts(v, gz) {}", plate["files"]!["tool.js"]!.GetValue<string>());
        Assert.Null(plate["files"]!["notes.txt"]);
        var ring = tools.First(t => t!["name"]!.GetValue<string>() == "ring.gnezdo-tool.zip")!;
        Assert.Equal("{\"id\":\"ring\"}", ring["files"]!["tool.json"]!.GetValue<string>());
        var problems = res["problems"]!.AsArray();
        Assert.Single(problems);
        Assert.Equal("half", problems[0]!["name"]!.GetValue<string>());

        // added tools live in a setting of their own
        var put = await _client.PutSettingAsync("specialTools", new JsonObject { ["tools"] = new JsonArray() });
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
    }
}
