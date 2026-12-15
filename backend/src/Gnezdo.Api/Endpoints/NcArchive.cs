using System.Globalization;
using System.IO.Compression;
using Gnezdo.Api.Auth;
using Gnezdo.Api.Data;
using Gnezdo.Api.Diagnostics;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Endpoints;

/// <summary>
/// A job's NC programs as a .zip (Jobs screen → ⋯ → Download NC), and keeping the machines' NC folders short
/// (Settings → Administration → Maintenance): old programs moved to "archive/&lt;year-month&gt;" of the NC folder
/// (the month they were sent), and archived months deleted. Only programs GNEZDO recorded as sent; the jobs
/// themselves stay as they are. A program is found in the NC folder, else in its archive month.
/// </summary>
public static class NcArchive
{
    public const string Archive = "archive";
    public record ArchiveRequest(DateTimeOffset? From, DateTimeOffset? To, string? Machine, IReadOnlyList<int>? Jobs);
    public record DeleteRequest(string? Before, string? Machine);

    static IResult Forbidden() => Results.Json(new { message = "Only an admin can do that." }, statusCode: StatusCodes.Status403Forbidden);
    static IEnumerable<string> Names(string? files) => (files ?? "").Split(',').Select(n => n.Trim()).Where(n => n.Length > 0);
    /// <summary>The archive month a program goes to: the month it was sent (server time).</summary>
    public static string MonthOf(DateTimeOffset sentAt) => sentAt.ToLocalTime().ToString("yyyy-MM", CultureInfo.InvariantCulture);

    /// <summary>Where a sent program is now: the NC folder (unchanged since it was sent), else its archive month; null: gone.</summary>
    static string? Locate(MachineFolders.Folders f, NcSent row, string name)
    {
        var safe = MachineFolders.SafeName(name, f.Fallback);
        var main = Path.Combine(f.Nc, safe);
        if (File.Exists(main) && File.GetLastWriteTimeUtc(main) <= row.SentAt.UtcDateTime.AddMinutes(2)) return main;
        var arch = Path.Combine(f.Nc, Archive, MonthOf(row.SentAt), safe);
        return File.Exists(arch) ? arch : null;
    }

    public static void MapNcArchive(this WebApplication app)
    {
        // Jobs → ⋯ → Download NC: the programs the job's sheets were sent with, in one .zip (what is missing listed in it)
        app.MapGet("/api/jobs/{id:int}/nc", async (int id, GnezdoDb db, CancellationToken ct) =>
        {
            var job = await db.Jobs.AsNoTracking().Where(j => j.Id == id).Select(j => new { j.Name }).FirstOrDefaultAsync(ct);
            if (job is null) return Results.NotFound(new { message = "This job is not saved any more." });
            var rows = await db.NcSent.AsNoTracking().Where(s => s.JobId == id).OrderBy(s => s.Sheet).ToListAsync(ct);
            if (rows.Count == 0) return Results.NotFound(new { message = "This job was never post processed: it has no NC programs." });
            var found = new List<(string Name, string Path)>();
            var missing = new List<string>();
            foreach (var row in rows)
            {
                var f = await MachineFolders.FindAsync(db, row.Machine, ct);
                foreach (var n in Names(row.File))
                {
                    var p = f is null || f.Nc.Length == 0 ? null : Locate(f, row, n);
                    if (p is null) missing.Add($"Sheet {row.Sheet}: {n}"); else found.Add((n, p));
                }
            }
            if (found.Count == 0)
                return Results.NotFound(new { message = $"None of this job's NC programs is in its machine's NC folder or archive any more ({missing.Count} missing): post process it again to make new ones." });
            var ms = new MemoryStream();
            using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            {
                var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var (name, path) in found)
                {
                    var entry = name;
                    for (var i = 2; !used.Add(entry); i++) entry = $"{Path.GetFileNameWithoutExtension(name)} ({i}){Path.GetExtension(name)}";
                    zip.CreateEntryFromFile(path, entry);
                }
                if (missing.Count > 0)
                {
                    using var w = new StreamWriter(zip.CreateEntry("MISSING.txt").Open());
                    w.WriteLine("Not found in the machine's NC folder or its archive (deleted?):");
                    foreach (var m in missing) w.WriteLine(m);
                }
            }
            var zipName = MachineFolders.SafeName($"{job.Name} NC", "job NC") + ".zip";
            return Results.File(ms.ToArray(), "application/zip", zipName);
        });

        // Maintenance → Archive NC programs: the jobs whose programs (sent in the time) are still in an NC folder
        app.MapGet("/api/admin/nc-archive", async (DateTimeOffset? from, DateTimeOffset? to, string? machine, HttpContext ctx, GnezdoDb db, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var rows = await Sent(db, from, to, machine, null, ct);
            var folders = new Dictionary<string, MachineFolders.Folders?>();
            var list = new List<object>();
            foreach (var g in rows.GroupBy(r => (r.JobId, r.Machine)))
            {
                if (!folders.TryGetValue(g.Key.Machine, out var f)) folders[g.Key.Machine] = f = await MachineFolders.FindAsync(db, g.Key.Machine, ct);
                if (f is null || f.Nc.Length == 0) continue;
                var here = g.Sum(r => Names(r.File).Count(n => InFolder(f, r, n) is not null));
                if (here == 0) continue;
                list.Add(new { jobId = g.Key.JobId, job = g.First().JobName, machine = g.Key.Machine, machineName = f.Name, sentAt = g.Max(r => r.SentAt), programs = here });
            }
            return Results.Ok(list);
        });

        app.MapPost("/api/admin/nc-archive", async (ArchiveRequest r, HttpContext ctx, GnezdoDb db, DiagLog log, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            if (r.Jobs is not { Count: > 0 }) return Results.BadRequest(new { message = "No job chosen." });
            var rows = await Sent(db, r.From, r.To, r.Machine, r.Jobs, ct);
            int moved = 0, failed = 0;
            foreach (var row in rows)
            {
                var f = await MachineFolders.FindAsync(db, row.Machine, ct);
                if (f is null || f.Nc.Length == 0) continue;
                foreach (var n in Names(row.File))
                {
                    var path = InFolder(f, row, n);
                    if (path is null) continue;
                    try
                    {
                        var dir = Directory.CreateDirectory(Path.Combine(f.Nc, Archive, MonthOf(row.SentAt))).FullName;
                        var dest = Path.Combine(dir, Path.GetFileName(path));
                        if (File.Exists(dest)) File.Delete(dest);   // an older copy of the same program
                        File.Move(path, dest);
                        moved++;
                    }
                    catch (Exception e) when (e is IOException or UnauthorizedAccessException) { failed++; }
                }
            }
            log.Write("maintenance", $"NC programs archived: {moved} of {r.Jobs.Count} jobs by {ctx.User.Identity?.Name}", null, ctx.User.Identity?.Name);
            return Results.Ok(new { moved, failed });
        });

        // Maintenance → Delete archived NC programs: the archive months before a month (yyyy-MM), per machine
        app.MapGet("/api/admin/nc-archive/old", async (string? before, string? machine, HttpContext ctx, GnezdoDb db, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var months = await OldMonthsAsync(db, before, machine, ct);
            return Results.Ok(months.Select(m => new { m.Machine, machineName = m.Name, m.Month, files = m.Files, sizeMb = Math.Round(m.Bytes / 1048576.0, 1) }));
        });

        app.MapPost("/api/admin/nc-archive/delete", async (DeleteRequest r, HttpContext ctx, GnezdoDb db, DiagLog log, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            if (string.IsNullOrWhiteSpace(r.Before)) return Results.BadRequest(new { message = "Choose a month." });
            int files = 0, failed = 0;
            foreach (var m in await OldMonthsAsync(db, r.Before, r.Machine, ct))
            {
                try { Directory.Delete(m.Path, recursive: true); files += m.Files; }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { failed++; }
            }
            log.Write("maintenance", $"Archived NC programs before {r.Before} deleted: {files} by {ctx.User.Identity?.Name}", null, ctx.User.Identity?.Name);
            return Results.Ok(new { files, failed });
        });
    }

    /// <summary>A sent program still in the NC folder itself (not changed since it was sent: not another job's).</summary>
    static string? InFolder(MachineFolders.Folders f, NcSent row, string name)
    {
        try
        {
            var p = Path.Combine(f.Nc, MachineFolders.SafeName(name, f.Fallback));
            return File.Exists(p) && File.GetLastWriteTimeUtc(p) <= row.SentAt.UtcDateTime.AddMinutes(2) ? p : null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException) { return null; }
    }

    static async Task<List<NcSent>> Sent(GnezdoDb db, DateTimeOffset? from, DateTimeOffset? to, string? machine, IReadOnlyList<int>? jobs, CancellationToken ct)
    {
        var q = db.NcSent.AsNoTracking();
        if (machine is { Length: > 0 }) q = q.Where(s => s.Machine == machine);
        if (jobs is not null) q = q.Where(s => jobs.Contains(s.JobId));
        var rows = await q.ToListAsync(ct);
        // the time compared here (SQLite cannot compare DateTimeOffset in the query)
        return rows.Where(s => (from is null || s.SentAt >= from) && (to is null || s.SentAt < to)).ToList();
    }

    record OldMonth(string Machine, string Name, string Month, string Path, int Files, long Bytes);

    /// <summary>Each machine's archive months before the given month (whole months; the folders named yyyy-MM only).</summary>
    static async Task<List<OldMonth>> OldMonthsAsync(GnezdoDb db, string? before, string? machine, CancellationToken ct)
    {
        var out_ = new List<OldMonth>();
        if (string.IsNullOrWhiteSpace(before) || before.Length < 7) return out_;
        var limit = before[..7];
        var ids = machine is { Length: > 0 } ? [machine] : await MachineFolders.MachineIdsAsync(db, ct);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var id in ids)
        {
            var f = await MachineFolders.FindAsync(db, id, ct);
            if (f is null || f.Nc.Length == 0) continue;
            var arch = Path.Combine(f.Nc, Archive);
            if (!seen.Add(Path.GetFullPath(arch)) || !Directory.Exists(arch)) continue;
            foreach (var d in new DirectoryInfo(arch).GetDirectories())
            {
                if (!System.Text.RegularExpressions.Regex.IsMatch(d.Name, @"^\d{4}-\d{2}$") || string.CompareOrdinal(d.Name, limit) >= 0) continue;
                var fs = d.GetFiles("*", SearchOption.AllDirectories);
                out_.Add(new OldMonth(id, f.Name, d.Name, d.FullName, fs.Length, fs.Sum(x => x.Length)));
            }
        }
        return out_.OrderBy(m => m.Name).ThenBy(m => m.Month).ToList();
    }
}
