using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Gnezdo.Api.Endpoints;

namespace Gnezdo.Api.Tests;

/// <summary>A machine's folders: NC programs and job files written by the server. Own database (class fixture).</summary>
public sealed class FolderTests(ApiFixture api) : IClassFixture<ApiFixture>, IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("gnezdo-folders-").FullName;

    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }

    private async Task Machines(JsonObject? folders)
    {
        var m = new JsonObject { ["id"] = "p1", ["name"] = "Plasma", ["technology"] = "plasma" };
        if (folders is not null) m["folders"] = folders;
        var put = await api.Client.PutSettingAsync("machines", new JsonObject { ["defaultId"] = "p1", ["list"] = new JsonArray(m) });
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
    }

    [Theory]
    [InlineData("SHEET 1.CNC", "SHEET 1.CNC")]
    [InlineData("NUL", "_NUL")]
    [InlineData("nul.CNC", "_nul.CNC")]
    [InlineData("COM1.CNC", "_COM1.CNC")]
    [InlineData(".CNC", "program.CNC")]
    [InlineData("", "program.nc")]
    [InlineData("26-0412 Brackets.v2.CNC", "26-0412 Brackets.v2.CNC")]
    public void NC_file_names_are_safe_and_keep_their_extension(string name, string expected) =>
        Assert.Equal(expected, Gnezdo.Api.Endpoints.MachineFolders.SafeName(name, "program.nc"));

    [Theory]
    [InlineData("CNC", ".CNC")]
    [InlineData(".CNC", ".CNC")]
    [InlineData("", ".nc")]
    [InlineData("C/N", ".nc")]
    public void A_postprocessor_extension_as_a_file_extension(string ext, string expected) =>
        Assert.Equal(expected, Gnezdo.Api.Endpoints.MachineFolders.ExtOf(ext));

    [Fact]
    public async Task A_name_of_only_dots_gets_the_machine_extension()
    {
        // QA R3-12: "..." was written as program.nc, not with the machine's .CNC
        var dir = Directory.CreateDirectory(Path.Combine(_dir, "dots")).FullName;
        var m = new JsonObject
        {
            ["id"] = "p1", ["name"] = "Plasma", ["technology"] = "plasma",
            ["folders"] = new JsonObject { ["nc"] = dir },
            ["postprocessor"] = new JsonObject { ["name"] = "X", ["extension"] = "CNC", ["source"] = "" },
        };
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PutSettingAsync("machines", new JsonObject { ["defaultId"] = "p1", ["list"] = new JsonArray(m) })).StatusCode);
        var r = await api.Client.PostAsJsonAsync("/api/machines/p1/nc", new { name = "...", content = "G0" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.True(File.Exists(Path.Combine(dir, "program.CNC")));
        Assert.False(File.Exists(Path.Combine(dir, "program.nc")));
    }

    [Fact]
    public void A_long_NC_file_name_is_shortened_with_its_extension_kept()
    {
        var s = Gnezdo.Api.Endpoints.MachineFolders.SafeName(new string('J', 300) + ".CNC", "program.nc");
        Assert.Equal(150, s.Length);
        Assert.EndsWith(".CNC", s);
    }

    [Fact]
    public async Task An_NC_file_is_written_whole_and_writes_of_one_name_wait_for_each_other()
    {
        var dir = Directory.CreateDirectory(Path.Combine(_dir, "whole")).FullName;
        var path = Path.Combine(dir, "SAME.CNC");
        var big = new string('X', 400_000);
        await Task.WhenAll(Enumerable.Range(0, 8).Select(i => Gnezdo.Api.Endpoints.MachineFolders.WriteWholeAsync(path, $"{i}{big}", default)));
        Assert.Equal(400_001, (await File.ReadAllTextAsync(path)).Length);
        Assert.Single(Directory.GetFiles(dir));   // no temporary file left behind
    }

    [Fact]
    public async Task A_folder_is_checked_by_the_server()
    {
        var ok = await (await api.Client.PostAsJsonAsync("/api/folders/check", new { path = _dir })).Content.ReadFromJsonAsync<JsonObject>();
        Assert.True(ok!["ok"]!.GetValue<bool>());
        var missing = await (await api.Client.PostAsJsonAsync("/api/folders/check", new { path = Path.Combine(_dir, "nothere") })).Content.ReadFromJsonAsync<JsonObject>();
        Assert.False(missing!["ok"]!.GetValue<bool>());
        var relative = await (await api.Client.PostAsJsonAsync("/api/folders/check", new { path = "nc" })).Content.ReadFromJsonAsync<JsonObject>();
        Assert.False(relative!["ok"]!.GetValue<bool>());
    }

    [Fact]
    public async Task File_names_with_a_job_name_are_listed_from_the_machines_folders()
    {
        var nc = Directory.CreateDirectory(Path.Combine(_dir, "ncnames")).FullName;
        var jobs = Directory.CreateDirectory(Path.Combine(_dir, "jobnames")).FullName;
        await File.WriteAllTextAsync(Path.Combine(nc, "MIHA2804_1.NCP"), "");
        await File.WriteAllTextAsync(Path.Combine(nc, "OTHER12_1.NCP"), "");
        await File.WriteAllTextAsync(Path.Combine(jobs, "MIHA2805.gnezdo"), "");
        await Machines(new JsonObject { ["nc"] = nc, ["jobs"] = jobs });
        var names = await api.Client.GetFromJsonAsync<JsonArray>("/api/machines/p1/files?prefix=MIHA");
        Assert.Equal(new[] { "MIHA2804_1", "MIHA2805" }, names!.Select(n => n!["name"]!.GetValue<string>()).Order().ToArray());
        Assert.Empty((await api.Client.GetFromJsonAsync<JsonArray>("/api/machines/p1/files?prefix="))!);
        Assert.Empty((await api.Client.GetFromJsonAsync<JsonArray>("/api/machines/nosuch/files?prefix=MIHA"))!);
    }

    [Fact]
    public async Task File_names_with_a_number_only_are_listed_from_the_machines_folders()
    {
        var nc = Directory.CreateDirectory(Path.Combine(_dir, "ncnumbers")).FullName;
        var jobs = Directory.CreateDirectory(Path.Combine(_dir, "jobnumbers")).FullName;
        await File.WriteAllTextAsync(Path.Combine(nc, "0004P1.NCP"), "");
        await File.WriteAllTextAsync(Path.Combine(nc, "MIHA12_1.NCP"), "");
        await File.WriteAllTextAsync(Path.Combine(jobs, "0005.gnezdo"), "");
        await Machines(new JsonObject { ["nc"] = nc, ["jobs"] = jobs });
        var names = await api.Client.GetFromJsonAsync<JsonArray>("/api/machines/p1/files?numbers=true");
        Assert.Equal(new[] { "0004P1", "0005" }, names!.Select(n => n!["name"]!.GetValue<string>()).Order().ToArray());
    }

    [Fact]
    public async Task Post_processed_again_for_another_machine_the_old_programs_are_moved_aside()
    {
        var plasma = Directory.CreateDirectory(Path.Combine(_dir, "plasma")).FullName;
        var laser = Directory.CreateDirectory(Path.Combine(_dir, "laser")).FullName;
        var list = new JsonArray(
            new JsonObject { ["id"] = "p1", ["name"] = "Plasma", ["technology"] = "plasma", ["folders"] = new JsonObject { ["nc"] = plasma } },
            new JsonObject { ["id"] = "l1", ["name"] = "Laser", ["technology"] = "laser", ["folders"] = new JsonObject { ["nc"] = laser } });
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PutSettingAsync("machines", new JsonObject { ["defaultId"] = "p1", ["list"] = list })).StatusCode);
        var part = (await api.Client.GetFromJsonAsync<List<PartDto>>("/api/parts"))![0];
        var job = await (await api.Client.PostAsJsonAsync("/api/jobs", new
        {
            name = "Moved job", machine = "p1", parts = new[] { new { partId = part.Id, qty = 2 } },
        })).Content.ReadFromJsonAsync<JobSavedDto>();
        var id = job!.Id;
        object Sheet(int n, string file) => new { sheet = n, file, parts = new Dictionary<string, int> { [part.Id] = 1 } };

        // on the plasma: 2 sheets, one of them 2 programs (pre-pierce A, B); another program of the folder stays
        foreach (var n in new[] { "MOVED1A.NCP", "MOVED1B.NCP", "MOVED2.NCP", "OTHER.NCP" })
            Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync("/api/machines/p1/nc", new { name = n, content = "%1" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync($"/api/jobs/{id}/sent",
            new { machine = "p1", all = true, sheets = new[] { Sheet(1, "MOVED1A.NCP, MOVED1B.NCP"), Sheet(2, "MOVED2.NCP") } })).StatusCode);

        // nested again for the laser (1 sheet) and post processed there
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync("/api/machines/l1/nc", new { name = "MOVED1.CNC", content = "%1" })).StatusCode);
        var res = await api.Client.PostAsJsonAsync($"/api/jobs/{id}/sent",
            new { machine = "l1", all = true, sheets = new[] { Sheet(1, "MOVED1.CNC") } });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var moved = (await res.Content.ReadFromJsonAsync<JsonObject>())!["moved"]!.AsArray().Select(x => x!.GetValue<string>()).Order().ToArray();
        Assert.Equal(new[] { "Plasma: MOVED1A.NCP", "Plasma: MOVED1B.NCP", "Plasma: MOVED2.NCP" }, moved);

        Assert.Equal(new[] { "OTHER.NCP" }, Directory.GetFiles(plasma).Select(Path.GetFileName).ToArray());
        Assert.Equal(new[] { "MOVED1A.NCP", "MOVED1B.NCP", "MOVED2.NCP" },
            Directory.GetFiles(Path.Combine(plasma, "replaced")).Select(Path.GetFileName).Order().ToArray());
        Assert.Equal(new[] { "MOVED1.CNC" }, Directory.GetFiles(laser).Select(Path.GetFileName).ToArray());

        // the same sheet written again on the same machine, same name: the new program stays
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync("/api/machines/l1/nc", new { name = "MOVED1.CNC", content = "%2" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync($"/api/jobs/{id}/sent",
            new { machine = "l1", all = true, sheets = new[] { Sheet(1, "MOVED1.CNC") } })).StatusCode);
        Assert.Equal("%2", await File.ReadAllTextAsync(Path.Combine(laser, "MOVED1.CNC")));
        Assert.False(Directory.Exists(Path.Combine(laser, "replaced")));
    }

    [Fact]
    public async Task A_jobs_programs_download_archive_and_archived_months_delete()
    {
        var nc = Directory.CreateDirectory(Path.Combine(_dir, "arch-nc")).FullName;
        var list = new JsonArray(new JsonObject { ["id"] = "a1", ["name"] = "Arch laser", ["technology"] = "laser", ["folders"] = new JsonObject { ["nc"] = nc } });
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PutSettingAsync("machines", new JsonObject { ["defaultId"] = "a1", ["list"] = list })).StatusCode);
        var part = (await api.Client.GetFromJsonAsync<List<PartDto>>("/api/parts"))![0];
        var job = await (await api.Client.PostAsJsonAsync("/api/jobs", new
        {
            name = "Archived one", machine = "a1", parts = new[] { new { partId = part.Id, qty = 2 } },
        })).Content.ReadFromJsonAsync<JobSavedDto>();
        var id = job!.Id;
        // never post processed: nothing to download
        Assert.Equal(HttpStatusCode.NotFound, (await api.Client.GetAsync($"/api/jobs/{id}/nc")).StatusCode);

        foreach (var n in new[] { "ARCH1A.CNC", "ARCH1B.CNC", "ARCH2.CNC", "KEEP.CNC" })
            Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync("/api/machines/a1/nc", new { name = n, content = "%" + n })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync($"/api/jobs/{id}/sent", new
        {
            machine = "a1", all = true,
            sheets = new object[] { new { sheet = 1, file = "ARCH1A.CNC, ARCH1B.CNC", parts = new Dictionary<string, int> { [part.Id] = 1 } },
                                    new { sheet = 2, file = "ARCH2.CNC", parts = new Dictionary<string, int> { [part.Id] = 1 } } },
        })).StatusCode);

        static async Task<string[]> Entries(HttpResponseMessage res)
        {
            using var zip = new System.IO.Compression.ZipArchive(await res.Content.ReadAsStreamAsync());
            return zip.Entries.Select(e => e.FullName).Order().ToArray();
        }
        var dl = await api.Client.GetAsync($"/api/jobs/{id}/nc");
        Assert.Equal(HttpStatusCode.OK, dl.StatusCode);
        Assert.Equal(new[] { "ARCH1A.CNC", "ARCH1B.CNC", "ARCH2.CNC" }, await Entries(dl));

        // the list to archive: sent today, this job with 3 programs in the folder
        var from = DateTimeOffset.Now.AddDays(-1); var to = DateTimeOffset.Now.AddDays(1);
        var q = $"from={Uri.EscapeDataString(from.ToString("O"))}&to={Uri.EscapeDataString(to.ToString("O"))}&machine=a1";
        var rows = (await api.Client.GetFromJsonAsync<JsonArray>($"/api/admin/nc-archive?{q}"))!;
        var mine = rows.Single(r => r!["jobId"]!.GetValue<int>() == int.Parse(id));
        Assert.Equal(3, mine!["programs"]!.GetValue<int>());

        var arch = await (await api.Client.PostAsJsonAsync("/api/admin/nc-archive", new { from, to, machine = "a1", jobs = new[] { int.Parse(id) } })).Content.ReadFromJsonAsync<JsonObject>();
        Assert.Equal(3, arch!["moved"]!.GetValue<int>());
        var month = NcArchive.MonthOf(DateTimeOffset.Now);
        Assert.Equal(new[] { "KEEP.CNC" }, Directory.GetFiles(nc).Select(Path.GetFileName).ToArray());
        Assert.Equal(new[] { "ARCH1A.CNC", "ARCH1B.CNC", "ARCH2.CNC" }, Directory.GetFiles(Path.Combine(nc, "archive", month)).Select(Path.GetFileName).Order().ToArray());
        // archived: no longer listed; still downloadable (from the archive)
        Assert.DoesNotContain((await api.Client.GetFromJsonAsync<JsonArray>($"/api/admin/nc-archive?{q}"))!, r => r!["jobId"]!.GetValue<int>() == int.Parse(id));
        Assert.Equal(new[] { "ARCH1A.CNC", "ARCH1B.CNC", "ARCH2.CNC" }, await Entries(await api.Client.GetAsync($"/api/jobs/{id}/nc")));

        // archived months before this month: none; before next month: this one
        Assert.Empty((await api.Client.GetFromJsonAsync<JsonArray>($"/api/admin/nc-archive/old?before={month}&machine=a1"))!);
        var next = DateTime.Now.AddMonths(1).ToString("yyyy-MM");
        var old = (await api.Client.GetFromJsonAsync<JsonArray>($"/api/admin/nc-archive/old?before={next}&machine=a1"))!;
        Assert.Equal(3, old.Single()!["files"]!.GetValue<int>());
        var del = await (await api.Client.PostAsJsonAsync("/api/admin/nc-archive/delete", new { before = next, machine = "a1" })).Content.ReadFromJsonAsync<JsonObject>();
        Assert.Equal(3, del!["files"]!.GetValue<int>());
        Assert.False(Directory.Exists(Path.Combine(nc, "archive", month)));
        Assert.Equal(new[] { "KEEP.CNC" }, Directory.GetFiles(nc).Select(Path.GetFileName).ToArray());
        // all gone: the download says so
        Assert.Equal(HttpStatusCode.NotFound, (await api.Client.GetAsync($"/api/jobs/{id}/nc")).StatusCode);
    }

    [Fact]
    public async Task A_null_character_in_the_address_is_refused_with_a_message_not_a_server_error()
    {
        foreach (var url in new[] { "/api/admin/nc-archive?machine=%00", "/api/admin/nc-archive/old?before=2026-01&machine=a%001", "/api/parts?text=%00" })
        {
            var r = await api.Client.GetAsync(url);
            Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
            Assert.Contains("null character", await r.Content.ReadAsStringAsync());
        }
        // an ordinary address still works
        Assert.Equal(HttpStatusCode.OK, (await api.Client.GetAsync("/api/admin/nc-archive?machine=a1")).StatusCode);
    }

    [Fact]
    public async Task A_job_saved_for_another_machine_moves_its_old_job_file_aside()
    {
        var pj = Directory.CreateDirectory(Path.Combine(_dir, "pjobs")).FullName;
        var lj = Directory.CreateDirectory(Path.Combine(_dir, "ljobs")).FullName;
        var list = new JsonArray(
            new JsonObject { ["id"] = "p1", ["name"] = "Plasma", ["technology"] = "plasma", ["folders"] = new JsonObject { ["jobs"] = pj, ["jobFile"] = true } },
            new JsonObject { ["id"] = "l1", ["name"] = "Laser", ["technology"] = "laser", ["folders"] = new JsonObject { ["jobs"] = lj, ["jobFile"] = true } });
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PutSettingAsync("machines", new JsonObject { ["defaultId"] = "p1", ["list"] = list })).StatusCode);
        var part = (await api.Client.GetFromJsonAsync<List<PartDto>>("/api/parts"))![0];
        File.WriteAllText(Path.Combine(pj, "Unrelated (999999).gnezdo-job.json"), "{}");
        var saved = await (await api.Client.PostAsJsonAsync("/api/jobs", new
        {
            name = "Machine change", machine = "p1", parts = new[] { new { partId = part.Id, qty = 1 } },
        })).Content.ReadFromJsonAsync<JobSavedDto>();
        Assert.True(File.Exists(Path.Combine(pj, $"Machine change ({saved!.Id}).gnezdo-job.json")));

        var put = await api.Client.PutAsJsonAsync($"/api/jobs/{saved.Id}", new
        {
            name = "Machine change", machine = "l1", parts = new[] { new { partId = part.Id, qty = 1 } }, baseModifiedAt = saved.ModifiedAt,
        });
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        Assert.Equal(new[] { "Unrelated (999999).gnezdo-job.json" }, Directory.GetFiles(pj).Select(Path.GetFileName).ToArray());
        Assert.True(File.Exists(Path.Combine(pj, "replaced", $"Machine change ({saved.Id}).gnezdo-job.json")));
        Assert.True(File.Exists(Path.Combine(lj, $"Machine change ({saved.Id}).gnezdo-job.json")));
    }

    [Fact]
    public async Task An_nc_program_goes_to_the_machines_folder_and_a_job_file_when_asked()
    {
        var nc = Directory.CreateDirectory(Path.Combine(_dir, "nc")).FullName;
        var jobs = Directory.CreateDirectory(Path.Combine(_dir, "jobs")).FullName;

        await Machines(null);
        Assert.Equal(HttpStatusCode.Conflict, (await api.Client.PostAsJsonAsync("/api/machines/p1/nc", new { name = "A.NCP", content = "%1" })).StatusCode);

        await Machines(new JsonObject { ["nc"] = nc, ["jobs"] = jobs, ["jobFile"] = true });
        var res = await api.Client.PostAsJsonAsync("/api/machines/p1/nc", new { name = "..\\SHEET 1.NCP", content = "%1\nM30\n" });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var written = Assert.Single(Directory.GetFiles(nc));
        Assert.Equal("%1\nM30\n", await File.ReadAllTextAsync(written));
        Assert.Empty(Directory.GetFiles(_dir));   // nothing outside the folder
        Assert.True((await api.Client.GetFromJsonAsync<JsonObject>("/api/machines/p1/nc/exists?name=..%5CSHEET%201.NCP"))!["exists"]!.GetValue<bool>());
        Assert.False((await api.Client.GetFromJsonAsync<JsonObject>("/api/machines/p1/nc/exists?name=OTHER.NCP"))!["exists"]!.GetValue<bool>());

        var part = (await api.Client.GetFromJsonAsync<List<PartDto>>("/api/parts"))![0];
        var saved = await (await api.Client.PostAsJsonAsync("/api/jobs", new
        {
            name = "Folder job", machine = "p1", parts = new[] { new { partId = part.Id, qty = 2 } },
        })).Content.ReadFromJsonAsync<JobSavedDto>();
        Assert.NotNull(saved!.JobFile);
        Assert.Null(saved.JobFileError);
        var file = JsonNode.Parse(await File.ReadAllTextAsync(saved.JobFile!))!;
        Assert.Equal("gnezdo-job", file["format"]!.GetValue<string>());
        Assert.Equal(2, file["parts"]![0]!["qty"]!.GetValue<int>());

        // not ticked: only the database
        await Machines(new JsonObject { ["nc"] = nc, ["jobs"] = jobs, ["jobFile"] = false });
        var again = await (await api.Client.PutAsJsonAsync($"/api/jobs/{saved.Id}", new
        {
            name = "Folder job", machine = "p1", parts = new[] { new { partId = part.Id, qty = 3 } }, baseModifiedAt = saved.ModifiedAt,
        })).Content.ReadFromJsonAsync<JobSavedDto>();
        Assert.Null(again!.JobFile);
        Assert.Equal(2, JsonNode.Parse(await File.ReadAllTextAsync(saved.JobFile!))!["parts"]![0]!["qty"]!.GetValue<int>());
    }
}
