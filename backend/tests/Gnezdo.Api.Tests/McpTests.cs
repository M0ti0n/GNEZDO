using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace Gnezdo.Api.Tests;

/// <summary>
/// The AI connector (MCP at /api/mcp): AI keys as the admin allows them, the protocol's handshake, the tools a
/// key may see, looking at parts and jobs, and preparing a job. Its own database (class fixture).
/// </summary>
public sealed class McpTests(ApiFixture api) : IClassFixture<ApiFixture>
{
    private static int _id;

    private static HttpRequestMessage Rpc(string key, string method, JsonObject? p = null, bool notification = false)
    {
        var body = new JsonObject { ["jsonrpc"] = "2.0", ["method"] = method };
        if (!notification) body["id"] = Interlocked.Increment(ref _id);
        if (p is not null) body["params"] = p;
        var r = new HttpRequestMessage(HttpMethod.Post, "/api/mcp") { Content = JsonContent.Create(body) };
        r.Headers.Add("Authorization", $"Bearer {key}");
        r.Headers.Add("Accept", "application/json, text/event-stream");
        return r;
    }

    private async Task<JsonObject> Call(string key, string method, JsonObject? p = null)
    {
        var res = await api.Client.SendAsync(Rpc(key, method, p));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonObject>())!;
    }

    /// <summary>A tool's answer: its JSON, and whether it is an error.</summary>
    private async Task<(JsonNode Out, bool Error)> Tool(string key, string name, JsonObject args)
    {
        var r = await Call(key, "tools/call", new JsonObject { ["name"] = name, ["arguments"] = args });
        Assert.Null(r["error"]);
        var text = r["result"]!["content"]![0]!["text"]!.GetValue<string>();
        return (JsonNode.Parse(text)!, r["result"]!["isError"]!.GetValue<bool>());
    }

    private async Task<string> NewKey(object body)
    {
        var res = await api.Client.PostAsJsonAsync("/api/ai/keys", body);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonObject>())!["key"]!.GetValue<string>();
    }

    private Task Allow(bool users, bool apps) => api.Client.PutAsJsonAsync("/api/ai/settings", new { userKeys = users, appKeys = apps });

    [Fact]
    public async Task Keys_work_only_as_the_admin_allows()
    {
        // off at the start: no key can be made, and none works
        await Allow(false, false);
        Assert.Equal(HttpStatusCode.BadRequest, (await api.Client.PostAsJsonAsync("/api/ai/keys", new { name = "PC" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.SendAsync(Rpc("gzai_nothing", "ping"))).StatusCode);

        await Allow(true, false);
        var key = await NewKey(new { name = "Office PC" });
        Assert.StartsWith("gzai_", key);
        Assert.Equal("2.0", (await Call(key, "ping"))["jsonrpc"]!.GetValue<string>());

        // listed by name and prefix, never the key itself
        var list = (await api.Client.GetFromJsonAsync<JsonArray>("/api/ai/keys"))!;
        Assert.Contains(list, k => k!["name"]!.GetValue<string>() == "Office PC");
        Assert.DoesNotContain(key, list.ToJsonString());

        // switched off again: refused
        await Allow(false, false);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.SendAsync(Rpc(key, "ping"))).StatusCode);

        // removed: refused even when allowed
        await Allow(true, false);
        var id = list.First(k => k!["name"]!.GetValue<string>() == "Office PC")!["id"]!.GetValue<string>();
        Assert.Equal(HttpStatusCode.NoContent, (await api.Client.DeleteAsync($"/api/ai/keys/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.SendAsync(Rpc(key, "ping"))).StatusCode);
    }

    [Fact]
    public async Task The_handshake_and_the_tools_a_key_sees()
    {
        await Allow(true, true);
        var key = await NewKey(new { name = "Model on the server" });
        var init = await Call(key, "initialize", new JsonObject
        {
            ["protocolVersion"] = "2025-03-26", ["capabilities"] = new JsonObject(),
            ["clientInfo"] = new JsonObject { ["name"] = "test", ["version"] = "1" },
        });
        Assert.Equal("2025-03-26", init["result"]!["protocolVersion"]!.GetValue<string>());
        Assert.Equal("gnezdo", init["result"]!["serverInfo"]!["name"]!.GetValue<string>());
        Assert.NotNull(init["result"]!["capabilities"]!["tools"]);

        // a notification: accepted, no answer
        Assert.Equal(HttpStatusCode.Accepted, (await api.Client.SendAsync(Rpc(key, "notifications/initialized", notification: true))).StatusCode);
        // a method it does not have: the protocol's error
        Assert.Equal(-32601, (await Call(key, "resources/list"))["error"]!["code"]!.GetValue<int>());

        var names = (await Call(key, "tools/list"))["result"]!["tools"]!.AsArray().Select(t => t!["name"]!.GetValue<string>()).ToList();
        Assert.Contains("search_parts", names);
        Assert.Contains("create_job", names);
        Assert.Contains("start_nest", names);

        // an app key that may only look: no preparing tools, and calling one is refused
        var look = await NewKey(new { name = "Workflow app", app = true, prepare = false });
        var lookNames = (await Call(look, "tools/list"))["result"]!["tools"]!.AsArray().Select(t => t!["name"]!.GetValue<string>()).ToList();
        Assert.Contains("get_job", lookNames);
        Assert.DoesNotContain("create_job", lookNames);
        // asked anyway: a tool error that says why (as docs/AI-CONNECTOR.md has it), not "Unknown tool"
        var (refused, isErr) = await Tool(look, "create_job", new JsonObject());
        Assert.True(isErr);
        Assert.Contains("may only look", refused.ToJsonString());
        var unknown = await Call(look, "tools/call", new JsonObject { ["name"] = "no_such_tool", ["arguments"] = new JsonObject() });
        Assert.NotNull(unknown["error"]);
    }

    [Fact]
    public async Task Wrong_arguments_are_told_not_ignored_and_pieces_have_a_limit()
    {
        await Allow(true, false);
        var key = await NewKey(new { name = "Careless" });
        // a filter that is not a number: an error, not every part unfiltered
        var (t, terr) = await Tool(key, "search_parts", new JsonObject { ["thicknessMm"] = "five" });
        Assert.True(terr);
        Assert.Contains("thicknessMm must be a number", t.ToJsonString());
        var (_, lerr) = await Tool(key, "search_parts", new JsonObject { ["limit"] = 1e12 });
        Assert.True(lerr);
        var (_, nerr) = await Tool(key, "search_parts", new JsonObject { ["limit"] = -5 });
        Assert.True(nerr);
        // a guessed argument name: told which ones there are
        var (q, qerr) = await Tool(key, "search_parts", new JsonObject { ["query"] = "plate" });
        Assert.True(qerr);
        Assert.Contains("has no argument query", q.ToJsonString());
        Assert.Contains("text", q.ToJsonString());
        var (st, serr) = await Tool(key, "search_jobs", new JsonObject { ["status"] = "burnt" });
        Assert.True(serr);
        Assert.Contains("cut, nested, draft", st.ToJsonString());
        // a number as text still works ("2,5" and "5")
        var (_, okErr) = await Tool(key, "search_parts", new JsonObject { ["thicknessMm"] = "5", ["limit"] = "3" });
        Assert.False(okErr);

        var (found, _) = await Tool(key, "search_parts", new JsonObject { ["project"] = "26-0412" });
        var partId = found["parts"]![0]!["partId"]!.GetValue<string>();
        var (big, berr) = await Tool(key, "create_job", new JsonObject { ["parts"] = new JsonArray(new JsonObject { ["partId"] = partId, ["qty"] = 1_000_000_000 }) });
        Assert.True(berr);
        Assert.Contains("at most 100000", big.ToJsonString());
        var (_, herr) = await Tool(key, "create_job", new JsonObject
        {
            ["parts"] = new JsonArray(new JsonObject { ["partId"] = partId, ["qty"] = 60000 }, new JsonObject { ["partId"] = partId, ["qty"] = 60000 }),
        });
        Assert.True(herr);   // the same part twice, more in all than the limit
        var (_, merr) = await Tool(key, "create_job", new JsonObject { ["parts"] = new JsonArray(new JsonObject { ["partId"] = partId, ["qty"] = 4, ["qtyMax"] = 2 }) });
        Assert.True(merr);   // qtyMax under qty
    }

    [Fact]
    public async Task Looks_at_parts_and_prepares_a_job()
    {
        await Allow(true, false);
        var key = await NewKey(new { name = "Assistant" });

        var (overview, _) = await Tool(key, "gnezdo_overview", new JsonObject());
        Assert.True(overview["parts"]!.GetValue<int>() > 0);

        var (found, err) = await Tool(key, "search_parts", new JsonObject { ["project"] = "26-0412" });
        Assert.False(err);
        var parts = found["parts"]!.AsArray();
        Assert.NotEmpty(parts);
        var first = parts[0]!;
        var partId = first["partId"]!.GetValue<string>();

        var (part, perr) = await Tool(key, "get_part", new JsonObject { ["partId"] = partId });
        Assert.False(perr);
        Assert.Equal(first["name"]!.GetValue<string>(), part["name"]!.GetValue<string>());

        // a job with the part and a sheet of its material
        var (made, merr) = await Tool(key, "create_job", new JsonObject
        {
            ["parts"] = new JsonArray(new JsonObject { ["partId"] = partId, ["qty"] = 4 }),
            ["stock"] = new JsonArray(new JsonObject
            {
                ["material"] = first["material"]!.GetValue<string>(), ["thicknessMm"] = first["thicknessMm"]!.GetValue<decimal>(),
                ["lengthMm"] = 3000, ["widthMm"] = 1500, ["qty"] = 2,
            }),
        });
        Assert.False(merr, made.ToJsonString());
        var jobId = made["jobId"]!.GetValue<string>();
        Assert.Matches(@"^\d{4,}$", made["name"]!.GetValue<string>());

        // more pieces of the same part: added up
        var (_, aerr) = await Tool(key, "add_parts_to_job", new JsonObject { ["jobId"] = jobId, ["parts"] = new JsonArray(new JsonObject { ["partId"] = partId, ["qty"] = 2 }) });
        Assert.False(aerr);
        var (job, jerr) = await Tool(key, "get_job", new JsonObject { ["jobId"] = jobId });
        Assert.False(jerr);
        Assert.Equal(6, job["parts"]![0]!["qty"]!.GetValue<int>());
        Assert.Single(job["stock"]!.AsArray());
        // saved under the AI key's name (no sign-in here: no user to act as)
        Assert.Equal("AI: Assistant", job["savedBy"]!.GetValue<string>());

        // a part that is not there: the tool says so (not a protocol error)
        var (_, bad) = await Tool(key, "create_job", new JsonObject { ["parts"] = new JsonArray(new JsonObject { ["partId"] = "999999", ["qty"] = 1 }) });
        Assert.True(bad);

        // the job is in GNEZDO's own job search
        var search = (await api.Client.GetFromJsonAsync<JsonNode>($"/api/jobs/{jobId}"))!;
        Assert.Equal(made["name"]!.GetValue<string>(), search["name"]!.GetValue<string>());
    }
}
