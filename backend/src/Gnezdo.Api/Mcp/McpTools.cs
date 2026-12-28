using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Gnezdo.Api.Data;
using Gnezdo.Api.Endpoints;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Mcp;

/// <summary>
/// The AI connector's tools. Looking: parts, projects (where their parts stand), jobs with their nests,
/// stock and remnants. Preparing (a key with that right): a new job, parts and stock added to a job, a
/// nest started (Fast or Thorough, on the server, saved into the job as a new solution). A job open in
/// GNEZDO on someone's screen is not changed. Processing (cut paths), post processing and NC programs
/// are not here: they stay with people.
/// </summary>
public static class McpTools
{
    /// <summary>A tool's answer that is an error the AI should read (bad input, not allowed now).</summary>
    public sealed class ToolError(string message) : Exception(message);

    private const int MaxList = 200;

    public static string Instructions(AiKeys.Caller who) =>
        "GNEZDO is a nesting program for laser and plasma cutting. Parts (flat sheet-metal outlines imported from drawings) " +
        "belong to projects (order numbers). A job holds parts with quantities and stock sheets; nesting places the parts on " +
        "sheets as solutions; a person then processes one solution (cut paths) and post processes it into NC programs. " +
        "Sizes are millimetres. Part names often follow the drawing: {drawing}_{position}_{pieces}kos. " +
        (who.Prepare
            ? "You may look, and prepare jobs: make a job, add parts and stock, start a nest (it runs on the server; check it with nest_status). " +
              "You cannot process, post process or send anything to a machine: say so and leave it to a person. A job open in GNEZDO on someone's screen cannot be changed."
            : "This key may only look: it cannot make or change jobs.") +
        $" Changes you make are saved under the name \"{who.Name}\".";

    // ------------------------------------------------------------------ the list

    private static JsonObject Prop(string type, string description, JsonNode? extra = null)
    {
        var o = new JsonObject { ["type"] = type, ["description"] = description };
        if (extra is JsonObject e) foreach (var kv in e) o[kv.Key] = kv.Value?.DeepClone();
        return o;
    }

    private static JsonObject Tool(string name, string title, string description, bool readOnly, JsonObject props, params string[] required) => new()
    {
        ["name"] = name,
        ["title"] = title,
        ["description"] = description,
        ["inputSchema"] = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = props,
            ["required"] = new JsonArray(required.Select(r => (JsonNode)r).ToArray()),
            ["additionalProperties"] = false,
        },
        ["annotations"] = new JsonObject { ["readOnlyHint"] = readOnly, ["destructiveHint"] = false, ["openWorldHint"] = false },
    };

    private static JsonObject PartsArray(string description) => Prop("array", description, new JsonObject
    {
        ["items"] = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = new JsonObject
            {
                ["partId"] = Prop("string", "The part's id (search_parts)."),
                ["qty"] = Prop("integer", "Pieces to cut in this job.", new JsonObject { ["minimum"] = 1 }),
                ["qtyMax"] = Prop("integer", "Optional: nesting may add copies up to this into space that would be scrap."),
            },
            ["required"] = new JsonArray("partId", "qty"),
        },
    });

    private static JsonObject SheetsArray(string description) => Prop("array", description, new JsonObject
    {
        ["items"] = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = new JsonObject
            {
                ["material"] = Prop("string", "Material, as the parts have it (e.g. S235)."),
                ["thicknessMm"] = Prop("number", "Thickness [mm]."),
                ["lengthMm"] = Prop("number", "Sheet length, X [mm] (e.g. 3000)."),
                ["widthMm"] = Prop("number", "Sheet width, Y [mm] (e.g. 1500)."),
                ["qty"] = Prop("integer", "Sheets in stock; leave out with unlimited."),
                ["unlimited"] = Prop("boolean", "As many as needed (default when qty is not given)."),
            },
            ["required"] = new JsonArray("material", "thicknessMm", "lengthMm", "widthMm"),
        },
    });

    public static JsonArray List(AiKeys.Caller who)
    {
        var list = new List<JsonObject>
        {
            Tool("gnezdo_overview", "GNEZDO overview",
                "Machines, the materials and thicknesses parts are kept in, and how many parts, projects and jobs there are. Start here.",
                true, new JsonObject()),
            Tool("search_parts", "Search parts",
                "Parts in the library (not deleted), newest first: id, name, project, material, thickness, ordered qty, size, area, rotations, mirror. All filters optional.",
                true, new JsonObject
                {
                    ["text"] = Prop("string", "Part name or description contains this (e.g. a drawing number)."),
                    ["project"] = Prop("string", "Project code contains this (e.g. 26-0412)."),
                    ["material"] = Prop("string", "Material, exactly (case does not matter)."),
                    ["thicknessMm"] = Prop("number", "Thickness [mm]."),
                    ["limit"] = Prop("integer", $"At most this many (default 50, up to {MaxList})."),
                }),
            Tool("get_part", "Part details",
                "One part: its data, holes (inner contours), engraving, the jobs it is in with their quantities.",
                true, new JsonObject { ["partId"] = Prop("string", "The part's id.") }, "partId"),
            Tool("search_projects", "Search projects",
                "Projects (order numbers) with their customer and how many parts and jobs they have, newest first.",
                true, new JsonObject
                {
                    ["text"] = Prop("string", "Code, name or customer contains this."),
                    ["limit"] = Prop("integer", "At most this many (default 50)."),
                }),
            Tool("project_status", "Project status",
                "Every part of a project and where it stands: imported, in a job, nested, sent to a machine, cut (pieces of each, per job and sheet).",
                true, new JsonObject { ["code"] = Prop("string", "The project code, exactly (e.g. 26-0412).") }, "code"),
            Tool("search_jobs", "Search jobs",
                "Saved jobs, newest first: id, name, machine, status (draft, nested, cut), sheets, last saved and by whom.",
                true, new JsonObject
                {
                    ["text"] = Prop("string", "Job name contains this."),
                    ["machine"] = Prop("string", "Machine id (gnezdo_overview)."),
                    ["status"] = Prop("string", "draft, nested or cut.", new JsonObject { ["enum"] = new JsonArray("draft", "nested", "cut") }),
                    ["limit"] = Prop("integer", "At most this many (default 50)."),
                }),
            Tool("get_job", "Job details",
                "A saved job: its parts (qty and pieces nested), stock sheets, solutions (sheets, material use, which is shown), sheets sent to the machine and cut, and whether it is open in GNEZDO now.",
                true, new JsonObject
                {
                    ["jobId"] = Prop("string", "The job's id."),
                    ["sheets"] = Prop("boolean", "Also list each sheet of the solution shown with its parts (default false)."),
                }, "jobId"),
            Tool("list_remnants", "Remnants",
                "Saved remnants (leftover sheet pieces) with size, material, thickness, pieces left and the jobs that have them reserved.",
                true, new JsonObject
                {
                    ["material"] = Prop("string", "Material, exactly."),
                    ["thicknessMm"] = Prop("number", "Thickness [mm]."),
                }),
            Tool("nest_status", "Nest status",
                "A nest started with start_nest: running, done (saved into the job as a new solution) or failed, with its sheets.",
                true, new JsonObject { ["runId"] = Prop("string", "What start_nest answered.") }, "runId"),
        };
        if (who.Prepare)
        {
            list.Add(Tool("create_job", "Make a job",
                "Makes and saves a new job with parts (and optionally stock sheets). Without a name it gets the machine's next job number. Without stock, a nest adds unlimited 3000 x 1500 sheets (the stock setting) of each material and thickness.",
                false, new JsonObject
                {
                    ["name"] = Prop("string", "Job name (default: the next number, e.g. 0042)."),
                    ["machine"] = Prop("string", "Machine id (default: the default machine)."),
                    ["parts"] = PartsArray("Parts and pieces."),
                    ["stock"] = SheetsArray("Stock sheets (optional)."),
                }, "parts"));
            list.Add(Tool("add_parts_to_job", "Add parts to a job",
                "Adds parts to a saved job (a part already in it gets the pieces added). Solutions it has are marked out of date.",
                false, new JsonObject { ["jobId"] = Prop("string", "The job's id."), ["parts"] = PartsArray("Parts and pieces to add.") }, "jobId", "parts"));
            list.Add(Tool("add_stock_to_job", "Add stock to a job",
                "Adds stock sheets to a saved job (the sheet gaps come from the machine's technology for that material and thickness).",
                false, new JsonObject { ["jobId"] = Prop("string", "The job's id."), ["sheets"] = SheetsArray("Sheets to add.") }, "jobId", "sheets"));
            list.Add(Tool("start_nest", "Start a nest",
                "Nests a saved job on the server: fast (about 30 s) or thorough (a few minutes). When it is done it is saved into the job as a new solution, for a person to look at, process and post process. Check it with nest_status.",
                false, new JsonObject
                {
                    ["jobId"] = Prop("string", "The job's id."),
                    ["mode"] = Prop("string", "fast or thorough (default fast).", new JsonObject { ["enum"] = new JsonArray("fast", "thorough") }),
                }, "jobId"));
        }
        return new JsonArray(list.Select(t => (JsonNode)t).ToArray());
    }

    // ------------------------------------------------------------------ arguments

    private static string? Str(JsonObject a, string k) =>
        a[k] is JsonValue v && v.TryGetValue<string>(out var s) && s.Trim().Length > 0 ? s.Trim() : null;

    /// <summary>A number given (as a number, or text like "2,5"); null when not given. Given but not a number: the model
    /// is told, rather than the filter quietly left out (which answered with everything).</summary>
    private static decimal? Dec(JsonObject a, string k) => a[k] switch
    {
        null => null,
        JsonValue v when v.TryGetValue<decimal>(out var d) => d,
        JsonValue v when v.TryGetValue<string>(out var s) && s.Trim().Length == 0 => null,
        JsonValue v when v.TryGetValue<string>(out var s) && decimal.TryParse(s.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) => d,
        _ => throw new ToolError($"{k} must be a number."),
    };

    private static int? Int(JsonObject a, string k) => Dec(a, k) is { } d
        ? (d is >= int.MinValue and <= int.MaxValue ? (int)Math.Round(d) : throw new ToolError($"{k} is too big."))
        : null;

    private static bool? Bool(JsonObject a, string k) => a[k] switch
    {
        null => null,
        JsonValue v when v.TryGetValue<bool>(out var b) => b,
        _ => throw new ToolError($"{k} must be true or false."),
    };

    /// <summary>The most pieces of one part, and stock sheets of one size, a job takes from the AI connector.</summary>
    public const int MaxPieces = 100_000, MaxSheets = 10_000;

    private static int Limit(JsonObject a, int def = 50) => Int(a, "limit") switch
    {
        null => def,
        < 1 => throw new ToolError($"limit is 1 to {MaxList}."),
        var n => Math.Min(n.Value, MaxList),   // more than MaxList: MaxList, as the description says
    };

    private static int Id(JsonObject a, string k, string what)
    {
        var s = Str(a, k) ?? (a[k] is JsonValue v && v.TryGetValue<int>(out var n) ? n.ToString(CultureInfo.InvariantCulture) : null);
        return int.TryParse(s, NumberStyles.None, CultureInfo.InvariantCulture, out var id) ? id : throw new ToolError($"Give {what} ({k}).");
    }

    private static string Iv(int n) => n.ToString(CultureInfo.InvariantCulture);
    private static string Mat(string s) => s.Trim().ToLowerInvariant();
    private static bool Same(decimal a, decimal b) => Math.Abs(a - b) < 0.0001m;

    // ------------------------------------------------------------------ calls

    /// <summary>Runs a tool; null when there is no such tool (for this key).</summary>
    public static async Task<JsonNode?> CallAsync(string name, JsonObject a, AiKeys.Caller who, IServiceProvider sp, CancellationToken ct)
    {
        // an argument the tool does not have (a guessed name: "query" for "text") is told, not left out: left out,
        // the answer would be everything, and the model would take it as filtered
        if (List(who).OfType<JsonObject>().FirstOrDefault(t => t["name"]?.GetValue<string>() == name)?["inputSchema"]?["properties"] is JsonObject props)
        {
            var unknown = a.Select(kv => kv.Key).Where(k => !props.ContainsKey(k)).ToList();
            if (unknown.Count > 0)
                throw new ToolError($"{name} has no argument {string.Join(", ", unknown)}. It takes: {string.Join(", ", props.Select(p => p.Key))}.");
        }
        var db = sp.GetRequiredService<GnezdoDb>();
        switch (name)
        {
            case "gnezdo_overview": return await OverviewAsync(db, ct);
            case "search_parts": return await SearchPartsAsync(db, a, ct);
            case "get_part": return await GetPartAsync(db, a, ct);
            case "search_projects": return await SearchProjectsAsync(db, a, ct);
            case "project_status":
            {
                var code = Str(a, "code") ?? throw new ToolError("Give the project code (code).");
                var st = await StatusApi.ProjectStatusAsync(db, code, ct) ?? throw new ToolError($"There is no project {code} in GNEZDO.");
                return JsonSerializer.SerializeToNode(new { project = new { st.Project.Code, st.Project.Name, st.Project.Customer }, parts = st.Parts }, Web);
            }
            case "search_jobs": return await SearchJobsAsync(db, a, ct);
            case "get_job": return await GetJobAsync(db, sp.GetRequiredService<JobLocks>(), a, ct);
            case "list_remnants": return await RemnantsAsync(db, a, ct);
            case "nest_status": return sp.GetRequiredService<McpNests>().Status(Str(a, "runId") ?? throw new ToolError("Give the runId start_nest answered."));
        }
        if (!who.Prepare)
        {
            if (name is "create_job" or "add_parts_to_job" or "add_stock_to_job" or "start_nest")
                throw new ToolError($"This key may only look: {name} needs a key that may also prepare (an admin sets that in Settings → Administration → AI connector).");
            return null;
        }
        switch (name)
        {
            case "create_job": return await CreateJobAsync(db, sp, a, who, ct);
            case "add_parts_to_job": return await AddPartsAsync(db, sp, a, who, ct);
            case "add_stock_to_job": return await AddStockAsync(db, sp, a, who, ct);
            case "start_nest":
            {
                var id = Id(a, "jobId", "the job's id");
                var mode = Str(a, "mode") ?? "fast";
                if (mode is not ("fast" or "thorough")) throw new ToolError("Mode is fast or thorough.");
                return await sp.GetRequiredService<McpNests>().StartAsync(db, id, mode, who, ct);
            }
        }
        return null;
    }

    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    private static async Task<JsonNode> OverviewAsync(GnezdoDb db, CancellationToken ct)
    {
        var machines = await JobSetup.MachinesAsync(db, ct);
        var stock = await db.Parts.AsNoTracking().Where(p => p.DeletedAt == null)
            .GroupBy(p => new { p.Material.Name, p.ThicknessMm }).Select(g => new { g.Key.Name, g.Key.ThicknessMm, Parts = g.Count() })
            .ToListAsync(ct);
        return JsonSerializer.SerializeToNode(new
        {
            machines = machines.List.Select(m => new { m.Id, m.Name, isDefault = m.Id == machines.DefaultId, m.Origin }),
            materials = stock.GroupBy(s => s.Name).OrderBy(g => g.Key)
                .Select(g => new { material = g.Key, thicknessesMm = g.Select(x => x.ThicknessMm).OrderBy(t => t), parts = g.Sum(x => x.Parts) }),
            parts = await db.Parts.CountAsync(p => p.DeletedAt == null, ct),
            projects = await db.Projects.CountAsync(ct),
            jobs = await db.Jobs.CountAsync(ct),
            jobsNotCut = await db.Jobs.CountAsync(j => j.CutAt == null, ct),
        }, Web)!;
    }

    private static async Task<JsonNode> SearchPartsAsync(GnezdoDb db, JsonObject a, CancellationToken ct)
    {
        var q = db.Parts.AsNoTracking().Where(p => p.DeletedAt == null);
        if (Str(a, "text") is { } t) { var pat = TextSearch.Pattern(db, t); q = q.Where(p => EF.Functions.Like(p.Name, pat, TextSearch.Escape) || EF.Functions.Like(p.Description, pat, TextSearch.Escape)); }
        if (Str(a, "project") is { } pr) { var pat = TextSearch.Pattern(db, pr); q = q.Where(p => p.Project != null && EF.Functions.Like(p.Project.Code, pat, TextSearch.Escape)); }
        if (Dec(a, "thicknessMm") is { } th) q = q.Where(p => p.ThicknessMm == th);
        var rows = await q.OrderByDescending(p => p.CreatedAt).ThenByDescending(p => p.Id)
            .Select(p => new
            {
                p.Id, p.Name, p.Description, Project = p.Project != null ? p.Project.Code : "", Material = p.Material.Name, p.ThicknessMm, p.Qty,
                p.WidthMm, p.HeightMm, p.AreaMm2, p.Rotations, p.Mirror, p.Filler, p.CommonCut, p.Engraved, p.CreatedAt,
            })
            .Take(2000).ToListAsync(ct);
        var mat = Str(a, "material");
        var list = rows.Where(r => mat is null || Mat(r.Material) == Mat(mat)).Take(Limit(a)).ToList();
        return JsonSerializer.SerializeToNode(new
        {
            count = list.Count,
            parts = list.Select(r => new
            {
                partId = Iv(r.Id), r.Name, r.Description, r.Project, r.Material, r.ThicknessMm, orderedQty = r.Qty,
                sizeMm = $"{r.WidthMm:0.#} x {r.HeightMm:0.#}".Replace(',', '.'), areaMm2 = Math.Round(r.AreaMm2),
                rotations = Rotations(r.Rotations), r.Mirror, r.Filler, r.CommonCut, r.Engraved, imported = r.CreatedAt,
            }),
        }, Web)!;
    }

    private static int[] Rotations(string s) =>
        s.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(x => int.TryParse(x, NumberStyles.None, CultureInfo.InvariantCulture, out var n) ? n : 0).Where(n => n > 0).ToArray();

    private static async Task<JsonNode> GetPartAsync(GnezdoDb db, JsonObject a, CancellationToken ct)
    {
        var id = Id(a, "partId", "the part's id");
        var p = await db.Parts.AsNoTracking().Include(x => x.Project).Include(x => x.Material).FirstOrDefaultAsync(x => x.Id == id, ct)
            ?? throw new ToolError($"There is no part {id}.");
        var jobs = await db.JobParts.AsNoTracking().Where(jp => jp.PartId == id)
            .Select(jp => new { jobId = jp.Job.Id, job = jp.Job.Name, jp.Job.Machine, qty = jp.Qty, status = jp.Job.Status, cut = jp.Job.CutAt != null, jp.Job.ModifiedAt })
            .OrderByDescending(x => x.ModifiedAt).Take(50).ToListAsync(ct);
        // contours: each "M" of the outline path starts one; the first is the outline
        var contours = p.OutlinePath.Count(c => c == 'M');
        var name = StatusApi.ParseName(p.Name);
        return JsonSerializer.SerializeToNode(new
        {
            partId = Iv(p.Id), p.Name, drawing = name.Drawing, position = name.Position, piecesInName = name.Pieces, p.Description,
            project = p.Project?.Code ?? "", customer = p.Project?.Customer ?? "", material = p.Material.Name, p.ThicknessMm, orderedQty = p.Qty,
            widthMm = Math.Round(p.WidthMm, 2), heightMm = Math.Round(p.HeightMm, 2), areaMm2 = Math.Round(p.AreaMm2),
            holes = Math.Max(0, contours - 1), engraved = p.Engraved, rotations = Rotations(p.Rotations), p.Mirror, p.Filler, p.CommonCut,
            p.SourceFile, p.Revision, deleted = p.DeletedAt != null, imported = p.CreatedAt, modified = p.ModifiedAt,
            jobs = jobs.Select(j => new { jobId = Iv(j.jobId), j.job, j.Machine, j.qty, status = StatusText(j.status, j.cut) }),
        }, Web)!;
    }

    private static string StatusText(JobStatus s, bool cut) => cut ? "cut" : s == JobStatus.Draft ? "draft" : "nested";

    private static async Task<JsonNode> SearchProjectsAsync(GnezdoDb db, JsonObject a, CancellationToken ct)
    {
        var q = db.Projects.AsNoTracking();
        if (Str(a, "text") is { } t)
        {
            var pat = TextSearch.Pattern(db, t);
            q = q.Where(p => EF.Functions.Like(p.Code, pat, TextSearch.Escape) || EF.Functions.Like(p.Name, pat, TextSearch.Escape)
                || (p.Customer != null && EF.Functions.Like(p.Customer, pat, TextSearch.Escape)));
        }
        var rows = await q.OrderByDescending(p => p.CreatedAt).Take(Limit(a))
            .Select(p => new
            {
                p.Code, p.Name, p.Customer, p.CreatedAt, Parts = p.Parts.Count(x => x.DeletedAt == null),
                Jobs = db.JobParts.Where(jp => jp.Part.ProjectId == p.Id).Select(jp => jp.JobId).Distinct().Count(),
            })
            .ToListAsync(ct);
        return JsonSerializer.SerializeToNode(new { count = rows.Count, projects = rows }, Web)!;
    }

    private static async Task<JsonNode> SearchJobsAsync(GnezdoDb db, JsonObject a, CancellationToken ct)
    {
        var q = db.Jobs.AsNoTracking();
        if (Str(a, "text") is { } t) { var pat = TextSearch.Pattern(db, t); q = q.Where(j => EF.Functions.Like(j.Name, pat, TextSearch.Escape)); }
        if (Str(a, "machine") is { } m) q = q.Where(j => j.Machine == m);
        switch (Str(a, "status"))
        {
            case "cut": q = q.Where(j => j.CutAt != null); break;
            case "nested": q = q.Where(j => j.CutAt == null && j.Status != JobStatus.Draft); break;
            case "draft": q = q.Where(j => j.CutAt == null && j.Status == JobStatus.Draft); break;
            case null: break;
            case var other: throw new ToolError($"status \"{other}\" is not one of cut, nested, draft.");
        }
        var rows = await q.OrderByDescending(j => j.ModifiedAt).Take(Limit(a))
            .Select(j => new { j.Id, j.Name, j.Machine, j.Status, Cut = j.CutAt != null, j.SheetCount, j.CreatedAt, j.ModifiedAt, j.ModifiedBy, Parts = j.Parts.Count, Pieces = j.Parts.Sum(p => p.Qty) })
            .ToListAsync(ct);
        return JsonSerializer.SerializeToNode(new
        {
            count = rows.Count,
            jobs = rows.Select(j => new
            {
                jobId = Iv(j.Id), j.Name, j.Machine, status = StatusText(j.Status, j.Cut), sheets = j.SheetCount, partTypes = j.Parts, pieces = j.Pieces,
                j.CreatedAt, saved = j.ModifiedAt, savedBy = j.ModifiedBy,
            }),
        }, Web)!;
    }

    private static JsonArray Array(string json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try { return JsonNode.Parse(json) as JsonArray ?? []; } catch (JsonException) { return []; }
    }

    private static JsonObject? Object(string json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonNode.Parse(json) as JsonObject; } catch (JsonException) { return null; }
    }

    private static string S(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : n?.ToString() ?? "";
    private static double D(JsonNode? n) => JobSetup.Num(n);

    private static async Task<JsonNode> GetJobAsync(GnezdoDb db, JobLocks locks, JsonObject a, CancellationToken ct)
    {
        var id = Id(a, "jobId", "the job's id");
        var j = await db.Jobs.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw new ToolError($"There is no job {id}.");
        var parts = await db.JobParts.AsNoTracking().Where(jp => jp.JobId == id).OrderBy(jp => jp.No)
            .Select(jp => new { jp.PartId, jp.Part.Name, Project = jp.Part.Project != null ? jp.Part.Project.Code : "", Material = jp.Material ?? jp.Part.Material.Name, Thickness = jp.ThicknessMm ?? jp.Part.ThicknessMm, jp.Qty, jp.QtyMax, jp.No, jp.Part.AreaMm2 })
            .ToListAsync(ct);
        var nested = StatusApi.NestedOf(j.Nest);
        var area = parts.ToDictionary(p => Iv(p.PartId), p => p.AreaMm2);
        var nest = Object(j.Nest);
        var selected = S(nest?["selected"]);
        var sols = (nest?["solutions"] as JsonArray)?.OfType<JsonObject>().ToList() ?? [];
        var sent = await db.NcSent.AsNoTracking().Where(s => s.JobId == id).OrderBy(s => s.Sheet)
            .Select(s => new { s.Sheet, s.File, s.Machine, s.SentAt, s.SentBy, cut = s.CutAt != null, s.CutAt }).ToListAsync(ct);
        var showSheets = Bool(a, "sheets") == true;
        object SheetOf(JsonObject sh, int i)
        {
            var placed = (sh["parts"] as JsonArray)?.OfType<JsonObject>().Select(p => S(p["partId"])).ToList() ?? [];
            var used = placed.Sum(p => area.GetValueOrDefault(p));
            double l = D(sh["lengthMm"]), w = D(sh["widthMm"]);
            return new
            {
                sheet = i + 1, material = S(sh["material"]), thicknessMm = D(sh["thicknessMm"]), sizeMm = $"{l:0.#} x {w:0.#}".Replace(',', '.'),
                timesCut = sh["cutNumber"] is JsonValue ? (int)D(sh["cutNumber"]) : 1, pieces = placed.Count,
                materialUsePct = l * w > 0 ? Math.Round(100 * used / (l * w), 1) : 0, processed = sh["cut"] is JsonObject,
                parts = showSheets ? placed.GroupBy(p => p).Select(g => new { partId = g.Key, pieces = g.Count() }) : null,
            };
        }
        var holder = locks.HolderOf(id);
        return JsonSerializer.SerializeToNode(new
        {
            jobId = Iv(j.Id), j.Name, j.Machine, status = StatusText(j.Status, j.CutAt != null), j.CreatedAt, saved = j.ModifiedAt, savedBy = j.ModifiedBy,
            cutAt = j.CutAt, openNow = holder is null ? null : $"open in GNEZDO by {holder.User} since {ShopTime.Clock(holder.Since)} (shop time)",
            parts = parts.Select(p => new { partId = Iv(p.PartId), id = p.No, p.Name, p.Project, p.Material, thicknessMm = p.Thickness, p.Qty, p.QtyMax, nested = nested.GetValueOrDefault(Iv(p.PartId)) }),
            stock = Array(j.Stock).OfType<JsonObject>().Select(s => new
            {
                material = S(s["material"]), thicknessMm = D(s["thicknessMm"]), lengthMm = D(s["lengthMm"]), widthMm = D(s["widthMm"]),
                qty = s["unlimited"] is JsonValue u && u.TryGetValue<bool>(out var un) && un ? null : (int?)D(s["qty"]), source = S(s["source"]), remnant = S(s["remnant"]) is { Length: > 0 } r ? r : null,
            }),
            solutions = sols.Select(s =>
            {
                var sheets = (s["result"]?["sheets"] as JsonArray)?.OfType<JsonObject>().ToList() ?? [];
                var shown = S(s["id"]) == selected || (selected.Length == 0 && s == sols[^1]);
                return new
                {
                    no = (int)D(s["no"]), mode = S(s["mode"]), shown, outdated = s["outdated"] is JsonValue o && o.TryGetValue<bool>(out var od) && od,
                    seconds = Math.Round(D(s["seconds"])), sheetCount = sheets.Count, processed = s["process"] is not null,
                    sheets = shown || showSheets ? sheets.Select(SheetOf) : null,
                };
            }),
            sentToMachine = sent,
        }, Web)!;
    }

    private static async Task<JsonNode> RemnantsAsync(GnezdoDb db, JsonObject a, CancellationToken ct)
    {
        var row = await db.Settings.AsNoTracking().FirstOrDefaultAsync(x => x.Key == "remnants", ct);
        var list = Array(row?.Value ?? "").OfType<JsonObject>();
        var mat = Str(a, "material");
        var th = Dec(a, "thicknessMm");
        var reserved = new Dictionary<string, List<string>>();
        foreach (var j in await db.Jobs.AsNoTracking().Where(j => j.CutAt == null && j.Stock.Contains("\"remnant\"")).Select(j => new { j.Name, j.Stock }).ToListAsync(ct))
            foreach (var n in Array(j.Stock).OfType<JsonObject>().Select(o => S(o["remnant"])).Where(n => n.Length > 0).Distinct())
                (reserved.TryGetValue(n, out var l) ? l : reserved[n] = []).Add(j.Name);
        var rows = list.Where(r => (mat is null || Mat(S(r["material"])) == Mat(mat)) && (th is null || Same((decimal)D(r["thicknessMm"]), th.Value)))
            .Select(r =>
            {
                var qty = r["qty"] is JsonValue ? (int)D(r["qty"]) : 1;
                var used = (r["used"] as JsonArray)?.Count ?? 0;
                return new
                {
                    name = S(r["name"]), material = S(r["material"]), thicknessMm = D(r["thicknessMm"]),
                    sizeMm = $"{D(r["widthMm"]):0.#} x {D(r["heightMm"]):0.#}".Replace(',', '.'), areaMm2 = Math.Round(D(r["areaMm2"])),
                    piecesLeft = Math.Max(0, qty - used), note = S(r["note"]) is { Length: > 0 } nt ? nt : null,
                    reservedIn = reserved.GetValueOrDefault(S(r["name"])),
                };
            })
            .Where(r => r.piecesLeft > 0).Take(MaxList).ToList();
        return JsonSerializer.SerializeToNode(new { count = rows.Count, remnants = rows }, Web)!;
    }

    // ------------------------------------------------------------------ preparing

    private sealed record PartIn(int Id, int Qty, int? QtyMax);

    private static List<PartIn> PartsIn(JsonObject a)
    {
        if (a["parts"] is not JsonArray arr || arr.Count == 0) throw new ToolError("Give the parts: [{ partId, qty }].");
        var list = new List<PartIn>();
        foreach (var o in arr.OfType<JsonObject>())
        {
            var id = Id(o, "partId", "each part's id");
            var qty = Int(o, "qty") ?? 0;
            if (qty < 1) throw new ToolError($"Part {id}: qty must be 1 or more.");
            if (qty > MaxPieces) throw new ToolError($"Part {id}: {qty} pieces is more than a job takes (at most {MaxPieces}).");
            var max = Int(o, "qtyMax");
            if (max is { } mx && (mx < qty || mx > MaxPieces)) throw new ToolError($"Part {id}: qtyMax must be from qty ({qty}) to {MaxPieces}.");
            list.Add(new PartIn(id, qty, max));
        }
        var merged = list.GroupBy(p => p.Id).Select(g => new PartIn(g.Key, g.Sum(x => x.Qty), g.Max(x => x.QtyMax))).ToList();
        if (merged.FirstOrDefault(p => p.Qty > MaxPieces) is { } big) throw new ToolError($"Part {big.Id}: {big.Qty} pieces in all is more than a job takes (at most {MaxPieces}).");
        return merged;
    }

    private static async Task<JsonArray> SheetsInAsync(GnezdoDb db, JsonObject a, string key, string machineId, CancellationToken ct)
    {
        var arr = a[key] as JsonArray;
        var outp = new JsonArray();
        if (arr is null) return outp;
        var machines = await JobSetup.MachinesAsync(db, ct);
        var m = machines.Of(machineId);
        foreach (var o in arr.OfType<JsonObject>())
        {
            var mat = Str(o, "material") ?? throw new ToolError("Each sheet needs its material.");
            var th = Dec(o, "thicknessMm") ?? throw new ToolError("Each sheet needs its thicknessMm.");
            var l = Dec(o, "lengthMm") ?? throw new ToolError("Each sheet needs lengthMm.");
            var w = Dec(o, "widthMm") ?? throw new ToolError("Each sheet needs widthMm.");
            if (th <= 0 || l <= 0 || w <= 0 || l > 20000 || w > 20000) throw new ToolError($"Sheet {mat} {th} mm {l} x {w}: the sizes are not right.");
            var qty = Int(o, "qty");
            if (qty is < 1 or > MaxSheets) throw new ToolError($"Sheet {mat} {th} mm {l} x {w}: qty must be 1 to {MaxSheets} (or leave it out for unlimited).");
            var unlimited = Bool(o, "unlimited") ?? qty is null;
            outp.Add(JobSetup.Sheet(m, mat, th, l, w, unlimited ? 1 : Math.Max(1, qty ?? 1), unlimited, "manual"));
        }
        return outp;
    }

    private static async Task<(List<JobPartSave> Parts, string Missing)> CheckPartsAsync(GnezdoDb db, List<PartIn> parts, CancellationToken ct)
    {
        var ids = parts.Select(p => p.Id).ToList();
        var known = await db.Parts.AsNoTracking().Where(p => ids.Contains(p.Id) && p.DeletedAt == null).Select(p => p.Id).ToListAsync(ct);
        var missing = ids.Except(known).ToList();
        if (missing.Count > 0) throw new ToolError($"No such part (or deleted): {string.Join(", ", missing)}. Find parts with search_parts.");
        return (parts.Select((p, i) => new JobPartSave(Iv(p.Id), p.Qty, p.QtyMax is { } mx ? Math.Max(mx, p.Qty) : null, i + 1)).ToList(), "");
    }

    private static async Task<JsonNode> CreateJobAsync(GnezdoDb db, IServiceProvider sp, JsonObject a, AiKeys.Caller who, CancellationToken ct)
    {
        var parts = PartsIn(a);
        var machines = await JobSetup.MachinesAsync(db, ct);
        var machine = Str(a, "machine") is { } mid
            ? machines.List.Any(m => m.Id == mid) ? mid : throw new ToolError($"There is no machine {mid}; the machines: {string.Join(", ", machines.List.Select(m => m.Id))}.")
            : machines.DefaultId;
        var (list, _) = await CheckPartsAsync(db, parts, ct);
        var stock = await SheetsInAsync(db, a, "stock", machine, ct);
        var name = Str(a, "name") ?? await JobSetup.NextNameAsync(db, machine, ct);
        var res = await JobSave.SaveAsync(null, new JobSaveRequest(name, list, stock, null, who.Name, machine), db, sp.GetRequiredService<TimeProvider>(), ct);
        return Saved(res, $"Job {name} made");
    }

    /// <summary>The job to change: saved, not open on anyone's screen.</summary>
    private static async Task<Job> ChangeableAsync(GnezdoDb db, IServiceProvider sp, int id, CancellationToken ct)
    {
        var job = await db.Jobs.AsNoTracking().FirstOrDefaultAsync(j => j.Id == id, ct) ?? throw new ToolError($"There is no job {id}.");
        if (sp.GetRequiredService<JobLocks>().HolderOf(id) is { } h)
            throw new ToolError($"Job {job.Name} is open in GNEZDO by {h.User}: not changed. It can be changed when it is closed there.");
        if (job.CutAt is not null) throw new ToolError($"Job {job.Name} is marked as cut: not changed.");
        return job;
    }

    private static async Task<List<JobPartSave>> PartsOfAsync(GnezdoDb db, int id, CancellationToken ct) =>
        (await db.JobParts.AsNoTracking().Where(jp => jp.JobId == id).OrderBy(jp => jp.No).ToListAsync(ct))
            .Select(jp => new JobPartSave(Iv(jp.PartId), jp.Qty, Math.Max(jp.Qty, jp.QtyMax), jp.No, jp.Material, jp.ThicknessMm)).ToList();

    private static async Task<JsonNode> AddPartsAsync(GnezdoDb db, IServiceProvider sp, JsonObject a, AiKeys.Caller who, CancellationToken ct)
    {
        var job = await ChangeableAsync(db, sp, Id(a, "jobId", "the job's id"), ct);
        var add = PartsIn(a);
        await CheckPartsAsync(db, add, ct);
        var parts = await PartsOfAsync(db, job.Id, ct);
        var next = parts.Count == 0 ? 1 : parts.Max(p => p.No ?? 0) + 1;
        foreach (var p in add)
        {
            var i = parts.FindIndex(x => x.PartId == Iv(p.Id));
            if (i >= 0) parts[i] = parts[i] with { Qty = parts[i].Qty + p.Qty, QtyMax = Math.Max(parts[i].QtyMax ?? 0, parts[i].Qty + p.Qty) };
            else parts.Add(new JobPartSave(Iv(p.Id), p.Qty, p.QtyMax is { } mx ? Math.Max(mx, p.Qty) : null, next++));
        }
        // the solutions no longer have every part: out of date (kept, a person decides)
        var nest = Object(job.Nest);
        foreach (var s in (nest?["solutions"] as JsonArray)?.OfType<JsonObject>() ?? []) s["outdated"] = true;
        var res = await JobSave.SaveAsync(job.Id, new JobSaveRequest(job.Name, parts, Array(job.Stock), nest, who.Name, job.Machine, job.ModifiedAt), db, sp.GetRequiredService<TimeProvider>(), ct);
        return Saved(res, $"{add.Count} {(add.Count == 1 ? "part" : "parts")} added to job {job.Name}");
    }

    private static async Task<JsonNode> AddStockAsync(GnezdoDb db, IServiceProvider sp, JsonObject a, AiKeys.Caller who, CancellationToken ct)
    {
        var job = await ChangeableAsync(db, sp, Id(a, "jobId", "the job's id"), ct);
        var add = await SheetsInAsync(db, a, "sheets", job.Machine, ct);
        if (add.Count == 0) throw new ToolError("Give the sheets: [{ material, thicknessMm, lengthMm, widthMm, qty }].");
        var stock = Array(job.Stock);
        foreach (var s in add) stock.Add(s!.DeepClone());
        var res = await JobSave.SaveAsync(job.Id, new JobSaveRequest(job.Name, await PartsOfAsync(db, job.Id, ct), stock, Object(job.Nest), who.Name, job.Machine, job.ModifiedAt),
            db, sp.GetRequiredService<TimeProvider>(), ct);
        return Saved(res, $"{add.Count} stock {(add.Count == 1 ? "sheet" : "sheets")} added to job {job.Name}");
    }

    /// <summary>A job save's answer as the tool's: the job, or why not.</summary>
    internal static JsonNode Saved(IResult res, string done)
    {
        if (res is IValueHttpResult { Value: JobSavedDto d })
            return JsonSerializer.SerializeToNode(new { done, jobId = d.Id, name = d.Name, status = d.Status, sheets = d.SheetCount, saved = d.ModifiedAt }, Web)!;
        var text = res is IValueHttpResult { Value: { } v } ? JsonSerializer.Serialize(v, Web) : res.GetType().Name;
        throw new ToolError($"Not saved: {text}");
    }
}
