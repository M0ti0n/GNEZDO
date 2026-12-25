using System.Diagnostics;
using Gnezdo.Api.Auth;
using Gnezdo.Api.Data;
using Gnezdo.Api.Diagnostics;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Endpoints;

/// <summary>
/// Settings -> Administration -> Maintenance (admins of the server build): a database backup now (kept on the
/// server, downloadable), and deleting jobs, a backup first. A job open somewhere is not deleted; the remnants a
/// job had reserved are free again by themselves (worked out from the saved jobs). NC programs and job files in
/// the machines' folders stay.
/// </summary>
public static class MaintenanceEndpoints
{
    public record JobDeleteRequest(IReadOnlyList<string>? Ids);
    public record JobMoveRequest(string? From, string? To);

    /// <summary>Where backups go: "Gnezdo:BackupDir", else "backups" next to the data folder.</summary>
    public static string BackupDir(IConfiguration config, string dataDir) =>
        config["Gnezdo:BackupDir"] is { Length: > 0 } d ? d : Path.Combine(Path.GetDirectoryName(Path.GetFullPath(dataDir).TrimEnd(Path.DirectorySeparatorChar))!, "backups");

    private static IResult Forbidden() => Results.Json(new { message = "Only an admin can do that." }, statusCode: StatusCodes.Status403Forbidden);

    public static void MapMaintenanceEndpoints(this WebApplication app, string dataDir)
    {
        // every job, for the list to pick from (filters in the page)
        app.MapGet("/api/admin/jobs", async (HttpContext ctx, GnezdoDb db, JobLocks locks, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var jobs = await db.Jobs.AsNoTracking().OrderBy(j => j.Name)
                .Select(j => new { j.Id, j.Name, j.Machine, j.Status, j.SheetCount, j.CreatedAt, j.ModifiedAt, j.ModifiedBy, j.CutAt })
                .ToListAsync(ct);
            // each job's materials and thicknesses (its parts'), for filtering and sorting by material
            var mats = (await db.JobParts.AsNoTracking().Select(jp => new { jp.JobId, Material = jp.Part.Material.Name, jp.Part.ThicknessMm }).ToListAsync(ct))
                .GroupBy(x => x.JobId)
                .ToDictionary(g => g.Key, g => g.OrderBy(x => x.Material).ThenBy(x => x.ThicknessMm).Select(x => Format.MaterialKey(x.Material, x.ThicknessMm)).Distinct().ToList());
            return Results.Ok(jobs.Select(j => new
            {
                id = j.Id.ToString(), j.Name, j.Machine, status = j.Status.ToString().ToLowerInvariant(), j.SheetCount,
                j.CreatedAt, j.ModifiedAt, j.ModifiedBy, j.CutAt, openBy = locks.HolderOf(j.Id)?.User,
                materials = mats.GetValueOrDefault(j.Id) ?? [],
            }));
        });

        // saved jobs per machine id ("": the default machine): Delete machine says how many it has, and a
        // deleted machine's jobs are found
        app.MapGet("/api/admin/machine-jobs", async (HttpContext ctx, GnezdoDb db, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var counts = await db.Jobs.GroupBy(j => j.Machine).Select(g => new { machine = g.Key, count = g.Count() }).ToListAsync(ct);
            return Results.Ok(counts);
        });

        // a (deleted) machine's jobs to another machine: not a job open on a computer (its tab would save the old
        // machine back), nor one whose name the other machine already has (one name per machine)
        app.MapPost("/api/admin/jobs/move", async (JobMoveRequest r, HttpContext ctx, GnezdoDb db, JobLocks locks, DiagLog log, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var from = (r.From ?? "").Trim();
            var to = (r.To ?? "").Trim();
            if (to.Length == 0 || from == to) return Results.ValidationProblem(new Dictionary<string, string[]> { ["to"] = ["Choose the machine to move the jobs to."] });
            var jobs = await db.Jobs.Where(j => j.Machine == from).ToListAsync(ct);
            var taken = new HashSet<string>(await db.Jobs.Where(j => j.Machine == to).Select(j => j.Name).ToListAsync(ct), StringComparer.OrdinalIgnoreCase);
            var moved = new List<Job>();
            var clash = new List<string>();
            var open = new List<object>();
            foreach (var j in jobs)
            {
                if (locks.HolderOf(j.Id) is { } h) { open.Add(new { name = j.Name, by = h.User }); continue; }
                if (!taken.Add(j.Name.Trim())) { clash.Add(j.Name); continue; }
                j.Machine = to;
                moved.Add(j);
            }
            await db.SaveChangesAsync(ct);
            var ids = moved.Select(j => j.Id).ToList();
            if (ids.Count > 0) await db.NcSent.Where(s => ids.Contains(s.JobId) && s.Machine == from).ExecuteUpdateAsync(s => s.SetProperty(x => x.Machine, to), ct);
            log.Write("maintenance", $"{moved.Count} {(moved.Count == 1 ? "job" : "jobs")} moved from machine {from} to {to}{(ctx.User.Identity?.Name is { Length: > 0 } who ? $" by {who}" : "")}",
                new { clash, open = open.Count }, ctx.User.Identity?.Name);
            return Results.Ok(new { moved = moved.Select(j => j.Name).ToList(), clash, open });
        });

        app.MapGet("/api/admin/backups", (HttpContext ctx, IConfiguration config) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var dir = BackupDir(config, dataDir);
            var files = Directory.Exists(dir)
                ? new DirectoryInfo(dir).GetFiles("gnezdo-*").OrderByDescending(f => f.LastWriteTimeUtc).Take(20)
                    .Select(f => new { name = f.Name, sizeMb = Math.Round(f.Length / 1048576.0, 1), at = f.LastWriteTimeUtc }).ToList()
                : [];
            return Results.Ok(new { folder = dir, files });
        });

        app.MapPost("/api/admin/backups", async (HttpContext ctx, IConfiguration config, GnezdoDb db, TimeProvider clock, DiagLog log, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            try
            {
                var file = await BackupAsync(config, dataDir, db, clock, "backup", ct);
                log.Write("maintenance", $"Backup {Path.GetFileName(file)} by {ctx.User.Identity?.Name}", null, ctx.User.Identity?.Name);
                return Results.Ok(new { name = Path.GetFileName(file), sizeMb = Math.Round(new FileInfo(file).Length / 1048576.0, 1) });
            }
            catch (BackupException e) { return Results.Json(new { message = e.Message }, statusCode: StatusCodes.Status500InternalServerError); }
        });

        app.MapGet("/api/admin/backups/{name}", (string name, HttpContext ctx, IConfiguration config) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            // a file of the backup folder only (no path in the name)
            if (name != Path.GetFileName(name) || !name.StartsWith("gnezdo-", StringComparison.Ordinal)) return Results.NotFound();
            var file = Path.Combine(BackupDir(config, dataDir), name);
            return File.Exists(file) ? Results.File(file, "application/octet-stream", name) : Results.NotFound();
        });

        // Settings → Data → Automatic backup: where they go and when the last was made
        app.MapGet("/api/data/auto-backup", async (HttpContext ctx, IConfiguration config, GnezdoDb db, CancellationToken ct) =>
        {
            var dir = BackupDir(config, dataDir);
            var last = AutoBackup.Last(dir);
            return Results.Ok(new
            {
                available = db.Database.IsSqlite() || db.Database.IsNpgsql(),
                folder = AuthEndpoints.Admin(ctx) ? dir : null,
                last = last?.LastWriteTimeUtc is { } t ? new DateTimeOffset(t, TimeSpan.Zero) : (DateTimeOffset?)null,
            });
        });

        // delete jobs (no backup each time: Settings → Data → Automatic backup, or Back up now); a job open somewhere is left
        app.MapPost("/api/admin/jobs/delete", async (JobDeleteRequest r, HttpContext ctx, IConfiguration config, GnezdoDb db, JobLocks locks,
            TimeProvider clock, DiagLog log, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Forbidden();
            var ids = (r.Ids ?? []).Select(s => int.TryParse(s, out var n) ? n : 0).Where(n => n > 0).Distinct().ToList();
            if (ids.Count == 0) return Results.ValidationProblem(new Dictionary<string, string[]> { ["ids"] = ["No jobs chosen."] });

            var jobs = await db.Jobs.Where(j => ids.Contains(j.Id)).ToListAsync(ct);
            var open = jobs.Where(j => locks.HolderOf(j.Id) is not null).ToList();
            // a sheet of it lies on a machine now: its job is not taken away under the operator's hands
            var cutting = (await db.NcSent.AsNoTracking().Where(s => ids.Contains(s.JobId) && s.StartedAt != null && s.CutAt == null).ToListAsync(ct)).GroupBy(s => s.JobId).ToDictionary(g => g.Key, g => g.OrderBy(s => s.Sheet).First());
            open.AddRange(jobs.Except(open).Where(j => cutting.ContainsKey(j.Id)).ToList());
            var gone = jobs.Except(open).ToList();
            var goneIds = gone.Select(j => j.Id).ToList();
            if (goneIds.Count > 0)
            {
                // all or nothing
                await using var tx = await db.Database.BeginTransactionAsync(ct);
                await db.NcSent.Where(s => goneIds.Contains(s.JobId)).ExecuteDeleteAsync(ct);
                await db.Drafts.Where(d => d.JobId != null && goneIds.Contains(d.JobId.Value)).ExecuteDeleteAsync(ct);
                await db.JobParts.Where(p => goneIds.Contains(p.JobId)).ExecuteDeleteAsync(ct);
                await db.Jobs.Where(j => goneIds.Contains(j.Id)).ExecuteDeleteAsync(ct);
                await tx.CommitAsync(ct);
            }
            log.Write("maintenance", $"{gone.Count} {(gone.Count == 1 ? "job" : "jobs")} deleted{(ctx.User.Identity?.Name is { Length: > 0 } who ? $" by {who}" : "")}",
                new { deleted = gone.Select(j => j.Name), open = open.Select(j => j.Name) }, ctx.User.Identity?.Name);
            return Results.Ok(new
            {
                deleted = gone.Select(j => j.Name).ToList(),
                open = open.Select(j => new { name = j.Name, by = locks.HolderOf(j.Id)?.User ?? (cutting.TryGetValue(j.Id, out var s) ? $"sheet {s.Sheet} is being cut, {s.StartedBy}" : "") }).ToList(),
                notFound = ids.Count - jobs.Count,
            });
        });
    }

    public sealed class BackupException(string message) : Exception(message);

    /// <summary>A copy of the whole database in the backup folder: PostgreSQL with pg_dump (custom format, as
    /// the installation guide's restore expects), SQLite with VACUUM INTO. SQL Server: its own backup tools.</summary>
    public static async Task<string> BackupAsync(IConfiguration config, string dataDir, GnezdoDb db, TimeProvider clock, string what, CancellationToken ct)
    {
        var dir = BackupDir(config, dataDir);
        try { Directory.CreateDirectory(dir); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { throw new BackupException($"The backup folder {dir} could not be made: {e.Message}"); }
        var stamp = clock.GetLocalNow().ToString("yyyy-MM-dd-HHmmss");
        // the database GNEZDO really works on: the desktop's own SQLite file is not in the settings (they say SQL Server)
        var kind = db.Database.IsSqlite() ? DbKind.Sqlite : db.Database.IsNpgsql() ? DbKind.Postgres : DbKind.Of(config);
        if (kind == DbKind.Sqlite)
        {
            var file = Path.Combine(dir, $"gnezdo-{what}-{stamp}.db");
            await db.Database.ExecuteSqlRawAsync("VACUUM INTO {0}", [file], ct);
            return file;
        }
        if (kind != DbKind.Postgres)
            throw new BackupException("A backup from GNEZDO works with PostgreSQL and SQLite; back up SQL Server with its own tools.");

        var pg = new Npgsql.NpgsqlConnectionStringBuilder(config.GetConnectionString("Gnezdo") ?? "");
        var dump = Path.Combine(dir, $"gnezdo-{what}-{stamp}.dump");
        var psi = new ProcessStartInfo(config["Gnezdo:PgDump"] is { Length: > 0 } exe ? exe : "pg_dump")
        {
            RedirectStandardError = true, RedirectStandardOutput = true, UseShellExecute = false,
        };
        foreach (var a in new[] { "-Fc", "-f", dump, "-h", pg.Host ?? "localhost", "-p", (pg.Port is > 0 ? pg.Port : 5432).ToString(), "-U", pg.Username ?? "", pg.Database ?? "gnezdo" })
            psi.ArgumentList.Add(a);
        if (!string.IsNullOrEmpty(pg.Password)) psi.Environment["PGPASSWORD"] = pg.Password;
        try
        {
            using var p = Process.Start(psi) ?? throw new BackupException("pg_dump did not start.");
            var err = p.StandardError.ReadToEndAsync(ct);
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromMinutes(10));
            await p.WaitForExitAsync(timeout.Token);
            if (p.ExitCode != 0)
            {
                try { File.Delete(dump); } catch (IOException) { }
                throw new BackupException($"pg_dump failed: {(await err).Trim()}");
            }
        }
        catch (System.ComponentModel.Win32Exception)
        {
            throw new BackupException("pg_dump was not found: install PostgreSQL's client tools on this server (or set Gnezdo:PgDump in config.json).");
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new BackupException("pg_dump took more than 10 minutes.");
        }
        return dump;
    }
}
