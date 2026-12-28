using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Gnezdo.Api.Endpoints;

namespace Gnezdo.Api.Tests;

/// <summary>
/// The status API (/api/v1): API keys, what POST PROCESS records as sent, and a project's parts with
/// where they stand. Its own database (class fixture).
/// </summary>
public sealed class StatusApiTests(ApiFixture api) : IClassFixture<ApiFixture>
{
    [Fact]
    public void Part_names_split_into_drawing_position_and_pieces()
    {
        var a = StatusApi.ParseName("1234-56-78_P2_3kos");
        Assert.Equal(("1234-56-78", "P2", (int?)3), (a.Drawing, a.Position, a.Pieces));
        var b = StatusApi.ParseName("1234-56-78-P3A-2kos");
        Assert.Equal(("1234-56-78", "P3A", (int?)2), (b.Drawing, b.Position, b.Pieces));
        var c = StatusApi.ParseName("1234-56-78ZR_p1");
        Assert.Equal(("1234-56-78ZR", "P1", (int?)null), (c.Drawing, c.Position, c.Pieces));
        var d = StatusApi.ParseName("BRACKET_PANEL_LEFT");
        Assert.Equal(("BRACKET_PANEL_LEFT", "", (int?)null), (d.Drawing, d.Position, d.Pieces));
    }

    [Fact]
    public void Nested_pieces_come_from_the_solution_shown()
    {
        var nest = new JsonObject
        {
            ["selected"] = "b",
            ["solutions"] = new JsonArray(
                new JsonObject { ["id"] = "a", ["result"] = new JsonObject { ["nested"] = new JsonObject { ["7"] = 9 } } },
                new JsonObject
                {
                    ["id"] = "b",
                    ["result"] = new JsonObject
                    {
                        ["sheets"] = new JsonArray(
                            new JsonObject { ["cutNumber"] = 2, ["parts"] = new JsonArray(new JsonObject { ["partId"] = "7" }, new JsonObject { ["partId"] = "8" }) },
                            new JsonObject { ["parts"] = new JsonArray(new JsonObject { ["partId"] = "7" }) }),
                    },
                }),
        };
        var n = StatusApi.NestedOf(nest.ToJsonString());
        Assert.Equal(3, n["7"]);
        Assert.Equal(2, n["8"]);
        Assert.Empty(StatusApi.NestedOf(""));
    }

    private static HttpRequestMessage WithKey(HttpMethod m, string url, string key, object? body = null)
    {
        var r = new HttpRequestMessage(m, url);
        r.Headers.Add(StatusApi.KeyHeader, key);
        if (body is not null) r.Content = JsonContent.Create(body);
        return r;
    }

    private async Task<string> NewKey(string name)
    {
        var res = await api.Client.PostAsJsonAsync("/api/apikeys", new { name });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonObject>())!["key"]!.GetValue<string>();
    }

    [Fact]
    public async Task Without_a_valid_key_nothing_is_shown()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.GetAsync("/api/v1/projects/26-0412")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.SendAsync(WithKey(HttpMethod.Get, "/api/v1", "gz_not_a_key"))).StatusCode);

        var key = await NewKey("Test app");
        Assert.Equal(HttpStatusCode.OK, (await api.Client.SendAsync(WithKey(HttpMethod.Get, "/api/v1", key))).StatusCode);

        // listed by name and prefix, never the key itself; removed, it no longer works
        var list = (await api.Client.GetFromJsonAsync<JsonArray>("/api/apikeys"))!;
        var row = list.First(x => x!["name"]!.GetValue<string>() == "Test app")!;
        Assert.StartsWith(row["prefix"]!.GetValue<string>(), key);
        Assert.DoesNotContain(key, list.ToJsonString());
        Assert.Equal(HttpStatusCode.NoContent, (await api.Client.DeleteAsync($"/api/apikeys/{row["id"]}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.SendAsync(WithKey(HttpMethod.Get, "/api/v1", key))).StatusCode);
    }

    [Fact]
    public async Task The_list_of_projects_has_every_project_with_its_parts()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.GetAsync("/api/v1/projects")).StatusCode);
        var key = await NewKey("Overview app");
        var parts = (await api.Client.GetFromJsonAsync<List<PartDto>>("/api/parts"))!;
        var res = await api.Client.SendAsync(WithKey(HttpMethod.Get, "/api/v1/projects", key));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var list = JsonNode.Parse(await res.Content.ReadAsStringAsync())!["projects"]!.AsArray();
        var codes = list.Select(p => p!["code"]!.GetValue<string>()).ToList();
        Assert.Equal(codes.Distinct().Count(), codes.Count);
        Assert.Equal(codes.OrderBy(c => c, StringComparer.OrdinalIgnoreCase).ThenBy(c => c, StringComparer.Ordinal), codes);
        // every project a part belongs to is there, with as many parts as its own page shows
        foreach (var code in parts.Select(p => p.Project).Where(c => c != "").Distinct())
        {
            var one = list.Single(p => p!["code"]!.GetValue<string>() == code)!;
            var page = JsonNode.Parse(await (await api.Client.SendAsync(WithKey(HttpMethod.Get, $"/api/v1/projects/{Uri.EscapeDataString(code)}", key))).Content.ReadAsStringAsync())!;
            Assert.Equal(page["parts"]!.AsArray().Count, one["parts"]!.GetValue<int>());
            Assert.Equal(page["project"]!["name"]!.GetValue<string>(), one["name"]!.GetValue<string>());
        }
        Assert.Contains("/api/v1/projects ", (await (await api.Client.SendAsync(WithKey(HttpMethod.Get, "/api/v1", key))).Content.ReadAsStringAsync()));
    }

    [Fact]
    public async Task A_project_shows_its_parts_in_jobs_nested_and_sent_and_missing_drawings()
    {
        var key = await NewKey("BOM app");
        var part = (await api.Client.GetFromJsonAsync<List<PartDto>>("/api/parts"))!.First(p => p.Project != "");
        var code = part.Project;

        // a job with 5 of it, 3 nested; sheet 1 (3 of it) post processed, twice: the second replaces the first
        var nest = new JsonObject
        {
            ["selected"] = "s1",
            ["solutions"] = new JsonArray(new JsonObject
            {
                ["id"] = "s1",
                ["result"] = new JsonObject
                {
                    // 3 pieces on the sheet (counted from the sheets as saved)
                    ["sheets"] = new JsonArray(new JsonObject { ["lengthMm"] = 3000, ["widthMm"] = 1500, ["parts"] = new JsonArray(
                        new JsonObject { ["partId"] = part.Id }, new JsonObject { ["partId"] = part.Id }, new JsonObject { ["partId"] = part.Id }) }),
                    ["nested"] = new JsonObject { [part.Id] = 3 },
                },
            }),
        };
        var saved = await api.Client.PostAsJsonAsync("/api/jobs", new
        {
            name = "Status API job",
            parts = new[] { new { partId = part.Id, qty = 5, qtyMax = 5, no = 1 } },
            stock = new JsonArray(),
            nest,
            modifiedBy = "Test",
        });
        Assert.Equal(HttpStatusCode.Created, saved.StatusCode);
        var jobId = (await saved.Content.ReadFromJsonAsync<JsonObject>())!["id"]!.GetValue<string>();
        var report = new { machine = "laser", all = true, sheets = new[] { new { sheet = 1, file = "STATUS_1.nc", parts = new Dictionary<string, int> { [part.Id] = 3 } } } };
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync($"/api/jobs/{jobId}/sent", report)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync($"/api/jobs/{jobId}/sent", report)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await api.Client.PostAsJsonAsync("/api/jobs/999999/sent", report)).StatusCode);

        var res = await api.Client.SendAsync(WithKey(HttpMethod.Get, $"/api/v1/projects/{Uri.EscapeDataString(code)}", key));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        var p = body["parts"]!.AsArray().First(x => x!["id"]!.GetValue<string>() == part.Id)!;
        Assert.True(p["inJobs"]!.GetValue<int>() >= 5);
        Assert.True(p["nested"]!.GetValue<int>() >= 3);
        Assert.Equal(3, p["sent"]!.GetValue<int>());
        Assert.Contains(p["status"]!.GetValue<string>(), new[] { "sent", "partlySent" });
        var line = p["jobs"]!.AsArray().First(j => j!["id"]!.GetValue<string>() == jobId)!;
        Assert.Equal("STATUS_1.nc", line["sheets"]![0]!["file"]!.GetValue<string>());

        // the order's drawings: this one 3 of 10 sent, another never imported
        var name = StatusApi.ParseName(part.Name);
        var check = await api.Client.SendAsync(WithKey(HttpMethod.Post, $"/api/v1/projects/{Uri.EscapeDataString(code)}/check", key, new
        {
            drawings = new object[]
            {
                new { drawing = name.Drawing, position = name.Position, needed = 10 },
                new { drawing = "9999-99-99", position = "P1", needed = 2 },
            },
        }));
        Assert.Equal(HttpStatusCode.OK, check.StatusCode);
        var c = JsonNode.Parse(await check.Content.ReadAsStringAsync())!;
        Assert.True(c["projectFound"]!.GetValue<bool>());
        var items = c["items"]!.AsArray();
        Assert.Equal(7, items[0]!["short"]!.GetValue<int>());
        Assert.Equal("missing", items[1]!["status"]!.GetValue<string>());
        Assert.DoesNotContain(part.Name, c["notInList"]!.AsArray().Select(x => x!.GetValue<string>()));

        // the operator marks the job as cut: its sent pieces count as cut; unmarked, they do not
        var cut = await api.Client.PutAsJsonAsync($"/api/jobs/{jobId}/cut", new { cut = true, by = "Operator" });
        Assert.Equal(HttpStatusCode.OK, cut.StatusCode);
        Assert.Equal("cut", (await cut.Content.ReadFromJsonAsync<JsonObject>())!["status"]!.GetValue<string>());
        async Task<JsonNode> PartNow() => JsonNode.Parse(await (await api.Client.SendAsync(WithKey(HttpMethod.Get, $"/api/v1/projects/{Uri.EscapeDataString(code)}", key))).Content.ReadAsStringAsync())!
            ["parts"]!.AsArray().First(x => x!["id"]!.GetValue<string>() == part.Id)!;
        var after = await PartNow();
        Assert.Equal(3, after["cut"]!.GetValue<int>());
        var cutLine = after["jobs"]!.AsArray().First(j => j!["id"]!.GetValue<string>() == jobId)!;
        Assert.True(cutLine["isCut"]!.GetValue<bool>());
        Assert.Equal("Operator", cutLine["cutBy"]!.GetValue<string>());
        Assert.True(cutLine["sheets"]![0]!["isCut"]!.GetValue<bool>());
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PutAsJsonAsync($"/api/jobs/{jobId}/cut", new { cut = false })).StatusCode);
        Assert.Equal(0, (await PartNow())["cut"]!.GetValue<int>());

        // one sheet at a time: sheet 1 cut (the job's only sheet: the job is cut too), written again unchanged it stays cut
        var sheet = await api.Client.PutAsJsonAsync($"/api/jobs/{jobId}/sheets/1/cut", new { cut = true, by = "Operator" });
        Assert.Equal(HttpStatusCode.OK, sheet.StatusCode);
        Assert.Equal("cut", (await sheet.Content.ReadFromJsonAsync<JsonObject>())!["status"]!.GetValue<string>());
        Assert.Equal(3, (await PartNow())["cut"]!.GetValue<int>());
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync($"/api/jobs/{jobId}/sent", report)).StatusCode);
        Assert.Equal(3, (await PartNow())["cut"]!.GetValue<int>());
        var listed = (await api.Client.GetFromJsonAsync<JsonArray>($"/api/jobs/{jobId}/sent"))!;
        Assert.NotNull(listed[0]!["cutAt"]);
        Assert.Equal(HttpStatusCode.Conflict, (await api.Client.PutAsJsonAsync($"/api/jobs/{jobId}/sheets/2/cut", new { cut = true })).StatusCode);
        var undo = await api.Client.PutAsJsonAsync($"/api/jobs/{jobId}/sheets/1/cut", new { cut = false });
        Assert.Equal("nested", (await undo.Content.ReadFromJsonAsync<JsonObject>())!["status"]!.GetValue<string>());
        Assert.Equal(0, (await PartNow())["cut"]!.GetValue<int>());

        // an unknown project: 404 for its status, every drawing missing in a check
        Assert.Equal(HttpStatusCode.NotFound, (await api.Client.SendAsync(WithKey(HttpMethod.Get, "/api/v1/projects/NO-SUCH-1", key))).StatusCode);
        var none = JsonNode.Parse(await (await api.Client.SendAsync(WithKey(HttpMethod.Post, "/api/v1/projects/NO-SUCH-1/check", key,
            new { drawings = new[] { new { drawing = "1-2-3", position = "", needed = 1 } } }))).Content.ReadAsStringAsync())!;
        Assert.False(none["projectFound"]!.GetValue<bool>());
        Assert.Equal("missing", none["items"]![0]!["status"]!.GetValue<string>());
    }

    [Fact]
    public async Task Only_a_key_made_for_it_marks_a_sheet_as_cut()
    {
        var reads = await NewKey("Only reads");
        var made = await api.Client.PostAsJsonAsync("/api/apikeys", new { name = "Tablet app", markCut = true });
        var marks = (await made.Content.ReadFromJsonAsync<JsonObject>())!["key"]!.GetValue<string>();
        Assert.StartsWith(StatusApi.MarkCutStart, marks);
        var list = (await api.Client.GetFromJsonAsync<JsonArray>("/api/apikeys"))!;
        Assert.True(list.First(x => x!["name"]!.GetValue<string>() == "Tablet app")!["markCut"]!.GetValue<bool>());
        Assert.False(list.First(x => x!["name"]!.GetValue<string>() == "Only reads")!["markCut"]!.GetValue<bool>());

        var part = (await api.Client.GetFromJsonAsync<List<PartDto>>("/api/parts"))!.First(p => p.Project != "");
        async Task<string> Job(string name, string machine, params string[] files)
        {
            var sheets = new JsonArray(files.Select(_ => (JsonNode)new JsonObject { ["lengthMm"] = 3000, ["widthMm"] = 1500, ["parts"] = new JsonArray(new JsonObject { ["partId"] = part.Id }) }).ToArray());
            var saved = await api.Client.PostAsJsonAsync("/api/jobs", new
            {
                name, machine, parts = new[] { new { partId = part.Id, qty = files.Length, qtyMax = files.Length, no = 1 } }, stock = new JsonArray(), modifiedBy = "Test",
                nest = new JsonObject { ["selected"] = "s", ["solutions"] = new JsonArray(new JsonObject { ["id"] = "s", ["result"] = new JsonObject { ["sheets"] = sheets } }) },
            });
            Assert.Equal(HttpStatusCode.Created, saved.StatusCode);
            var id = (await saved.Content.ReadFromJsonAsync<JsonObject>())!["id"]!.GetValue<string>();
            Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync($"/api/jobs/{id}/sent", new { machine, all = true, sheets = files.Select((f, i) => new { sheet = i + 1, file = f, parts = new Dictionary<string, int> { [part.Id] = 1 }, seconds = 3600 }).ToArray() })).StatusCode);
            return id;
        }
        async Task<(HttpStatusCode Code, JsonNode Body)> Mark(object what, string? key = null)
        {
            var r = await api.Client.SendAsync(WithKey(HttpMethod.Put, "/api/v1/sheets/state", key ?? marks, what));
            return (r.StatusCode, JsonNode.Parse(await r.Content.ReadAsStringAsync())!);
        }
        async Task<JsonArray> Sent(string id) => (await api.Client.GetFromJsonAsync<JsonArray>($"/api/jobs/{id}/sent"))!;

        var a = await Job("CUT-A", "laser", "CUTA_1.CNC", "CUTA_2.CNC");
        Assert.Equal(HttpStatusCode.Forbidden, (await Mark(new { file = "CUTA_1.CNC", state = "cut" }, reads)).Code);
        Assert.Null((await Sent(a))[0]!["cutAt"]);
        Assert.Equal(HttpStatusCode.BadRequest, (await Mark(new { file = " ", state = "cut" })).Code);
        Assert.Equal(HttpStatusCode.NotFound, (await Mark(new { file = "CUTA_3.CNC", state = "cut" })).Code);
        Assert.Equal(HttpStatusCode.NotFound, (await Mark(new { file = "UTA_1.CNC", state = "cut" })).Code);   // a part of a name is no name

        // by the program's name; capitals do not matter; the second time changes nothing
        var one = await Mark(new { file = "cuta_1.cnc", state = "cut", by = "Operator 1" });
        Assert.Equal(HttpStatusCode.OK, one.Code);
        Assert.Equal((a, 1, true, "Operator 1 (Tablet app)"), (one.Body["job"]!.GetValue<string>(), one.Body["sheet"]!.GetValue<int>(), one.Body["isCut"]!.GetValue<bool>(), one.Body["cutBy"]!.GetValue<string>()));
        Assert.Equal("Operator 1 (Tablet app)", (await Mark(new { file = "CUTA_1.CNC", state = "cut", by = "Operator 2" })).Body["cutBy"]!.GetValue<string>());
        async Task<string> Status(string id) => JsonNode.Parse(await api.Client.GetStringAsync($"/api/jobs/{id}"))!["status"]!.GetValue<string>();
        Assert.Equal("nested", await Status(a));
        await Mark(new { file = "CUTA_2.CNC", job = a, sheet = 2, state = "cut" });   // all sheets: the job is cut
        Assert.Equal("cut", await Status(a));
        Assert.Equal("Tablet app", (await Sent(a))[1]!["cutBy"]!.GetValue<string>());
        await Mark(new { file = "CUTA_2.CNC", state = "waiting" });
        Assert.Equal("nested", await Status(a));
        Assert.Null((await Sent(a))[1]!["cutAt"]);
        Assert.NotNull((await Sent(a))[0]!["cutAt"]);

        // the same name on two machines: the job says which
        var b = await Job("CUT-B", "plasma", "SAME_1.NC"); var c = await Job("CUT-C", "laser", "SAME_1.NC");
        Assert.Equal(HttpStatusCode.Conflict, (await Mark(new { file = "SAME_1.NC", state = "cut" })).Code);
        Assert.Equal(b, (await Mark(new { file = "SAME_1.NC", job = b, sheet = 1, state = "cut" })).Body["job"]!.GetValue<string>());
        Assert.Null((await Sent(c))[0]!["cutAt"]);

        // a sheet with two programs is cut when the last one is
        var d = await Job("CUT-D", "laser", "TWO_1A.CNC, TWO_1B.CNC");
        var first = await Mark(new { file = "TWO_1A.CNC", state = "cut" });
        Assert.Equal((false, "TWO_1B.CNC"), (first.Body["isCut"]!.GetValue<bool>(), first.Body["waitsFor"]!.GetValue<string>()));
        Assert.True((await Mark(new { file = "TWO_1B.CNC", state = "cut" })).Body["isCut"]!.GetValue<bool>());
        Assert.NotNull((await Sent(d))[0]!["cutAt"]);
        Assert.Equal(HttpStatusCode.BadRequest, (await Mark(new { file = "TWO_1B.CNC", state = "later" })).Code);

        // begun: not cut yet, but the sheet stays as it is; another sheet may change
        var job = await Job("CUT-E", "laser", "RUN_1.CNC", "RUN_2.CNC");
        var begun = await Mark(new { file = "RUN_1.CNC", state = "cutting", by = "Operator 1" });
        Assert.Equal((false, 3600, "Operator 1 (Tablet app)"), (begun.Body["isCut"]!.GetValue<bool>(), begun.Body["seconds"]!.GetValue<int>(), begun.Body["startedBy"]!.GetValue<string>()));
        Assert.Null((await Sent(job))[0]!["cutAt"]);
        Assert.NotNull((await Sent(job))[0]!["startedAt"]);
        async Task<HttpStatusCode> Save(double x1, double x2, int sheets = 2)
        {
            var was = JsonNode.Parse(await api.Client.GetStringAsync($"/api/jobs/{job}"))!;
            JsonNode Sheet(double x) => new JsonObject { ["lengthMm"] = 3000, ["widthMm"] = 1500, ["parts"] = new JsonArray(new JsonObject { ["partId"] = part.Id, ["x"] = x }) };
            var res = await api.Client.PutAsJsonAsync($"/api/jobs/{job}", new
            {
                name = "CUT-E", machine = "laser", parts = new[] { new { partId = part.Id, qty = 2, qtyMax = 2, no = 1 } }, stock = new JsonArray(), modifiedBy = "Test", baseModifiedAt = was["modifiedAt"]!.GetValue<DateTimeOffset>(),
                nest = new JsonObject { ["selected"] = "s", ["solutions"] = new JsonArray(new JsonObject { ["id"] = "s", ["result"] = new JsonObject { ["sheets"] = new JsonArray(new[] { Sheet(x1), Sheet(x2) }.Take(sheets).ToArray()) } }) },
            });
            return res.StatusCode;
        }
        Assert.Equal(HttpStatusCode.UnprocessableEntity, await Save(5, 5));      // sheet 1 has no x in the saved nest
        Assert.Equal(HttpStatusCode.OK, (await Mark(new { file = "RUN_1.CNC", state = "waiting" })).Code);
        Assert.Equal(HttpStatusCode.OK, await Save(5, 5));
        await Mark(new { file = "RUN_1.CNC", state = "cutting" });
        Assert.Equal(HttpStatusCode.OK, await Save(5, 9));                       // the other sheet
        Assert.Equal(HttpStatusCode.UnprocessableEntity, await Save(6, 9));
        await Mark(new { file = "RUN_2.CNC", state = "cutting" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, await Save(5, 9, 1));   // a sheet being cut is not deleted
        Assert.Equal(HttpStatusCode.NoContent, (await api.Client.DeleteAsync($"/api/jobs/{job}/sheets/2/start")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, await Save(5, 9, 1));
        // every sheet post processed: one being cut keeps its record
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PostAsJsonAsync($"/api/jobs/{job}/sent", new { machine = "laser", all = true, sheets = Array.Empty<object>() })).StatusCode);
        Assert.Equal("RUN_1.CNC", (await Sent(job)).Single()!["file"]!.GetValue<string>());
        // neither "Not cut" for the whole job nor deleting jobs takes it from under the operator's hands
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PutAsJsonAsync($"/api/jobs/{job}/cut", new { cut = false })).StatusCode);
        Assert.NotNull((await Sent(job)).Single()!["startedAt"]);
        var deleted = await api.Client.PostAsJsonAsync("/api/admin/jobs/delete", new { ids = new[] { job } });
        if (deleted.StatusCode == HttpStatusCode.OK)   // only an admin of the server build may
        {
            var left = JsonNode.Parse(await deleted.Content.ReadAsStringAsync())!;
            Assert.Empty(left["deleted"]!.AsArray());
            Assert.Contains("being cut", left["open"]![0]!["by"]!.GetValue<string>());
        }
        // cut: it counts now
        Assert.True((await Mark(new { file = "RUN_1.CNC", state = "cut" })).Body["isCut"]!.GetValue<bool>());
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PutAsJsonAsync($"/api/jobs/{job}/cut", new { cut = false })).StatusCode);
        Assert.Null((await Sent(job)).Single()!["startedAt"]);
    }

    [Fact]
    public async Task The_home_page_shows_a_job_nested_once_every_part_is_nested_and_every_sheet_post_processed()
    {
        var part = (await api.Client.GetFromJsonAsync<List<PartDto>>("/api/parts"))!.First();
        JsonObject Nest(int n) => new()
        {
            ["selected"] = "s1",
            ["solutions"] = new JsonArray(new JsonObject
            {
                ["id"] = "s1",
                ["result"] = new JsonObject
                {
                    // n pieces on two sheets (counted from the sheets as saved): n - 1 and 1
                    ["sheets"] = new JsonArray(
                        new JsonObject { ["lengthMm"] = 3000, ["widthMm"] = 1500, ["parts"] = new JsonArray(Enumerable.Range(0, n - 1).Select(_ => (JsonNode)new JsonObject { ["partId"] = part.Id }).ToArray()) },
                        new JsonObject { ["lengthMm"] = 3000, ["widthMm"] = 1500, ["parts"] = new JsonArray(new JsonObject { ["partId"] = part.Id }) }),
                    ["nested"] = new JsonObject { [part.Id] = n },
                },
            }),
        };
        async Task<string> Save(string name, JsonObject nest)
        {
            var res = await api.Client.PostAsJsonAsync("/api/jobs", new
            {
                name, parts = new[] { new { partId = part.Id, qty = 4, qtyMax = 4, no = 1, thicknessMm = 7.5m } }, stock = new JsonArray(), nest, modifiedBy = "Test",
            });
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return (await res.Content.ReadFromJsonAsync<JsonObject>())!["id"]!.GetValue<string>();
        }
        var whole = await Save("HOME_DONE", Nest(4));
        var short_ = await Save("HOME_SHORT", Nest(3));
        Task Sent(string id, params int[] sheets) => api.Client.PostAsJsonAsync($"/api/jobs/{id}/sent",
            new { machine = "laser", all = false, sheets = sheets.Select(n => new { sheet = n, file = $"H_{n}.nc", parts = new Dictionary<string, int> { [part.Id] = 2 } }).ToArray() });

        async Task<JsonNode> Row(string id) => (await api.Client.GetFromJsonAsync<JsonArray>("/api/jobs/recent?take=50"))!.First(j => j!["id"]!.GetValue<string>() == id)!;
        Assert.False((await Row(whole))["done"]!.GetValue<bool>());                 // nested, not post processed
        await Sent(whole, 1);
        Assert.False((await Row(whole))["done"]!.GetValue<bool>());                 // one sheet of two
        await Sent(whole, 2);
        Assert.True((await Row(whole))["done"]!.GetValue<bool>());
        await Sent(short_, 1, 2);
        Assert.False((await Row(short_))["done"]!.GetValue<bool>());                // 3 of 4 nested

        // the job's own thickness, with the part's material
        var kinds = (await Row(whole))["kinds"]!.AsArray();
        Assert.Equal(7.5m, Assert.Single(kinds)!["thicknessMm"]!.GetValue<decimal>());
        Assert.Equal(part.Material, kinds[0]!["material"]!.GetValue<string>());
    }
}
