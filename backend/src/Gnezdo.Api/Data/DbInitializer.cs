using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Gnezdo.Api.Data;

/// <summary>
/// Brings the database up to date on start: applies the migrations that have not run yet
/// (each in a transaction, existing data is kept), then optionally adds sample data.
/// Waits for SQL Server to come up (Docker starts it at the same time as the API).
/// </summary>
public static class DbInitializer
{
    /// <param name="attempts">Tries while SQL Server is not reachable yet (2 s apart); 1 from the setup page.</param>
    public static async Task InitializeAsync(IServiceProvider services, ILogger logger, CancellationToken ct = default, int attempts = 30)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GnezdoDb>();
        var options = scope.ServiceProvider.GetRequiredService<IOptions<GnezdoOptions>>().Value;

        for (var i = 1; ; i++)
        {
            try
            {
                if (db.Database.IsSqlite()) await PrepareSqliteAsync(db, ct);
                else if (db.Database.IsNpgsql()) await RefuseOtherDatabaseAsync(db, ct);
                else await RefuseOldDatabaseAsync(db, ct);
                var pending = (await db.Database.GetPendingMigrationsAsync(ct)).ToList();
                if (pending.Count > 0)
                {
                    logger.LogInformation("Updating the database: {Migrations}", string.Join(", ", pending));
                    await db.Database.MigrateAsync(ct);
                }
                break;
            }
            catch (OldDatabaseException) { throw; }
            catch (Exception ex) when (i < attempts && !ct.IsCancellationRequested)
            {
                logger.LogWarning("Database not reachable yet ({Attempt}/{Attempts}): {Message}", i, attempts, ex.Message);
                await Task.Delay(TimeSpan.FromSeconds(2), ct);
            }
        }

        await Gnezdo.Api.Auth.AuthEndpoints.EnsureAdminAsync(scope.ServiceProvider, db, logger, ct);

        if (options.SeedSampleData && !await db.Parts.IgnoreQueryFilters().AnyAsync(ct))
        {
            await SampleData.SeedAsync(db, DateTimeOffset.UtcNow, ct);
            logger.LogInformation("Sample data added.");
        }
    }

    /// <summary>The desktop build's file: its folder made; WAL, so reading goes on while a save is written.</summary>
    private static async Task PrepareSqliteAsync(GnezdoDb db, CancellationToken ct)
    {
        var file = new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(db.Database.GetConnectionString()).DataSource;
        if (Path.GetDirectoryName(Path.GetFullPath(file)) is { Length: > 0 } dir) Directory.CreateDirectory(dir);
        await db.Database.OpenConnectionAsync(ct);
        try { await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL;", ct); }
        finally { await db.Database.CloseConnectionAsync(); }
    }

    /// <summary>
    /// PostgreSQL: GNEZDO needs a database of its own. One with tables but no GNEZDO migration history
    /// belongs to another program: stop with a clear message instead of adding tables to it.
    /// </summary>
    private static async Task RefuseOtherDatabaseAsync(GnezdoDb db, CancellationToken ct)
    {
        if (!await db.Database.CanConnectAsync(ct)) return;   // no database yet: Migrate creates it
        var conn = db.Database.GetDbConnection();
        await db.Database.OpenConnectionAsync(ct);
        try
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT COUNT(*), COUNT(*) FILTER (WHERE table_name = '__EFMigrationsHistory') FROM information_schema.tables "
                + "WHERE table_schema NOT IN ('pg_catalog', 'information_schema') AND table_type = 'BASE TABLE'";
            await using var r = await cmd.ExecuteReaderAsync(ct);
            await r.ReadAsync(ct);
            if (r.GetInt64(0) > 0 && r.GetInt64(1) == 0)
                throw new OldDatabaseException(
                    $"Database '{conn.Database}' already has {r.GetInt64(0)} tables of another program. GNEZDO needs a database of its own: "
                    + "create an empty one (see INSTALL-linux.txt) and put its name in the connection.");
        }
        finally { await db.Database.CloseConnectionAsync(); }
    }

    /// <summary>
    /// Databases made before migrations (with EnsureCreated) have tables but no migration
    /// history. Migrating them would fail half way, so stop with a clear message instead.
    /// They only ever held test data: drop the database once and start GNEZDO again.
    /// </summary>
    private static async Task RefuseOldDatabaseAsync(GnezdoDb db, CancellationToken ct)
    {
        if (!await db.Database.CanConnectAsync(ct)) return;   // no database yet: Migrate creates it
        var conn = db.Database.GetDbConnection();
        await db.Database.OpenConnectionAsync(ct);
        try
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT CASE WHEN OBJECT_ID(N'dbo.Parts') IS NOT NULL AND OBJECT_ID(N'dbo.__EFMigrationsHistory') IS NULL THEN 1 ELSE 0 END";
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) == 1)
                throw new OldDatabaseException(
                    $"Database '{conn.Database}' was created by an early GNEZDO version without migrations. " +
                    "It only holds test data: drop it once (DROP DATABASE) and start GNEZDO again to create it with migrations.");
        }
        finally { await db.Database.CloseConnectionAsync(); }
    }
}

public sealed class OldDatabaseException(string message) : Exception(message);

/// <summary>Loads Seed/sample-data.json (embedded) into an empty database.</summary>
public static class SampleData
{
    private sealed record SeedFile(List<SeedProject> Projects, List<SeedImport> Imports, List<SeedPart> Parts, List<SeedJob> Jobs);
    private sealed record SeedProject(string Code, string Name, string? Customer, double HoursAgo);
    private sealed record SeedImport(string Key, string Source, string Project, double HoursAgo, string By, int Warnings);
    private sealed record SeedPart(
        string Key, string Name, string Description, string Project, string Material, decimal ThicknessMm, int Qty,
        double W, double H, double AreaMm2, string Path, bool Engraved, string ImportKey,
        double CreatedHoursAgo, double ModifiedHoursAgo);
    private sealed record SeedJob(string Name, string Status, int Sheets, double CreatedHoursAgo, double HoursAgo, string By, List<JsonElement> Parts);

    public static async Task SeedAsync(GnezdoDb db, DateTimeOffset now, CancellationToken ct = default)
    {
        var seed = await LoadAsync(ct);
        DateTimeOffset Ago(double hours) => now.AddHours(-hours);

        var projects = seed.Projects.ToDictionary(
            p => p.Code,
            p => new Project { Code = p.Code, Name = p.Name, Customer = p.Customer, CreatedAt = Ago(p.HoursAgo) });
        var materials = seed.Parts.Select(p => p.Material).Distinct()
            .ToDictionary(m => m, m => new Material { Name = m });
        var imports = seed.Imports.ToDictionary(
            i => i.Key,
            i => new ImportBatch
            {
                Source = i.Source, Project = projects[i.Project], ImportedAt = Ago(i.HoursAgo),
                ImportedBy = i.By, Warnings = i.Warnings,
            });
        var parts = seed.Parts.ToDictionary(
            p => p.Key,
            p => new Part
            {
                Name = p.Name, Description = p.Description, Project = projects[p.Project],
                Material = materials[p.Material], ThicknessMm = p.ThicknessMm, Qty = p.Qty,
                WidthMm = p.W, HeightMm = p.H, AreaMm2 = p.AreaMm2, OutlinePath = p.Path,
                Engraved = p.Engraved, ImportBatch = imports[p.ImportKey],
                CreatedAt = Ago(p.CreatedHoursAgo), ModifiedAt = Ago(p.ModifiedHoursAgo),
            });
        // a sample job "cut" is cut as the app marks one (CutAt, CutBy), so the job list, Job search and the API agree
        var jobs = seed.Jobs.Select(j => new Job
        {
            Name = j.Name,
            Status = Enum.Parse<JobStatus>(j.Status, ignoreCase: true),
            CutAt = Enum.Parse<JobStatus>(j.Status, ignoreCase: true) == JobStatus.Cut ? Ago(j.HoursAgo) : null,
            CutBy = Enum.Parse<JobStatus>(j.Status, ignoreCase: true) == JobStatus.Cut ? j.By : "",
            SheetCount = j.Sheets,
            CreatedAt = Ago(j.CreatedHoursAgo),
            ModifiedAt = Ago(j.HoursAgo),
            ModifiedBy = j.By,
            // each entry is ["partKey", qty]
            Parts = j.Parts.Select((e, i) => new JobPart { Part = parts[e[0].GetString()!], Qty = e[1].GetInt32(), QtyMax = e[1].GetInt32(), No = i + 1 }).ToList(),
        });

        db.AddRange(projects.Values);
        db.AddRange(materials.Values);
        db.AddRange(imports.Values);
        db.AddRange(parts.Values);
        db.AddRange(jobs);
        await db.SaveChangesAsync(ct);
    }

    private static async Task<SeedFile> LoadAsync(CancellationToken ct)
    {
        await using var stream = typeof(SampleData).Assembly.GetManifestResourceStream("Gnezdo.Api.Seed.sample-data.json")
            ?? throw new InvalidOperationException("Embedded sample-data.json not found.");
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        return await JsonSerializer.DeserializeAsync<SeedFile>(stream, json, ct)
            ?? throw new InvalidOperationException("sample-data.json is empty.");
    }
}
