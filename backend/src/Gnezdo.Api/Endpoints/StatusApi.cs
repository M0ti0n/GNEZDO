using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Gnezdo.Api.Auth;
using Gnezdo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Endpoints;

public record ApiKeyCreate(string? Name, bool MarkCut = false);
/// <summary>Seconds: how long the machine cuts this sheet once, as Simulation plays it.</summary>
public record SentSheet(int Sheet, string? File, Dictionary<string, int>? Parts, int? Seconds = null);
public record SentReport(string? Machine, bool All, IReadOnlyList<SentSheet>? Sheets, string? SentBy);
public record CheckItem(string? Drawing, string? Position, int? Needed);
public record CheckRequest(IReadOnlyList<CheckItem>? Drawings);
public record JobCutRequest(bool Cut, string? By);
/// <summary>State: waiting, cutting or cut.</summary>
public record SheetStateRequest(string? File, string? Job, int? Sheet, string? State, string? By);

/// <summary>
/// The status API (/api/v1): other apps (a BOM app, a workflow overview) see which parts of an
/// order are in GNEZDO, in jobs, nested and sent to a machine, and which drawings never got imported.
/// They sign in with an API key (header X-Api-Key) an admin makes in Settings → Administration; nothing can be
/// changed through it, but for one thing: a key made with "may mark sheets as cut" says that a sheet is cut,
/// or not after all (an app for the operators at the machines), or that cutting it has begun. "Sent" comes from POST PROCESS: every NC program written for a sheet of a saved
/// job is recorded (POST /api/jobs/{id}/sent, by the app itself).
/// See docs/STATUS-API.md.
/// </summary>
public static partial class StatusApi
{
    public const string KeyHeader = "X-Api-Key";
    /// <summary>A key that may also mark sheets as cut starts with this. The key's own start says it (it is kept, and the
    /// hash is of the whole key), so a read-only key cannot be turned into one.</summary>
    public const string MarkCutStart = "gzcut_";

    public static string HashOf(string key) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(key.Trim())));

    // ------------------------------------------------------------------ part names

    /// <summary>A part name as the drawings name laser parts: {drawing}_{BOM position}_{pieces}kos
    /// (1234-56-78_P2_3kos; "-" also between them). Without a position: the whole name is the drawing.</summary>
    public sealed record NameParts(string Drawing, string Position, int? Pieces);

    [GeneratedRegex(@"^(?<d>.+?)[_-](?<p>P\d+[A-Z]*)(?:[_-](?<n>\d+)\s*(?:kos|kom|pcs)?)?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex NameRx();

    public static NameParts ParseName(string name)
    {
        var t = name.Trim();
        var m = NameRx().Match(t);
        if (!m.Success) return new NameParts(t, "", null);
        int? n = m.Groups["n"].Success && int.TryParse(m.Groups["n"].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var k) ? k : null;
        return new NameParts(m.Groups["d"].Value.Trim(), m.Groups["p"].Value.ToUpperInvariant(), n);
    }

    private static string Norm(string? s) => (s ?? "").Trim().Replace(" ", "", StringComparison.Ordinal).ToUpperInvariant();

    // ------------------------------------------------------------------ what a job's nest holds

    /// <summary>Pieces per part id of a job's saved nest (the solution shown), else empty.</summary>
    /// <summary>The solution shown (else the last one) and its sheets.</summary>
    private static (JsonNode? Result, JsonArray? Sheets) Shown(JsonNode? nest)
    {
        JsonNode? result = nest?["result"];
        if (result is null && nest?["solutions"] is JsonArray { Count: > 0 } all)
        {
            var selected = nest["selected"]?.GetValueKind() == JsonValueKind.String ? nest["selected"]!.GetValue<string>() : null;
            var shown = all.FirstOrDefault(s => s?["id"]?.GetValueKind() == JsonValueKind.String && s["id"]!.GetValue<string>() == selected) ?? all[^1];
            result = shown?["result"];
        }
        return (result, result?["sheets"] as JsonArray ?? nest?["sheets"] as JsonArray);
    }

    /// <summary>What lies on a sheet and where, to see whether it changed: its size and each part's place.</summary>
    private static string LayoutOf(JsonNode? sheet)
    {
        static string N(JsonNode? n) => n is JsonValue v && v.TryGetValue<double>(out var d) ? Math.Round(d, 2).ToString("0.##", CultureInfo.InvariantCulture) : n is JsonValue w && w.TryGetValue<string>(out var t) ? t : n is JsonValue b && b.TryGetValue<bool>(out var x) ? x ? "1" : "" : "";
        var parts = (sheet?["parts"] as JsonArray ?? []).Select(p => $"{N(p?["partId"])} {N(p?["x"])} {N(p?["y"])} {N(p?["angle"])} {N(p?["mirror"])}").Order(StringComparer.Ordinal);
        return $"{N(sheet?["material"])} {N(sheet?["thicknessMm"])} {N(sheet?["lengthMm"])} {N(sheet?["widthMm"])} {N(sheet?["cutNumber"])}|{string.Join('|', parts)}";
    }

    /// <summary>Sheets an operator began to cut that a save would change (or take away, or number anew); null: none.</summary>
    internal static async Task<string?> ChangedWhileCutAsync(GnezdoDb db, Job job, JsonNode? next, CancellationToken ct)
    {
        var rows = await db.NcSent.AsNoTracking().Where(s => s.JobId == job.Id && s.StartedAt != null).OrderBy(s => s.Sheet).ToListAsync(ct);
        if (rows.Count == 0) return null;
        JsonNode? before;
        try { before = JsonNode.Parse(job.Nest.Length > 0 ? job.Nest : "{}"); } catch (JsonException) { return null; }
        JsonArray? was = Shown(before).Sheets, now = Shown(next).Sheets;
        foreach (var r in rows)
        {
            if (was is null || r.Sheet > was.Count) continue;   // the saved nest does not hold it any more
            if (now is not null && r.Sheet <= now.Count && LayoutOf(was[r.Sheet - 1]) == LayoutOf(now[r.Sheet - 1])) continue;
            return r.CutAt is null
                ? $"Sheet {r.Sheet} is being cut ({r.StartedBy}, since {ShopTime.Clock(r.StartedAt)}), so it cannot be changed, deleted or get another number. Put it back as it was, or save as a new job (SAVE AS)."
                : $"Sheet {r.Sheet} is cut ({r.CutBy}), so it cannot be changed, deleted or get another number. Put it back as it was, save as a new job (SAVE AS), or mark it as not cut in Job search.";
        }
        return null;
    }

    public static Dictionary<string, int> NestedOf(string nestJson)
    {
        var out_ = new Dictionary<string, int>();
        if (string.IsNullOrWhiteSpace(nestJson)) return out_;
        JsonNode? nest;
        try { nest = JsonNode.Parse(nestJson); } catch (JsonException) { return out_; }
        var (result, sheets) = Shown(nest);
        // counted from the sheets as saved (Manual nest changes them, not the nest's own "nested" count); that
        // count only for a nest saved without its sheets
        if ((sheets is null || sheets.Count == 0) && result?["nested"] is JsonObject counted)
        {
            foreach (var (k, v) in counted) if (v is JsonValue jv && jv.TryGetValue<double>(out var d)) out_[k] = (int)Math.Round(d);
            return out_;
        }
        foreach (var sh in sheets ?? new JsonArray())
        {
            var times = sh?["cutNumber"] is JsonValue c && c.TryGetValue<double>(out var cn) && cn >= 1 ? (int)cn : 1;
            foreach (var p in sh?["parts"] as JsonArray ?? new JsonArray())
                if (p?["partId"] is JsonValue id && id.TryGetValue<string>(out var pid)) out_[pid] = out_.GetValueOrDefault(pid) + times;
        }
        return out_;
    }

    private static Dictionary<string, int> PartsOf(string json)
    {
        try { return JsonSerializer.Deserialize<Dictionary<string, int>>(json) ?? []; }
        catch (JsonException) { return []; }
    }

    // ------------------------------------------------------------------ the status of a project's parts

    public sealed record SheetSent(int Sheet, string File, string Machine, int Pieces, DateTimeOffset SentAt, string SentBy,
        bool IsCut, DateTimeOffset? CutAt, string CutBy,
        /// <summary>the operator began to cut it: not cut yet, but no longer to be changed</summary>
        bool IsCutting = false, DateTimeOffset? StartedAt = null, int? Seconds = null);
    public sealed record JobLine(string Id, string Name, string Machine, int Qty, int Nested, int Sent,
        /// <summary>marked as cut by the operator: its pieces (sent, else nested) count as cut</summary>
        bool IsCut, DateTimeOffset? CutAt, string CutBy, int Cut, DateTimeOffset ModifiedAt, IReadOnlyList<SheetSent> Sheets);
    public sealed record PartStatus(
        string Id, string Name, string Drawing, string Position, int? PiecesPerDrawing, int Qty, string Material, decimal ThicknessMm,
        DateTimeOffset ImportedAt, int InJobs, int Nested, int Sent, DateTimeOffset? LastSentAt, int Cut,
        /// <summary>imported | inJob | nested | partlySent | sent | partlyCut | cut</summary>
        string Status, IReadOnlyList<JobLine> Jobs);

    /// <summary>Pieces cut in a job: those on its sheets marked as cut; a job marked as cut as a whole: all its
    /// nested pieces (also on sheets never recorded as sent).</summary>
    private static int CutPieces(bool jobCut, IReadOnlyList<SheetSent> sheets, int nested)
    {
        var onSheets = sheets.Where(s => s.IsCut).Sum(s => s.Pieces);
        return jobCut ? Math.Max(onSheets, nested) : onSheets;
    }

    /// <summary>The job is cut when every sheet is: its sheets' records (all of 1..SheetCount sent and cut).</summary>
    private static void JobCutFromSheets(Job job, IReadOnlyCollection<NcSent> rows, string by, DateTimeOffset now)
    {
        var cut = job.SheetCount > 0 && Enumerable.Range(1, job.SheetCount).All(n => rows.Any(r => r.Sheet == n && r.CutAt is not null));
        if (cut)
        {
            job.CutAt ??= now;
            if (job.CutBy.Length == 0) job.CutBy = Cut(by, 100);
            job.Status = Data.JobStatus.Cut;
        }
        else
        {
            job.CutAt = null;
            job.CutBy = "";
            if (job.Status == Data.JobStatus.Cut) job.Status = job.SheetCount > 0 ? Data.JobStatus.Nested : Data.JobStatus.Draft;
        }
    }

    /// <summary>One sheet cut, or not after all; the job is cut when all its sheets are.</summary>
    private static void SetSheetCut(Job job, IReadOnlyCollection<NcSent> rows, NcSent row, bool cut, string by, DateTimeOffset now)
    {
        if (cut) { row.CutAt ??= now; row.CutBy = by; }
        else { row.CutAt = null; row.CutBy = ""; row.StartedAt = null; row.StartedBy = ""; }   // not cut after all: it may be changed again
        JobCutFromSheets(job, rows, by, now);
    }

    private static bool MayMarkCut(HttpContext ctx) => ctx.Items[nameof(ApiKey)] is ApiKey k && MarksCut(k);
    private static bool MarksCut(ApiKey k) => k.Prefix.StartsWith(MarkCutStart, StringComparison.Ordinal);

    private static string StatusOf(int qty, int inJobs, int nested, int sent, int cut) =>
        cut > 0 ? (cut >= Math.Max(1, qty) ? "cut" : "partlyCut") :
        sent > 0 ? (sent >= Math.Max(1, qty) ? "sent" : "partlySent") : nested > 0 ? "nested" : inJobs > 0 ? "inJob" : "imported";

    /// <summary>Every live part of the project with where it stands; null when there is no such project.</summary>
    internal static async Task<(Project Project, List<PartStatus> Parts)?> ProjectStatusAsync(GnezdoDb db, string code, CancellationToken ct)
    {
        var project = await db.Projects.AsNoTracking().FirstOrDefaultAsync(p => p.Code == code.Trim(), ct);
        if (project is null) return null;
        var parts = await db.Parts.AsNoTracking().Live().Where(p => p.ProjectId == project.Id)
            .OrderBy(p => p.Name)
            .Select(p => new { p.Id, p.Name, p.Qty, Material = p.Material.Name, p.ThicknessMm, p.CreatedAt })
            .ToListAsync(ct);
        var ids = parts.Select(p => p.Id).ToList();
        var jobParts = await db.JobParts.AsNoTracking().Where(jp => ids.Contains(jp.PartId))
            .Select(jp => new { jp.JobId, jp.PartId, jp.Qty }).ToListAsync(ct);
        var jobIds = jobParts.Select(j => j.JobId).Distinct().ToList();
        var jobs = (await db.Jobs.AsNoTracking().Where(j => jobIds.Contains(j.Id))
            .Select(j => new { j.Id, j.Name, j.Machine, j.Nest, j.ModifiedAt, j.CutAt, j.CutBy }).ToListAsync(ct)).ToDictionary(j => j.Id);
        var nested = jobs.ToDictionary(j => j.Key, j => NestedOf(j.Value.Nest));
        var sent = (await db.NcSent.AsNoTracking().Where(s => jobIds.Contains(s.JobId)).ToListAsync(ct))
            .Select(s => (Row: s, Parts: PartsOf(s.Parts))).ToList();

        var list = new List<PartStatus>();
        foreach (var p in parts)
        {
            var key = p.Id.ToString(CultureInfo.InvariantCulture);
            var js = new List<JobLine>();
            foreach (var jp in jobParts.Where(x => x.PartId == p.Id).OrderBy(x => x.JobId))
            {
                if (!jobs.TryGetValue(jp.JobId, out var j)) continue;
                var sheets = sent.Where(s => s.Row.JobId == j.Id && s.Parts.GetValueOrDefault(key) > 0).OrderBy(s => s.Row.Sheet)
                    .Select(s => new SheetSent(s.Row.Sheet, s.Row.File, s.Row.Machine, s.Parts[key], s.Row.SentAt, s.Row.SentBy,
                        s.Row.CutAt is not null, s.Row.CutAt, s.Row.CutBy, s.Row.StartedAt is not null && s.Row.CutAt is null, s.Row.StartedAt, s.Row.Seconds)).ToList();
                int nestedN = nested[j.Id].GetValueOrDefault(key), sentN = sheets.Sum(s => s.Pieces);
                js.Add(new JobLine(j.Id.ToString(CultureInfo.InvariantCulture), j.Name, j.Machine, jp.Qty, nestedN, sentN,
                    j.CutAt is not null, j.CutAt, j.CutBy, CutPieces(j.CutAt is not null, sheets, nestedN), j.ModifiedAt, sheets));
            }
            var n = ParseName(p.Name);
            int inJobs = js.Sum(j => j.Qty), nest = js.Sum(j => j.Nested), sentT = js.Sum(j => j.Sent), cutT = js.Sum(j => j.Cut);
            var last = js.SelectMany(j => j.Sheets).Select(s => (DateTimeOffset?)s.SentAt).Max();
            list.Add(new PartStatus(key, p.Name, n.Drawing, n.Position, n.Pieces, p.Qty, p.Material, p.ThicknessMm, p.CreatedAt,
                inJobs, nest, sentT, last, cutT, StatusOf(p.Qty, inJobs, nest, sentT, cutT), js));
        }
        return (project, list);
    }

    // ------------------------------------------------------------------ endpoints

    public static void MapStatusApi(this WebApplication app)
    {
        // ---- API keys (admin): made, listed, removed
        app.MapGet("/api/apikeys", async (HttpContext ctx, GnezdoDb db, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var keys = await db.ApiKeys.AsNoTracking().OrderBy(k => k.Name).ToListAsync(ct);
            return Results.Ok(keys.Select(View));
        });
        app.MapPost("/api/apikeys", async (ApiKeyCreate r, HttpContext ctx, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var name = r.Name?.Trim() ?? "";
            if (name.Length is 0 or > 100) return Results.ValidationProblem(new Dictionary<string, string[]> { ["name"] = ["Give the key a name (the app that uses it), up to 100 characters."] });
            var key = (r.MarkCut ? MarkCutStart : "gz_") + Convert.ToBase64String(RandomNumberGenerator.GetBytes(30)).Replace('+', '-').Replace('/', '_').TrimEnd('=');
            var row = new ApiKey { Name = name, Hash = HashOf(key), Prefix = key[..10], CreatedAt = clock.GetUtcNow(), CreatedBy = ctx.User.Identity?.Name ?? "" };
            db.ApiKeys.Add(row);
            await db.SaveChangesAsync(ct);
            // the key itself only now: it is not kept
            return Results.Ok(new { key, info = View(row) });
        });
        app.MapDelete("/api/apikeys/{id:int}", async (int id, HttpContext ctx, GnezdoDb db, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var row = await db.ApiKeys.FirstOrDefaultAsync(k => k.Id == id, ct);
            if (row is null) return Results.NotFound();
            db.ApiKeys.Remove(row);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // ---- POST PROCESS: what was sent to the machine (NC programs of a saved job's sheets)
        app.MapPost("/api/jobs/{id:int}/sent", async (int id, SentReport r, HttpContext ctx, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            var job = await db.Jobs.FirstOrDefaultAsync(j => j.Id == id, ct);
            if (job is null) return Results.NotFound(new { message = "Save the job first: there is no such saved job." });
            var sheets = (r.Sheets ?? []).Where(s => s.Sheet > 0).GroupBy(s => s.Sheet).Select(g => g.Last()).ToList();
            var numbers = sheets.Select(s => s.Sheet).ToHashSet();
            var old = await db.NcSent.Where(s => s.JobId == id).ToListAsync(ct);
            // the same sheets written again replace their records; all sheets: the job's others are gone
            // (a sheet being cut is not written again: its record stays)
            var replaced = old.Where(s => numbers.Contains(s.Sheet) || r.All && s.StartedAt is null).ToList();
            db.NcSent.RemoveRange(replaced);
            var moved = await MoveStaleProgramsAsync(db, replaced, r.Machine ?? job.Machine, sheets, ct);
            var now = clock.GetUtcNow();
            var by = ctx.User.Identity?.Name ?? (r.SentBy ?? "").Trim();
            var kept = old.Except(replaced).ToList();
            foreach (var s in sheets)
            {
                var parts = (s.Parts ?? []).Where(kv => kv.Value > 0).OrderBy(kv => kv.Key, StringComparer.Ordinal).ToDictionary(kv => kv.Key, kv => kv.Value);
                var json = JsonSerializer.Serialize(parts);
                // the same sheet written again with the same parts (more sheets post processed together): still cut if it was
                var was = old.FirstOrDefault(o => o.Sheet == s.Sheet && SameParts(o.Parts, parts));
                var row = new NcSent
                {
                    JobId = id, JobName = Cut(job.Name, 200), Sheet = s.Sheet, Machine = Cut(r.Machine ?? job.Machine, 50),
                    File = Cut(s.File ?? "", 260), Parts = json, SentAt = now, SentBy = Cut(by, 100),
                    CutAt = was?.CutAt, CutBy = was?.CutBy ?? "", StartedAt = was?.StartedAt, StartedBy = was?.StartedBy ?? "",
                    Seconds = s.Seconds is > 0 and < 10_000_000 ? s.Seconds : null,
                };
                db.NcSent.Add(row);
                kept.Add(row);
            }
            if (job.CutAt is not null || kept.Any(k => k.CutAt is not null)) JobCutFromSheets(job, kept, by, now);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { recorded = sheets.Count, moved });
        });

        // ---- a sheet somebody began to cut was not cut after all: it may be changed again
        app.MapDelete("/api/jobs/{id:int}/sheets/{sheet:int}/start", async (int id, int sheet, GnezdoDb db, CancellationToken ct) =>
        {
            var row = await db.NcSent.FirstOrDefaultAsync(s => s.JobId == id && s.Sheet == sheet, ct);
            if (row is null) return Results.NotFound(new { message = $"Sheet {sheet} was not sent to a machine." });
            row.StartedAt = null; row.StartedBy = "";
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // ---- the operator marks a saved job as cut (or not): other apps see it
        app.MapPut("/api/jobs/{id:int}/cut", async (int id, JobCutRequest r, HttpContext ctx, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            var job = await db.Jobs.FirstOrDefaultAsync(j => j.Id == id, ct);
            if (job is null) return Results.NotFound(new { message = "There is no such saved job." });
            var now = clock.GetUtcNow();
            var by = Cut(ctx.User.Identity?.Name ?? (r.By ?? "").Trim(), 100);
            // every sheet sent to the machine with it
            foreach (var row in await db.NcSent.Where(s => s.JobId == id).ToListAsync(ct))
            {
                if (r.Cut) { if (row.CutAt is null) { row.CutAt = now; row.CutBy = by; } }
                else if (row.CutAt is not null) { row.CutAt = null; row.CutBy = ""; row.StartedAt = null; row.StartedBy = ""; }   // one being cut now stays locked
            }
            if (r.Cut)
            {
                job.CutAt ??= now;
                job.CutBy = by;
                job.Status = Data.JobStatus.Cut;
            }
            else
            {
                job.CutAt = null;
                job.CutBy = "";
                job.Status = job.SheetCount > 0 ? Data.JobStatus.Nested : Data.JobStatus.Draft;
            }
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { id = job.Id.ToString(CultureInfo.InvariantCulture), status = job.Status.ToString().ToLowerInvariant(), cutAt = job.CutAt, cutBy = job.CutBy });
        });

        // ---- the sheets sent to the machine, and one marked as cut (or not) by the operator
        app.MapGet("/api/jobs/{id:int}/sent", async (int id, GnezdoDb db, CancellationToken ct) =>
        {
            var rows = await db.NcSent.AsNoTracking().Where(s => s.JobId == id).OrderBy(s => s.Sheet).ToListAsync(ct);
            return Results.Ok(rows.Select(s => new { sheet = s.Sheet, file = s.File, machine = s.Machine, sentAt = s.SentAt, sentBy = s.SentBy, cutAt = s.CutAt, cutBy = s.CutBy, startedAt = s.StartedAt, startedBy = s.StartedBy, seconds = s.Seconds, parts = PartsOf(s.Parts) }));
        });
        app.MapPut("/api/jobs/{id:int}/sheets/{sheet:int}/cut", async (int id, int sheet, JobCutRequest r, HttpContext ctx, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            var job = await db.Jobs.FirstOrDefaultAsync(j => j.Id == id, ct);
            if (job is null) return Results.NotFound(new { message = "There is no such saved job." });
            var rows = await db.NcSent.Where(s => s.JobId == id).ToListAsync(ct);
            var row = rows.FirstOrDefault(s => s.Sheet == sheet);
            if (row is null) return Results.Json(new { message = $"Sheet {sheet} was not sent to a machine: post process it first." }, statusCode: StatusCodes.Status409Conflict);
            var now = clock.GetUtcNow();
            var by = Cut(ctx.User.Identity?.Name ?? (r.By ?? "").Trim(), 100);
            SetSheetCut(job, rows, row, r.Cut, by, now);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { sheet, cutAt = row.CutAt, cutBy = row.CutBy, status = job.Status.ToString().ToLowerInvariant() });
        });

        // ---- the status API itself: an API key for every call
        var v1 = app.MapGroup("/api/v1").AddEndpointFilter(async (fc, next) =>
        {
            var http = fc.HttpContext;
            var given = http.Request.Headers[KeyHeader].FirstOrDefault();
            if (string.IsNullOrWhiteSpace(given) && http.Request.Headers.Authorization.FirstOrDefault() is { } auth && auth.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                given = auth[7..];
            if (string.IsNullOrWhiteSpace(given))
                return Results.Json(new { message = $"An API key is needed (header {KeyHeader}). An admin makes one in GNEZDO: Settings → Administration → Status API keys." }, statusCode: StatusCodes.Status401Unauthorized);
            var db = http.RequestServices.GetRequiredService<GnezdoDb>();
            var hash = HashOf(given);
            var key = await db.ApiKeys.FirstOrDefaultAsync(k => k.Hash == hash, http.RequestAborted);
            if (key is null) return Results.Json(new { message = "This API key is not valid (removed, or mistyped)." }, statusCode: StatusCodes.Status401Unauthorized);
            var now = http.RequestServices.GetRequiredService<TimeProvider>().GetUtcNow();
            if (key.LastUsedAt is null || now - key.LastUsedAt.Value > TimeSpan.FromMinutes(1))
            {
                key.LastUsedAt = now;
                await db.SaveChangesAsync(http.RequestAborted);
            }
            http.Items[nameof(ApiKey)] = key;
            return await next(fc);
        });

        v1.MapGet("", (HttpContext ctx) => Results.Ok(new
        {
            name = "GNEZDO status API",
            version = 1,
            readOnly = !MayMarkCut(ctx),
            endpoints = new[]
            {
                "GET  /api/v1/projects                every project: code, name, customer, how many parts",
                "GET  /api/v1/projects/{code}         every part of the project: in jobs, nested, sent to a machine",
                "POST /api/v1/projects/{code}/check   {\"drawings\":[{\"drawing\":\"1234-56-78\",\"position\":\"P2\",\"needed\":6}]}: each drawing found or missing",
                "PUT  /api/v1/sheets/state            {\"file\":\"0021_1.CNC\",\"job\":\"88\",\"sheet\":1,\"state\":\"cutting\",\"by\":\"Operator 1\"}: a sheet waits, is being cut, or is cut (only a key that may mark sheets as cut)",
            },
        }));

        // ---- the only change a key can make, and only one made for it: an operator starts to cut a sheet that was sent to a
        // machine (from then on GNEZDO does not change it), it is cut (the same as Mark sheet N as cut in Job search), or neither after all
        v1.MapPut("/sheets/state", async (SheetStateRequest r, HttpContext ctx, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            if (!MayMarkCut(ctx)) return Results.Json(new { message = "This key only reads. An admin makes one that may mark sheets as cut: Settings → Administration → Status API keys." }, statusCode: StatusCodes.Status403Forbidden);
            var file = (r.File ?? "").Trim();
            if (file.Length is 0 or > 260) return Results.ValidationProblem(new Dictionary<string, string[]> { ["file"] = ["The name of the sheet's NC program, as it was written for the machine."] });
            if (r.State is not ("waiting" or "cutting" or "cut")) return Results.ValidationProblem(new Dictionary<string, string[]> { ["state"] = ["waiting, cutting or cut."] });
            static List<string> Names(string? files) => (files ?? "").Split(',').Select(n => n.Trim()).Where(n => n.Length > 0).ToList();
            bool Is(NcSent s) => Names(s.File).Contains(file, StringComparer.OrdinalIgnoreCase);
            // the names are compared here: how a database compares capitals differs between them
            var stem = file.Length > 4 ? file[..^4] : file;
            var id = int.TryParse(r.Job, NumberStyles.None, CultureInfo.InvariantCulture, out var j) ? j : 0;
            var found = (await db.NcSent.Where(s => s.JobId == id || s.File.ToLower().Contains(stem.ToLower())).ToListAsync(ct)).Where(Is).ToList();
            // the job and the sheet the app knows from the job file; without them (or when the job was saved anew) the program's name
            var exact = found.Where(s => s.JobId == id && (r.Sheet is null || s.Sheet == r.Sheet)).ToList();
            if (exact.Count > 0) found = exact;
            if (found.Count == 0) return Results.NotFound(new { message = $"GNEZDO sent no program {file} to a machine." });
            if (found.Select(s => s.Machine).Distinct(StringComparer.OrdinalIgnoreCase).Count() > 1) return Results.Json(new { message = $"More than one machine has a program {file}: say the job too." }, statusCode: StatusCodes.Status409Conflict);
            var row = found.OrderByDescending(s => s.SentAt).First();   // written again under the same name: the last one is what lies in the folder
            var names = Names(row.File);
            var job = await db.Jobs.FirstOrDefaultAsync(x => x.Id == row.JobId, ct);
            if (job is null) return Results.NotFound(new { message = "The job of this program was deleted." });
            // a sheet cut with two programs (A, then B): it is being cut from the first one on, and cut when the last one is
            var last = string.Equals(names[^1], file, StringComparison.OrdinalIgnoreCase);
            var cut = r.State == "cut" && last;
            var app = ((ApiKey)ctx.Items[nameof(ApiKey)]!).Name;
            var by = Cut(string.IsNullOrWhiteSpace(r.By) ? app : $"{r.By.Trim()} ({app})", 100);
            if (row.CutAt is not null != cut)
                SetSheetCut(job, await db.NcSent.Where(s => s.JobId == row.JobId).ToListAsync(ct), row, cut, by, clock.GetUtcNow());
            if (r.State == "waiting") { row.StartedAt = null; row.StartedBy = ""; }
            else if (row.StartedAt is null) { row.StartedAt = clock.GetUtcNow(); row.StartedBy = by; }
            await db.SaveChangesAsync(ct);
            return Results.Ok(new
            {
                job = job.Id.ToString(CultureInfo.InvariantCulture), jobName = job.Name, sheet = row.Sheet, startedAt = row.StartedAt, startedBy = row.StartedBy, seconds = row.Seconds,
                isCut = row.CutAt is not null, cutAt = row.CutAt, cutBy = row.CutBy, waitsFor = last ? null : names[^1],
            });
        });

        // every project, so another app can find those that start with its order's number ("N26-0879", "N26-879 MACHINE 1")
        v1.MapGet("/projects", async (GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            var counts = await db.Parts.AsNoTracking().Live().Where(x => x.ProjectId != null)
                .GroupBy(x => x.ProjectId).Select(g => new { Id = g.Key!.Value, N = g.Count() }).ToDictionaryAsync(x => x.Id, x => x.N, ct);
            var all = await db.Projects.AsNoTracking().Select(p => new { p.Id, p.Code, p.Name, p.Customer, p.CreatedAt }).ToListAsync(ct);
            // sorted here: how a database sorts capitals and dashes differs between them
            var projects = all.OrderBy(p => p.Code, StringComparer.OrdinalIgnoreCase).ThenBy(p => p.Code, StringComparer.Ordinal)
                .Select(p => new { code = p.Code, name = p.Name, customer = p.Customer, createdAt = p.CreatedAt, parts = counts.GetValueOrDefault(p.Id) });
            return Results.Ok(new { at = clock.GetUtcNow(), projects });
        });

        v1.MapGet("/projects/{code}", async (string code, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            var st = await ProjectStatusAsync(db, code, ct);
            if (st is null) return Results.NotFound(new { message = $"There is no project {code} in GNEZDO." });
            var (p, parts) = st.Value;
            return Results.Ok(new { project = new { p.Code, p.Name, p.Customer }, at = clock.GetUtcNow(), parts });
        });

        v1.MapPost("/projects/{code}/check", async (string code, CheckRequest r, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            var st = await ProjectStatusAsync(db, code, ct);
            var parts = st?.Parts ?? [];
            var used = new HashSet<string>();
            var items = new List<object>();
            foreach (var it in r.Drawings ?? [])
            {
                var drawing = Norm(it.Drawing);
                if (drawing.Length == 0) continue;
                var pos = Norm(it.Position);
                List<PartStatus> Match(string d) => parts.Where(x => Norm(x.Drawing) == d && (pos.Length == 0 || Norm(x.Position) == pos)).ToList();
                var found = Match(drawing);
                string? mergedWith = null;
                // a mirrored drawing (…ZR) is usually cut under its base drawing, the quantities merged
                if (found.Count == 0 && drawing.EndsWith("ZR", StringComparison.Ordinal) && drawing.Length > 2)
                {
                    found = Match(drawing[..^2].TrimEnd('-', '_'));
                    if (found.Count > 0) mergedWith = found[0].Drawing;
                }
                foreach (var f in found) used.Add(f.Id);
                int sent = found.Sum(f => f.Sent), inJobs = found.Sum(f => f.InJobs), nested = found.Sum(f => f.Nested), cut = found.Sum(f => f.Cut);
                var status = found.Count == 0 ? "missing"
                    : found.All(f => f.Status == "cut") ? "cut"
                    : found.Any(f => f.Cut > 0) ? "partlyCut"
                    : found.All(f => f.Status == "sent") ? "sent"
                    : found.Any(f => f.Sent > 0) ? "partlySent"
                    : found.Any(f => f.Nested > 0) ? "nested"
                    : found.Any(f => f.InJobs > 0) ? "inJob" : "imported";
                // pieces still to send: only where one part answers the line (one position)
                int? shortBy = it.Needed is int need && found.Count == 1 && mergedWith is null ? Math.Max(0, need - sent) : null;
                items.Add(new
                {
                    drawing = it.Drawing?.Trim(), position = it.Position?.Trim() ?? "", needed = it.Needed,
                    status, mergedWithBase = mergedWith, inJobs, nested, sent, cut, @short = shortBy, parts = found,
                });
            }
            return Results.Ok(new
            {
                project = code.Trim(), projectFound = st is not null, at = clock.GetUtcNow(), items,
                // parts GNEZDO has for the project that no line asked about
                notInList = parts.Where(x => !used.Contains(x.Id)).Select(x => x.Name).ToList(),
            });
        });
    }

    private static bool SameParts(string json, Dictionary<string, int> parts)
    {
        var a = PartsOf(json);
        return a.Count == parts.Count && a.All(kv => parts.TryGetValue(kv.Key, out var n) && n == kv.Value);
    }

    private static object View(ApiKey k) => new { id = k.Id, name = k.Name, prefix = k.Prefix, markCut = MarksCut(k), createdAt = k.CreatedAt, createdBy = k.CreatedBy, lastUsedAt = k.LastUsedAt };

    private static IResult Forbidden() => Results.Json(new { message = "Only an admin can do that." }, statusCode: StatusCodes.Status403Forbidden);

    private static string Cut(string s, int n) => s.Length <= n ? s : s[..n];

    /// <summary>
    /// The programs a job's sheets had before they were post processed again (for another machine, or with
    /// fewer sheets): no longer the sheets' layout, so moved out of the NC folders they were written to (into
    /// their "replaced" subfolder), so nobody cuts them. Only files GNEZDO wrote for this job and not changed
    /// since, never one just written again, never a sheet marked as cut; a file it cannot move is left.
    /// What was moved: "Plasma: 6P1.NCP".
    /// </summary>
    static async Task<List<string>> MoveStaleProgramsAsync(GnezdoDb db, List<NcSent> replaced, string newMachine, List<SentSheet> sent, CancellationToken ct)
    {
        var moved = new List<string>();
        if (replaced.Count == 0) return moved;
        static IEnumerable<string> Names(string? files) => (files ?? "").Split(',').Select(n => n.Trim()).Where(n => n.Length > 0);
        var keep = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var nf = await MachineFolders.FindAsync(db, newMachine, ct);
        if (nf is not null && nf.Nc.Length > 0)
            foreach (var s in sent) foreach (var n in Names(s.File)) keep.Add(Path.GetFullPath(Path.Combine(nf.Nc, MachineFolders.SafeName(n, nf.Fallback))));
        foreach (var row in replaced.Where(o => o.CutAt is null))
        {
            var f = await MachineFolders.FindAsync(db, row.Machine, ct);
            if (f is null || f.Nc.Length == 0 || !Directory.Exists(f.Nc)) continue;
            foreach (var n in Names(row.File))
            {
                try
                {
                    var path = Path.GetFullPath(Path.Combine(f.Nc, MachineFolders.SafeName(n, f.Fallback)));
                    if (keep.Contains(path) || !File.Exists(path)) continue;
                    // changed after it was sent (written again by another job or by hand): not ours any more
                    // (2 min for a file server whose clock runs ahead)
                    if (File.GetLastWriteTimeUtc(path) > row.SentAt.UtcDateTime.AddMinutes(2)) continue;
                    MachineFolders.MoveAside(f.Nc, path);
                    moved.Add($"{(f.Name.Length > 0 ? f.Name : row.Machine)}: {Path.GetFileName(path)}");
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { }
            }
        }
        return moved;
    }
}
