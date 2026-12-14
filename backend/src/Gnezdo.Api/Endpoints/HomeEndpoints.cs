using Gnezdo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Endpoints;

/// <summary>Query string of GET /api/jobs (the Job search panel). Empty fields are ignored.</summary>
public sealed class JobQuery
{
    public string? Name { get; set; }
    public string? Material { get; set; }
    public decimal? ThicknessMm { get; set; }
    /// <summary>Jobs containing parts of a project whose code contains this text.</summary>
    public string? Project { get; set; }
    /// <summary>"on:yyyy-mm-dd", "upTo:yyyy-mm-dd" or "from:yyyy-mm-dd".</summary>
    public string? Created { get; set; }
    public string? Modified { get; set; }
    /// <summary>Jobs that use a part whose name contains this text.</summary>
    public string? Part { get; set; }
    public string? Status { get; set; }
    /// <summary>
    /// Machine ids (from the "machines" setting), comma separated; an empty entry matches jobs saved
    /// without one (they use the default machine): "laser-1," = laser-1 or no machine set.
    /// </summary>
    public string? Machine { get; set; }
    /// <summary>name, created, modified (default), material, thickness, project.</summary>
    public string? Sort { get; set; }
    /// <summary>asc or desc; dates default to desc, others to asc.</summary>
    public string? Dir { get; set; }
    public int? Take { get; set; }
}

/// <summary>Lists on the home page, the import list of the parts panel, and job search.</summary>
public static class HomeEndpoints
{
    public static void MapHomeEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/imports/recent", (GnezdoDb db, int? take, CancellationToken ct) => ImportsAsync(db, Take(take, 8, 50), ct));
        app.MapGet("/api/imports", (GnezdoDb db, CancellationToken ct) => ImportsAsync(db, 200, ct));
        app.MapGet("/api/jobs/recent", RecentJobsAsync);
        app.MapGet("/api/jobs", SearchJobsAsync);
        app.MapGet("/api/jobs/{id:int}/parts", JobPartsAsync);
        app.MapGet("/api/projects/recent", RecentProjectsAsync);
        app.MapGet("/api/projects", ProjectOptionsAsync);
    }

    private static int Take(int? requested, int fallback, int max) => Math.Clamp(requested ?? fallback, 1, max);

    // ---- imports -----------------------------------------------------------

    private static async Task<List<ImportSummaryDto>> ImportsAsync(GnezdoDb db, int take, CancellationToken ct)
    {
        var batches = await db.ImportBatches.AsNoTracking()
            .OrderByDescending(i => i.ImportedAt)
            .Take(take)
            .Select(i => new
            {
                i.Id, i.Source, Project = i.Project != null ? i.Project.Code : "",
                PartCount = i.Parts.Count, i.ImportedAt, i.ImportedBy, i.Warnings,
            })
            .ToListAsync(ct);

        var ids = batches.Select(b => b.Id).ToList();
        var materials = await db.Parts.AsNoTracking().Live()
            .Where(p => ids.Contains(p.ImportBatchId))
            .Select(p => new { p.ImportBatchId, Material = p.Material.Name, p.ThicknessMm })
            .Distinct()
            .ToListAsync(ct);
        var byBatch = materials.ToLookup(m => m.ImportBatchId);

        return batches.Select(b => new ImportSummaryDto(
            b.Id.ToString(), b.Source, b.Project, b.PartCount,
            byBatch[b.Id].OrderBy(m => m.Material).ThenBy(m => m.ThicknessMm)
                .Select(m => Format.MaterialKey(m.Material, m.ThicknessMm)).ToList(),
            b.ImportedAt, b.ImportedBy, b.Warnings)).ToList();
    }

    // ---- jobs --------------------------------------------------------------

    private static async Task<List<JobSummaryDto>> RecentJobsAsync(GnezdoDb db, int? take, CancellationToken ct)
    {
        var jobs = db.Jobs.AsNoTracking().OrderByDescending(j => j.ModifiedAt).Take(Take(take, 8, 50));
        return await SummariesAsync(db, jobs, ct);
    }

    private static async Task<IResult> SearchJobsAsync(
        [AsParameters] JobQuery q, GnezdoDb db, ShopTime time, CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        DateFilter? created = null, modified = null;
        if (!string.IsNullOrWhiteSpace(q.Created))
        {
            if (DateFilter.TryParse(q.Created, out var f)) created = f;
            else errors["created"] = ["Use on:yyyy-mm-dd, upTo:yyyy-mm-dd or from:yyyy-mm-dd."];
        }
        if (!string.IsNullOrWhiteSpace(q.Modified))
        {
            if (DateFilter.TryParse(q.Modified, out var f)) modified = f;
            else errors["modified"] = ["Use on:yyyy-mm-dd, upTo:yyyy-mm-dd or from:yyyy-mm-dd."];
        }
        JobStatus? status = null;
        if (!string.IsNullOrWhiteSpace(q.Status))
        {
            if (Enum.TryParse<JobStatus>(q.Status, ignoreCase: true, out var s)) status = s;
            else errors["status"] = ["Use draft, nested, released or cut."];
        }
        if (!Sort.TryParse(q.Sort, q.Dir, out var sort, out var sortError))
            errors[sortError!.StartsWith("dir") ? "dir" : "sort"] = [sortError];
        if (errors.Count > 0) return Results.ValidationProblem(errors);

        IQueryable<Job> jobs = db.Jobs.AsNoTracking();

        var name = Clean(q.Name);
        if (name is not null) { var pat = TextSearch.Pattern(db, name); jobs = jobs.Where(j => EF.Functions.Like(j.Name, pat, TextSearch.Escape)); }

        // Material and thickness must match on the same part of the job.
        var material = Clean(q.Material);
        if (material is not null || q.ThicknessMm is not null)
        {
            var t = q.ThicknessMm;
            jobs = jobs.Where(j => j.Parts.Any(jp =>
                (material == null || jp.Part.Material.Name == material) &&
                (t == null || jp.Part.ThicknessMm == t)));
        }

        // Project: jobs that contain parts of a project whose code contains the text.
        var project = Clean(q.Project);
        if (project is not null)
        {
            var pat = TextSearch.Pattern(db, project);
            jobs = jobs.Where(j => j.Parts.Any(jp => jp.Part.Project != null && EF.Functions.Like(jp.Part.Project.Code, pat, TextSearch.Escape)));
        }

        // Part name: every job the part is used in.
        var part = Clean(q.Part);
        if (part is not null) { var pat = TextSearch.Pattern(db, part); jobs = jobs.Where(j => j.Parts.Any(jp => EF.Functions.Like(jp.Part.Name, pat, TextSearch.Escape))); }

        if (created is { } c)
        {
            var (from, to) = c.ToRange(time);
            if (from is { } f) jobs = jobs.Where(j => j.CreatedAt >= f);
            if (to is { } tt) jobs = jobs.Where(j => j.CreatedAt < tt);
        }
        if (modified is { } m)
        {
            var (from, to) = m.ToRange(time);
            if (from is { } f) jobs = jobs.Where(j => j.ModifiedAt >= f);
            if (to is { } tt) jobs = jobs.Where(j => j.ModifiedAt < tt);
        }
        if (status is { } st) jobs = jobs.Where(j => j.Status == st);
        if (q.Machine is not null)
        {
            var machines = q.Machine.Split(',').Select(m => m.Trim()).Distinct().ToList();
            jobs = jobs.Where(j => machines.Contains(j.Machine));
        }

        var take = Math.Clamp(q.Take ?? 500, 1, 500);
        return Results.Ok(await SummariesAsync(db, sort.Apply(jobs).Take(take), ct));
    }

    private static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    /// <summary>
    /// Job rows with part count and main material (the material/thickness with the most pieces).
    /// </summary>
    private static async Task<List<JobSummaryDto>> SummariesAsync(GnezdoDb db, IQueryable<Job> jobs, CancellationToken ct)
    {
        var rows = await jobs
            .Select(j => new { j.Id, j.Name, j.Status, j.SheetCount, j.CreatedAt, j.ModifiedAt, j.ModifiedBy, j.Machine })
            .ToListAsync(ct);
        var ids = rows.Select(r => r.Id).ToList();
        var lines = await db.JobParts.AsNoTracking()
            .Where(jp => ids.Contains(jp.JobId))
            .Select(jp => new
            {
                jp.JobId, jp.Qty, Material = jp.Part.Material.Name, jp.Part.ThicknessMm,
                Project = jp.Part.Project != null ? jp.Part.Project.Code : null,
                Own = jp.Material ?? jp.Part.Material.Name, OwnT = jp.ThicknessMm ?? jp.Part.ThicknessMm,
            })
            .ToListAsync(ct);
        var byJob = lines.ToLookup(l => l.JobId);
        var done = await DoneAsync(db, ids, ct);

        return rows.Select(r =>
        {
            (string Material, decimal ThicknessMm) main = byJob[r.Id]
                .GroupBy(l => (Material: l.Material, ThicknessMm: l.ThicknessMm))
                .OrderByDescending(g => g.Sum(l => l.Qty))
                .Select(g => g.Key)
                .FirstOrDefault((Material: "", ThicknessMm: 0m));
            return new JobSummaryDto(
                r.Id.ToString(), r.Name, main.Material, main.ThicknessMm,
                byJob[r.Id].Sum(l => l.Qty), r.SheetCount,
                r.Status.ToString().ToLowerInvariant(), r.CreatedAt, r.ModifiedAt, r.ModifiedBy,
                byJob[r.Id].Select(l => l.Project).OfType<string>().Distinct().Order(StringComparer.OrdinalIgnoreCase).ToList(),
                byJob[r.Id].Select(l => l.Material).Distinct().Order(StringComparer.OrdinalIgnoreCase).ToList(),
                byJob[r.Id].Select(l => l.ThicknessMm).Distinct().Order().ToList(),
                r.Machine, done.GetValueOrDefault(r.Id).Done,
                byJob[r.Id].Select(l => (l.Own, l.OwnT)).Distinct().OrderBy(k => k.Own, StringComparer.OrdinalIgnoreCase).ThenBy(k => k.OwnT)
                    .Select(k => new MaterialThicknessDto(k.Own, k.OwnT)).ToList(),
                done.GetValueOrDefault(r.Id).Why);
        }).ToList();
    }

    /// <summary>
    /// Which jobs are done (the home page's Nested; the rest are in progress): every part nested as many times as
    /// the job asks for, and every sheet of the nest post processed (an NC program written); or marked as cut.
    /// </summary>
    /// <summary>A job's state on the home page: Done, else Why it is still in progress.</summary>
    internal readonly record struct JobDone(bool Done, string? Why);

    internal static async Task<Dictionary<int, JobDone>> DoneAsync(GnezdoDb db, IReadOnlyCollection<int> ids, CancellationToken ct)
    {
        var jobs = await db.Jobs.AsNoTracking().Where(j => ids.Contains(j.Id))
            .Select(j => new { j.Id, j.Nest, j.SheetCount, Cut = j.CutAt != null }).ToListAsync(ct);
        var asked = (await db.JobParts.AsNoTracking().Where(jp => ids.Contains(jp.JobId) && jp.Qty > 0)
            .Select(jp => new { jp.JobId, jp.PartId, jp.Qty }).ToListAsync(ct)).ToLookup(x => x.JobId);
        var sent = (await db.NcSent.AsNoTracking().Where(s => ids.Contains(s.JobId)).Select(s => new { s.JobId, s.Sheet }).ToListAsync(ct))
            .ToLookup(x => x.JobId, x => x.Sheet);
        var out_ = new Dictionary<int, JobDone>();
        foreach (var j in jobs)
        {
            if (j.Cut) { out_[j.Id] = new(true, null); continue; }
            var parts = asked[j.Id].GroupBy(x => x.PartId).Select(g => (Id: g.Key, Qty: g.Sum(x => x.Qty))).ToList();
            if (parts.Count == 0) { out_[j.Id] = new(false, "no parts yet"); continue; }
            if (j.SheetCount <= 0) { out_[j.Id] = new(false, "not nested yet (or the nest not saved)"); continue; }
            var nested = StatusApi.NestedOf(j.Nest);
            var short_ = parts.Count(p => nested.GetValueOrDefault(p.Id.ToString(System.Globalization.CultureInfo.InvariantCulture)) < p.Qty);
            var posted = sent[j.Id].ToHashSet();
            var notPosted = Enumerable.Range(1, j.SheetCount).Where(s => !posted.Contains(s)).ToList();
            var why = new List<string>();
            if (short_ > 0) why.Add($"{short_} {(short_ == 1 ? "part is" : "parts are")} not nested as many times as asked");
            if (notPosted.Count > 0)
                why.Add(notPosted.Count == j.SheetCount ? "no sheet post processed yet"
                    : $"{(notPosted.Count == 1 ? "sheet" : "sheets")} {string.Join(", ", notPosted.Take(8))}{(notPosted.Count > 8 ? " …" : "")} not post processed");
            out_[j.Id] = new(why.Count == 0, why.Count == 0 ? null : string.Join("; ", why));
        }
        return out_;
    }

    private static async Task<IResult> JobPartsAsync(int id, GnezdoDb db, CancellationToken ct)
    {
        if (!await db.Jobs.AnyAsync(j => j.Id == id, ct)) return Results.NotFound();
        var rows = await db.JobParts.AsNoTracking()
            .Where(jp => jp.JobId == id)
            .OrderBy(jp => jp.No).ThenBy(jp => jp.Part.Name)
            .Select(jp => new
            {
                Dto = new PartDto(
                    jp.Part.Id.ToString(), jp.Part.Name, jp.Part.Project != null ? jp.Part.Project.Code : "",
                    jp.Part.Material.Name, jp.Part.ThicknessMm, jp.Part.Qty, jp.Part.WidthMm, jp.Part.HeightMm,
                    jp.Part.AreaMm2, jp.Part.OutlinePath, jp.Part.Description, jp.Part.Engraved,
                    jp.Part.ImportBatchId.ToString(), jp.Part.ImportBatch.ImportedAt, jp.Part.CreatedAt, jp.Part.ModifiedAt,
                    jp.Part.Revision, jp.Part.Project != null ? jp.Part.Project.Customer ?? "" : ""),
                jp.Qty, jp.QtyMax, jp.No, jp.Material, jp.ThicknessMm,
            })
            .ToListAsync(ct);
        // jobs saved before Qty max and ID numbers existed: max = req, numbers in name order
        return Results.Ok(rows.Select((r, i) => new JobPartDto(r.Dto, r.Qty, Math.Max(r.QtyMax, r.Qty), r.No > 0 ? r.No : i + 1, r.Material, r.ThicknessMm)).ToList());
    }

    // ---- projects ----------------------------------------------------------

    /// <summary>GET /api/projects: every project code for pick lists, newest first.</summary>
    private static async Task<List<ProjectOptionDto>> ProjectOptionsAsync(GnezdoDb db, CancellationToken ct) =>
        await db.Projects.AsNoTracking()
            .OrderByDescending(p => p.CreatedAt).ThenByDescending(p => p.Code)
            .Select(p => new ProjectOptionDto(p.Code, p.Name, p.Customer))
            .ToListAsync(ct);

    /// <summary>
    /// Projects ordered by last activity (newest part change or job change).
    /// Cut progress is 0 until cut sheets are tracked.
    /// </summary>
    private static async Task<List<ProjectSummaryDto>> RecentProjectsAsync(GnezdoDb db, int? take, CancellationToken ct)
    {
        var n = Take(take, 8, 50);

        var partStats = await db.Parts.AsNoTracking().Live()
            .Where(p => p.ProjectId != null)
            .GroupBy(p => p.ProjectId!.Value)
            .Select(g => new { ProjectId = g.Key, Count = g.Count(), Last = g.Max(p => p.ModifiedAt) })
            .ToListAsync(ct);

        var jobLinks = await db.JobParts.AsNoTracking()
            .Where(jp => jp.Part.ProjectId != null)
            .Select(jp => new { ProjectId = jp.Part.ProjectId!.Value, jp.JobId, jp.Job.ModifiedAt })
            .Distinct()
            .ToListAsync(ct);
        var jobsByProject = jobLinks.ToLookup(l => l.ProjectId);

        var projects = await db.Projects.AsNoTracking()
            .Select(p => new { p.Id, p.Code, p.Name, p.Customer, p.CreatedAt })
            .ToListAsync(ct);
        var stats = partStats.ToDictionary(s => s.ProjectId);

        return projects
            .Select(p =>
            {
                var s = stats.GetValueOrDefault(p.Id);
                var jobs = jobsByProject[p.Id].ToList();
                var last = new[] { p.CreatedAt, s?.Last ?? p.CreatedAt }
                    .Concat(jobs.Select(j => j.ModifiedAt)).Max();
                return new ProjectSummaryDto(
                    p.Id.ToString(), p.Code, p.Name, p.Customer, s?.Count ?? 0,
                    jobs.Select(j => j.JobId).Distinct().Count(), 0, last);
            })
            .OrderByDescending(p => p.LastActivityAt)
            .Take(n)
            .ToList();
    }
}
