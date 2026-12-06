using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace Gnezdo.Api.Tests;

/// <summary>Saved remnants: saved by name (same name replaces), listed, deleted. Own database.</summary>
public sealed class RemnantTests(ApiFixture api) : IClassFixture<ApiFixture>
{
    [Fact]
    public async Task Remnants_are_saved_replaced_by_name_and_deleted()
    {
        Assert.Empty((await api.Client.GetFromJsonAsync<JsonArray>("/api/remnants"))!);
        var save = await api.Client.PostAsJsonAsync("/api/remnants", new
        {
            items = new JsonArray(
                new JsonObject { ["name"] = "REM_job_S1_1", ["areaMm2"] = 1000 },
                new JsonObject { ["name"] = "REM_job_S1_2", ["areaMm2"] = 500 }),
        });
        Assert.Equal(HttpStatusCode.OK, save.StatusCode);
        await api.Client.PostAsJsonAsync("/api/remnants", new { items = new JsonArray(new JsonObject { ["name"] = "REM_job_S1_1", ["areaMm2"] = 900 }) });
        var list = (await api.Client.GetFromJsonAsync<JsonArray>("/api/remnants"))!;
        Assert.Equal(2, list.Count);
        Assert.Equal(900, list.Single(n => n!["name"]!.GetValue<string>() == "REM_job_S1_1")!["areaMm2"]!.GetValue<int>());
        Assert.NotNull(list[0]!["savedAt"]);
        // saved again: keeps when it was first saved, and says when it was changed
        Assert.NotNull(list.Single(n => n!["name"]!.GetValue<string>() == "REM_job_S1_1")!["modifiedAt"]);
        Assert.Null(list.Single(n => n!["name"]!.GetValue<string>() == "REM_job_S1_2")!["modifiedAt"]);

        await api.Client.PostAsJsonAsync("/api/remnants/delete", new { names = new[] { "REM_job_S1_2" } });
        list = (await api.Client.GetFromJsonAsync<JsonArray>("/api/remnants"))!;
        Assert.Equal("REM_job_S1_1", Assert.Single(list)!["name"]!.GetValue<string>());

        Assert.Equal(HttpStatusCode.BadRequest, (await api.Client.PostAsJsonAsync("/api/remnants", new { items = new JsonArray() })).StatusCode);
    }
}

/// <summary>A remnant taken into a saved job's stock is reserved for it (until the job is cut). Own database.</summary>
public sealed class RemnantReserveTests(ApiFixture api) : IClassFixture<ApiFixture>
{
    [Fact]
    public async Task A_remnant_in_a_job_s_stock_is_listed_as_in_that_job_until_the_job_is_cut()
    {
        await api.Client.PostAsJsonAsync("/api/remnants", new { items = new JsonArray(new JsonObject { ["name"] = "REM_res_S1_1", ["areaMm2"] = 1000, ["qty"] = 1 }) });
        var saved = await api.Client.PostAsJsonAsync("/api/jobs", new
        {
            name = "Remnant job",
            parts = Array.Empty<object>(),
            stock = new JsonArray(new JsonObject { ["id"] = "s1", ["source"] = "remnant", ["remnant"] = "REM_res_S1_1", ["material"] = "MS", ["thicknessMm"] = 4, ["lengthMm"] = 1000, ["widthMm"] = 500, ["qty"] = 1, ["unlimited"] = false }),
            modifiedBy = "Test",
        });
        Assert.Equal(HttpStatusCode.Created, saved.StatusCode);
        var jobId = (await saved.Content.ReadFromJsonAsync<JsonObject>())!["id"]!.GetValue<string>();
        async Task<JsonNode> Rem() => (await api.Client.GetFromJsonAsync<JsonArray>("/api/remnants"))!.Single(n => n!["name"]!.GetValue<string>() == "REM_res_S1_1")!;
        var inJobs = (await Rem())["inJobs"]!.AsArray();
        Assert.Equal("Remnant job", Assert.Single(inJobs)!["name"]!.GetValue<string>());
        Assert.Equal(jobId, inJobs[0]!["id"]!.GetValue<string>());
        // saved again with it (as the app reads it): not kept
        await api.Client.PostAsJsonAsync("/api/remnants", new { items = new JsonArray((await Rem()).DeepClone()) });
        Assert.Single((await Rem())["inJobs"]!.AsArray());
        // the job is cut: no longer reserved
        Assert.Equal(HttpStatusCode.OK, (await api.Client.PutAsJsonAsync($"/api/jobs/{jobId}/cut", new { cut = true })).StatusCode);
        Assert.Null((await Rem())["inJobs"]);
    }
}
