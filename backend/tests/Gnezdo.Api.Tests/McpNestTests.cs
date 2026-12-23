using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Gnezdo.Api.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace Gnezdo.Api.Tests;

/// <summary>
/// A nest started by the AI connector: run on the server with a stand-in for the engine (as NestTests), and
/// saved into the job as a new solution. Its own database with the sample data.
/// </summary>
public sealed class McpNestTests : IAsyncLifetime
{
    private const string FakeEngine = """
        import json, os, sys
        req_p, rundir = sys.argv[2], sys.argv[3]
        req = json.load(open(req_p))
        def write(name, obj):
            with open(os.path.join(rundir, name + ".tmp"), "w") as f: json.dump(obj, f)
            os.replace(os.path.join(rundir, name + ".tmp"), os.path.join(rundir, name))
        s0 = req["sheets"][0]
        sheet = {"sheetId": s0["id"], "lengthMm": s0["lengthMm"], "widthMm": s0["widthMm"], "material": s0["material"], "thicknessMm": s0["thicknessMm"],
                 "parts": [{"partId": p["id"], "x": 5 + 300 * i, "y": 5, "angle": 0, "mirror": False} for p in req["parts"] for i in range(p["qty"])]}
        write("result.json", {"state": "done", "sheets": [sheet], "nested": {p["id"]: p["qty"] for p in req["parts"]}, "skipped": [], "valid": True, "errors": []})
        write("progress.json", {"state": "done", "groups": []})
        """;

    private readonly string _dir = Path.Combine(Path.GetTempPath(), "gnezdo-mcp-test-" + Guid.NewGuid().ToString("N")[..8]);
    private WebApplicationFactory<Program> _factory = null!;
    private HttpClient _client = null!;
    private int _id;

    public Task InitializeAsync()
    {
        Directory.CreateDirectory(_dir);
        var script = Path.Combine(_dir, "fake_engine.py");
        File.WriteAllText(script, FakeEngine);
        var solver = Path.Combine(_dir, "packingsolver_irregular");
        File.WriteAllText(solver, "");
        var cs = TestDb.NewConnectionString("gnezdo_mcp");
        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment("Testing");
            TestDb.Use(b, cs);
            b.UseSetting("Gnezdo:SeedSampleData", "true");
            b.UseSetting("Gnezdo:RequireSignIn", "false");
            b.UseSetting("Nesting:Python", OperatingSystem.IsWindows() ? "python" : "python3");
            b.UseSetting("Nesting:Script", script);
            b.UseSetting("Nesting:Solver", solver);
            b.UseSetting("Nesting:RunsDir", Path.Combine(_dir, "runs"));
            b.UseSetting("Diagnostics:Dir", Path.Combine(_dir, "logs"));
        });
        _client = _factory.CreateClient();
        return Task.CompletedTask;
    }

    public async Task DisposeAsync()
    {
        using (var scope = _factory.Services.CreateScope())
            await TestDb.DropAsync(scope.ServiceProvider.GetRequiredService<GnezdoDb>());
        await _factory.DisposeAsync();
        try { Directory.Delete(_dir, true); } catch (IOException) { }
    }

    private async Task<(JsonNode Out, bool Error)> Tool(string key, string name, JsonObject args)
    {
        var r = new HttpRequestMessage(HttpMethod.Post, "/api/mcp")
        {
            Content = JsonContent.Create(new JsonObject { ["jsonrpc"] = "2.0", ["id"] = ++_id, ["method"] = "tools/call", ["params"] = new JsonObject { ["name"] = name, ["arguments"] = args } }),
        };
        r.Headers.Add("Authorization", $"Bearer {key}");
        var res = await (await _client.SendAsync(r)).Content.ReadFromJsonAsync<JsonObject>();
        var text = res!["result"]!["content"]![0]!["text"]!.GetValue<string>();
        return (JsonNode.Parse(text)!, res["result"]!["isError"]!.GetValue<bool>());
    }

    [Fact]
    public async Task A_nest_it_starts_is_saved_into_the_job()
    {
        await _client.PutAsJsonAsync("/api/ai/settings", new { userKeys = true, appKeys = false });
        var key = (await (await _client.PostAsJsonAsync("/api/ai/keys", new { name = "Assistant" })).Content.ReadFromJsonAsync<JsonObject>())!["key"]!.GetValue<string>();

        var (found, _) = await Tool(key, "search_parts", new JsonObject { ["project"] = "26-0412" });
        var part = found["parts"]![0]!;
        // no stock given: the nest adds a sheet from the part list
        var (made, merr) = await Tool(key, "create_job", new JsonObject
        {
            ["name"] = "AI test", ["parts"] = new JsonArray(new JsonObject { ["partId"] = part["partId"]!.GetValue<string>(), ["qty"] = 3 }),
        });
        Assert.False(merr, made.ToJsonString());
        var jobId = made["jobId"]!.GetValue<string>();

        var (run, rerr) = await Tool(key, "start_nest", new JsonObject { ["jobId"] = jobId, ["mode"] = "fast" });
        Assert.False(rerr, run.ToJsonString());
        var runId = run["runId"]!.GetValue<string>();

        JsonNode st = null!;
        for (var i = 0; i < 60; i++)
        {
            await Task.Delay(500);
            (st, _) = await Tool(key, "nest_status", new JsonObject { ["runId"] = runId });
            if (st["state"]!.GetValue<string>() != "running") break;
        }
        Assert.Equal("done", st["state"]!.GetValue<string>());
        Assert.Equal(1, st["solution"]!.GetValue<int>());

        var (job, _) = await Tool(key, "get_job", new JsonObject { ["jobId"] = jobId });
        Assert.Equal("nested", job["status"]!.GetValue<string>());
        Assert.Single(job["stock"]!.AsArray());
        var sol = Assert.Single(job["solutions"]!.AsArray())!;
        Assert.True(sol["shown"]!.GetValue<bool>());
        Assert.Equal(1, sol["sheetCount"]!.GetValue<int>());
        Assert.Equal(3, job["parts"]![0]!["nested"]!.GetValue<int>());

        // GNEZDO's own job: the solution as the job tab saves them
        var saved = (await _client.GetFromJsonAsync<JsonObject>($"/api/jobs/{jobId}"))!;
        Assert.Equal("fast", saved["nest"]!["solutions"]![0]!["mode"]!.GetValue<string>());
        Assert.Equal(saved["nest"]!["solutions"]![0]!["id"]!.GetValue<string>(), saved["nest"]!["selected"]!.GetValue<string>());
    }
}
