using System.Text.Json.Nodes;
using Gnezdo.Api.Data;
using Gnezdo.Api.Diagnostics;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Endpoints;

/// <summary>
/// Settings → Data → Automatic backup: a copy of the whole database every few weeks (the "backup" setting:
/// everyWeeks, 0 = never; keep, how many of these are kept). Checked a minute after GNEZDO starts and then every
/// hour, so a desktop that is not always on makes it the first time it runs once one is due. Only these
/// backups (gnezdo-auto-…) are ever deleted, the oldest first; Back up now and Start fresh keep theirs.
/// </summary>
public sealed class AutoBackup(IServiceScopeFactory scopes, IConfiguration config, TimeProvider clock, DiagLog log, string dataDir) : BackgroundService
{
    public const string Key = "backup";
    public const string Prefix = "gnezdo-auto-";

    /// <param name="EveryWeeks">0: no automatic backup.</param>
    public sealed record Rules(int EveryWeeks, int Keep);
    public static readonly Rules Default = new(1, 4);

    public static async Task<Rules> RulesAsync(GnezdoDb db, CancellationToken ct)
    {
        var s = await db.Settings.AsNoTracking().FirstOrDefaultAsync(x => x.Key == Key, ct);
        if (string.IsNullOrWhiteSpace(s?.Value)) return Default;
        try
        {
            var o = JsonNode.Parse(s.Value) as JsonObject;
            int Int(string k, int d) => o?[k] is JsonValue v && v.TryGetValue<double>(out var n) ? (int)Math.Round(n) : d;
            return new(Math.Clamp(Int("everyWeeks", Default.EveryWeeks), 0, 52), Math.Clamp(Int("keep", Default.Keep), 1, 100));
        }
        catch (System.Text.Json.JsonException) { return Default; }
    }

    /// <summary>The newest automatic backup in the folder (none yet: null).</summary>
    public static FileInfo? Last(string dir) => Directory.Exists(dir)
        ? new DirectoryInfo(dir).GetFiles(Prefix + "*").OrderByDescending(f => f.LastWriteTimeUtc).FirstOrDefault()
        : null;

    /// <summary>Deletes the automatic backups beyond the newest <paramref name="keep"/>; the others are left.</summary>
    public static int Prune(string dir, int keep)
    {
        if (!Directory.Exists(dir)) return 0;
        var n = 0;
        foreach (var f in new DirectoryInfo(dir).GetFiles(Prefix + "*").OrderByDescending(f => f.LastWriteTimeUtc).Skip(Math.Max(1, keep)))
        {
            try { f.Delete(); n++; }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        return n;
    }

    /// <summary>One check: a backup when one is due (then the oldest beyond Keep go). The file made, else null.</summary>
    public static async Task<string?> CheckAsync(GnezdoDb db, IConfiguration config, string dataDir, TimeProvider clock, CancellationToken ct)
    {
        // SQL Server is backed up with its own tools (MaintenanceEndpoints.BackupAsync)
        if (!db.Database.IsSqlite() && !db.Database.IsNpgsql()) return null;
        var rules = await RulesAsync(db, ct);
        if (rules.EveryWeeks <= 0) return null;
        var dir = MaintenanceEndpoints.BackupDir(config, dataDir);
        // an hour's slack: the hourly check that falls just short of the week does it
        if (Last(dir) is { } last && clock.GetUtcNow() - last.LastWriteTimeUtc < TimeSpan.FromDays(7 * rules.EveryWeeks) - TimeSpan.FromHours(1)) return null;
        var file = await MaintenanceEndpoints.BackupAsync(config, dataDir, db, clock, "auto", ct);
        Prune(dir, rules.Keep);
        return file;
    }

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        string? lastError = null;
        try
        {
            await Task.Delay(TimeSpan.FromMinutes(1), clock, ct);
            while (!ct.IsCancellationRequested)
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    var db = scope.ServiceProvider.GetRequiredService<GnezdoDb>();
                    if (await CheckAsync(db, config, dataDir, clock, ct) is { } file)
                    {
                        log.Write("maintenance", $"Automatic backup {Path.GetFileName(file)}");
                        lastError = null;
                    }
                }
                catch (Exception e) when (e is not OperationCanceledException)
                {
                    // written once, not every hour
                    if (e.Message != lastError) log.Write("maintenance", $"Automatic backup failed: {e.Message}");
                    lastError = e.Message;
                }
                await Task.Delay(TimeSpan.FromHours(1), clock, ct);
            }
        }
        catch (OperationCanceledException) { }
    }
}
