using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Gnezdo.Api.Data;
using Gnezdo.Api.Diagnostics;
using Gnezdo.Api.Endpoints;
using Gnezdo.Api.Nesting;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Mcp;

/// <summary>
/// Nests started by the AI connector: run on the server (the same <see cref="NestRunner"/> as the job tab),
/// and when done saved into the job as a new solution (the one shown, when the job had none shown). A job
/// opened in GNEZDO meanwhile is not saved over: the result is reported and left. Kept in memory.
/// </summary>
public sealed class McpNests(NestRunner runner, IServiceScopeFactory scopes, JobLocks locks, DiagLog log)
{
    private sealed class Run
    {
        public required string Id { get; init; }
        public required int JobId { get; init; }
        public required string JobName { get; init; }
        public required string Mode { get; init; }
        public required string By { get; init; }
        public string State { get; set; } = "running";
        public string? Note { get; set; }
        public int Sheets { get; set; }
        public double Seconds { get; set; }
        public int? SolutionNo { get; set; }
    }

    private readonly ConcurrentDictionary<string, Run> _runs = new();

    /// <summary>A number however it is held (a double, an int, a text).</summary>
    private static double Num(JsonNode? n) => JobSetup.Num(n);

    public async Task<JsonNode> StartAsync(GnezdoDb db, int jobId, string mode, AiKeys.Caller who, CancellationToken ct)
    {
        if (runner.Missing() is { } missing) throw new McpTools.ToolError($"Nesting is not available on this server: {missing}");
        var job = await db.Jobs.AsNoTracking().FirstOrDefaultAsync(j => j.Id == jobId, ct) ?? throw new McpTools.ToolError($"There is no job {jobId}.");
        if (locks.HolderOf(jobId) is { } h) throw new McpTools.ToolError($"Job {job.Name} is open in GNEZDO by {h.User}: nest it there, or when it is closed.");
        if (job.CutAt is not null) throw new McpTools.ToolError($"Job {job.Name} is marked as cut.");
        if (_runs.Values.FirstOrDefault(r => r.JobId == jobId && r.State == "running") is { } busy)
            throw new McpTools.ToolError($"A nest of job {job.Name} is already running ({busy.Id}).");
        var (req, stock, stockAdded, why) = await JobSetup.NestRequestAsync(db, job, mode, ct);
        if (req is null) throw new McpTools.ToolError(why ?? "Not nested.");
        // stock made from the part list: saved with the job first, as the job tab does
        if (stockAdded)
        {
            var saved = await db.Jobs.FirstAsync(j => j.Id == jobId, ct);
            saved.Stock = stock.ToJsonString();
            await db.SaveChangesAsync(ct);
        }
        var id = runner.Start(req, who.Name, "ai-connector", who.KeyName);
        var run = new Run { Id = id, JobId = jobId, JobName = job.Name, Mode = mode, By = who.Name };
        _runs[id] = run;
        log.Write("nest", $"AI connector: {mode} nest {id} of job {job.Name} started by {who.Name}", new { job = jobId });
        _ = Task.Run(() => WatchAsync(run));
        return JsonSerializer.SerializeToNode(new
        {
            runId = id, job = job.Name, mode,
            note = (stockAdded ? "No stock: unlimited sheets added from the part list. " : "") +
                   $"Running; {(mode == "fast" ? "about half a minute" : "a few minutes")}. Check it with nest_status.",
        })!;
    }

    private async Task WatchAsync(Run run)
    {
        try
        {
            JsonObject? r;
            while (true)
            {
                await Task.Delay(1000);
                r = runner.Get(run.Id);
                if (r is null) { run.State = "failed"; run.Note = "The server lost the nest (restarted?)."; return; }
                var st = r["state"]?.GetValue<string>();
                if (st is "done" or "stopped" or "error") break;
            }
            run.Seconds = Num(r["seconds"]);
            var result = r["result"] as JsonObject;
            var sheets = (result?["sheets"] as JsonArray)?.Count ?? 0;
            run.Sheets = sheets;
            if (r["state"]?.GetValue<string>() == "error" || result is null || sheets == 0)
            {
                run.State = "failed";
                run.Note = r["error"]?.ToString() ?? (result?["errors"] as JsonArray)?.FirstOrDefault()?.ToString() ?? "No sheets came out.";
                return;
            }
            if (result["valid"] is JsonValue vv && vv.TryGetValue<bool>(out var valid) && !valid)
            {
                run.State = "failed";
                run.Note = $"The layout is not valid ({(result["errors"] as JsonArray)?.FirstOrDefault()?.ToString() ?? "parts overlap"}): not used.";
                return;
            }
            await SaveAsync(run, r, result);
        }
        catch (Exception e)
        {
            run.State = "failed";
            run.Note = e.Message;
            log.Write("error", $"AI connector: nest {run.Id} of job {run.JobName}: {e.Message}", new { job = run.JobId });
        }
    }

    private async Task SaveAsync(Run run, JsonObject r, JsonObject result)
    {
        if (locks.HolderOf(run.JobId) is { } h)
        {
            run.State = "notSaved";
            run.Note = $"Done ({SheetsText(run.Sheets)}), but job {run.JobName} was opened in GNEZDO by {h.User} meanwhile: not saved over it. Nest it again when it is closed.";
            return;
        }
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GnezdoDb>();
        var job = await db.Jobs.AsNoTracking().FirstOrDefaultAsync(j => j.Id == run.JobId);
        if (job is null) { run.State = "failed"; run.Note = "The job was deleted meanwhile."; return; }
        JsonObject nest;
        try { nest = string.IsNullOrWhiteSpace(job.Nest) ? new JsonObject() : JsonNode.Parse(job.Nest) as JsonObject ?? new JsonObject(); }
        catch (JsonException) { nest = new JsonObject(); }
        if (nest["solutions"] is not JsonArray sols) nest["solutions"] = sols = [];
        var no = sols.OfType<JsonObject>().Select(x => (int)Num(x["no"])).DefaultIfEmpty(0).Max() + 1;
        var machines = await JobSetup.MachinesAsync(db, default);
        var machine = machines.Of(job.Machine);
        var id = $"sol{DateTime.UtcNow.Ticks.ToString("x", CultureInfo.InvariantCulture)}";
        sols.Add(new JsonObject
        {
            ["id"] = id, ["no"] = no, ["mode"] = run.Mode, ["origin"] = machine.Origin, ["machine"] = machine.Id,
            ["state"] = r["state"]?.GetValue<string>() == "stopped" ? "stopped" : "done", ["seconds"] = run.Seconds, ["locked"] = new JsonArray(),
            ["result"] = result.DeepClone(),
        });
        // shown: the new one when none was (a person picks another in GNEZDO)
        if (nest["selected"] is not JsonValue sel || !sel.TryGetValue<string>(out var s) || s.Length == 0) nest["selected"] = id;
        var parts = (await db.JobParts.AsNoTracking().Where(jp => jp.JobId == job.Id).OrderBy(jp => jp.No).ToListAsync())
            .Select(jp => new JobPartSave(jp.PartId.ToString(CultureInfo.InvariantCulture), jp.Qty, Math.Max(jp.Qty, jp.QtyMax), jp.No, jp.Material, jp.ThicknessMm)).ToList();
        JsonArray stock;
        try { stock = string.IsNullOrWhiteSpace(job.Stock) ? [] : JsonNode.Parse(job.Stock) as JsonArray ?? []; } catch (JsonException) { stock = []; }
        var res = await JobSave.SaveAsync(job.Id, new JobSaveRequest(job.Name, parts, stock, nest, run.By, job.Machine, job.ModifiedAt),
            db, scope.ServiceProvider.GetRequiredService<TimeProvider>(), default);
        if (res is IValueHttpResult { Value: JobSavedDto })
        {
            run.State = "done";
            run.SolutionNo = no;
            run.Note = $"Saved into job {run.JobName} as solution {no}" + (nest["selected"]?.ToString() == id ? " (shown)." : ". Another solution stays shown; pick it in GNEZDO.");
            log.Write("nest", $"AI connector: nest {run.Id} saved into job {run.JobName} as solution {no} ({SheetsText(run.Sheets)})", new { job = run.JobId });
        }
        else
        {
            run.State = "notSaved";
            run.Note = "Done, but the job changed meanwhile: not saved over it. Nest it again.";
        }
    }

    private static string SheetsText(int n) => n == 1 ? "1 sheet" : $"{n.ToString(CultureInfo.InvariantCulture)} sheets";

    public JsonNode Status(string runId)
    {
        if (!_runs.TryGetValue(runId, out var run)) throw new McpTools.ToolError($"No nest {runId} here (the server keeps them until it restarts).");
        var live = run.State == "running" ? runner.Get(runId) : null;
        return JsonSerializer.SerializeToNode(new
        {
            runId, job = run.JobName, jobId = run.JobId.ToString(CultureInfo.InvariantCulture), mode = run.Mode, state = run.State,
            seconds = Math.Round(run.State == "running" ? Num(live?["seconds"]) : run.Seconds),
            sheets = run.State == "running" ? null : (int?)run.Sheets, solution = run.SolutionNo, note = run.Note,
        })!;
    }
}
