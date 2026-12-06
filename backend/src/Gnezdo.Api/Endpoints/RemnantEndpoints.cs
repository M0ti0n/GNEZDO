using System.Text.Json.Nodes;
using Gnezdo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Endpoints;

public record RemnantSaveRequest(JsonArray? Items);
public record RemnantDeleteRequest(string[]? Names);

/// <summary>
/// The saved remnants (Process -> Remnant -> SAVE): one list, kept as JSON under the "remnants" key of
/// the settings table until the Stock &amp; remnants page brings its own table. Each remnant is an object
/// the app owns; its "name" (REM_job_S1_1) is the key: saving one of the same name replaces it.
/// </summary>
public static class RemnantEndpoints
{
    private const string Key = "remnants";

    private static async Task<(AppSetting Row, JsonArray List)> LoadAsync(GnezdoDb db, CancellationToken ct)
    {
        var s = await db.Settings.FirstOrDefaultAsync(x => x.Key == Key, ct);
        if (s is null) { s = new AppSetting { Key = Key, Value = "[]" }; db.Settings.Add(s); }
        JsonArray list;
        try { list = JsonNode.Parse(string.IsNullOrWhiteSpace(s.Value) ? "[]" : s.Value) as JsonArray ?? new JsonArray(); }
        catch (System.Text.Json.JsonException) { list = new JsonArray(); }
        return (s, list);
    }

    private static string NameOf(JsonNode? n) => n is JsonObject o && o["name"] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";

    public static void MapRemnantEndpoints(this WebApplication app)
    {
        app.MapGet("/api/remnants", async (GnezdoDb db, CancellationToken ct) =>
        {
            var s = await db.Settings.AsNoTracking().FirstOrDefaultAsync(x => x.Key == Key, ct);
            JsonArray list;
            try { list = JsonNode.Parse(string.IsNullOrWhiteSpace(s?.Value) ? "[]" : s.Value) as JsonArray ?? new JsonArray(); }
            catch (System.Text.Json.JsonException) { list = new JsonArray(); }
            // reserved: the saved jobs not cut yet whose stock takes the remnant ("inJobs", worked out here,
            // never saved): a remnant in a job cannot be picked for another one
            var jobs = await db.Jobs.AsNoTracking()
                .Where(j => j.Status != JobStatus.Cut && j.Stock.Contains("\"remnant\""))
                .Select(j => new { j.Id, j.Name, j.Stock }).ToListAsync(ct);
            var inJobs = new Dictionary<string, List<JsonObject>>();
            foreach (var j in jobs)
            {
                JsonArray? stock;
                try { stock = JsonNode.Parse(j.Stock) as JsonArray; } catch (System.Text.Json.JsonException) { continue; }
                foreach (var name in (stock ?? new JsonArray()).OfType<JsonObject>().Select(o => o["remnant"] is JsonValue v && v.TryGetValue<string>(out var n) ? n : "").Where(n => n.Length > 0).Distinct())
                {
                    if (!inJobs.TryGetValue(name, out var l)) inJobs[name] = l = [];
                    l.Add(new JsonObject { ["id"] = j.Id.ToString(System.Globalization.CultureInfo.InvariantCulture), ["name"] = j.Name });
                }
            }
            foreach (var o in list.OfType<JsonObject>())
            {
                o.Remove("inJobs");
                if (inJobs.TryGetValue(NameOf(o), out var l)) o["inJobs"] = new JsonArray(l.Select(x => (JsonNode)x).ToArray());
            }
            return Results.Content(list.ToJsonString(), "application/json");
        });

        app.MapPost("/api/remnants", async (RemnantSaveRequest r, GnezdoDb db, TimeProvider clock, HttpContext ctx, CancellationToken ct) =>
        {
            var items = (r.Items ?? new JsonArray()).OfType<JsonObject>().Where(o => NameOf(o).Length > 0).ToList();
            if (items.Count == 0) return Results.ValidationProblem(new Dictionary<string, string[]> { ["items"] = ["No remnants to save."] });
            var (row, list) = await LoadAsync(db, ct);
            var names = items.Select(NameOf).ToHashSet();
            var before = list.OfType<JsonObject>().GroupBy(NameOf).ToDictionary(g => g.Key, g => g.Last());
            var kept = list.Where(n => !names.Contains(NameOf(n))).Select(n => n!.DeepClone()).ToList();
            var by = ctx.User.Identity?.Name ?? "";
            var now = clock.GetUtcNow();
            foreach (var o in items)
            {
                var c = (JsonObject)o.DeepClone();
                c.Remove("inJobs");   // worked out when read, not kept
                // saved before (or renamed: it brings its date): keeps when it was saved, gets when it was changed
                var was = before.GetValueOrDefault(NameOf(c))?["savedAt"]?.DeepClone() ?? c["savedAt"]?.DeepClone();
                if (was is null) { c["savedAt"] = now; c.Remove("modifiedAt"); }
                else { c["savedAt"] = was; c["modifiedAt"] = now; }
                if (by.Length > 0 && (was is null || c["savedBy"] is null)) c["savedBy"] = by;
                if (by.Length > 0 && was is not null) c["modifiedBy"] = by;
                kept.Add(c);
            }
            row.Value = new JsonArray(kept.ToArray()).ToJsonString();
            row.ModifiedAt = clock.GetUtcNow();
            row.ModifiedBy = by;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { saved = items.Count, total = kept.Count });
        });

        app.MapPost("/api/remnants/delete", async (RemnantDeleteRequest r, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            var names = (r.Names ?? []).ToHashSet();
            var (row, list) = await LoadAsync(db, ct);
            var kept = list.Where(n => !names.Contains(NameOf(n))).Select(n => n!.DeepClone()).ToList();
            var removed = list.Count - kept.Count;
            row.Value = new JsonArray(kept.ToArray()).ToJsonString();
            row.ModifiedAt = clock.GetUtcNow();
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { removed, total = kept.Count });
        });
    }
}
