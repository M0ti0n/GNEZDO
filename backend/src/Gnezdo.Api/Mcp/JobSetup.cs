using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Gnezdo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Mcp;

/// <summary>
/// What the job tab does for a nest, for jobs prepared on the server (the AI connector): the machines and
/// their gaps (Settings → Machines, Technology), stock sheets as the tab keeps them, the next job number,
/// and the nest request (as job/nest.ts buildRequest). Kept to the same rules, so a job made here opens in
/// GNEZDO as if made there.
/// </summary>
public static class JobSetup
{
    public const double DefaultGapMm = 5;

    public sealed record Trims(double XMinus, double XPlus, double YMinus, double YPlus)
    {
        public JsonObject Json() => new() { ["xMinus"] = XMinus, ["xPlus"] = XPlus, ["yMinus"] = YMinus, ["yPlus"] = YPlus };
    }

    public sealed record TechRow(double ThicknessMm, double BorderMm, double PartGapMm, double KerfMm);
    public sealed record Tech(string[] Materials, double MinMm, double MaxMm, TechRow[] Rows);

    public sealed record Machine(string Id, string Name, string Origin, Trims Trims, double PartGapMm, double KerfMm, Tech[] Techs)
    {
        /// <summary>The sheet gaps for a material and thickness: the Technology row's, else the machine's (machine.ts gapsFor).</summary>
        public (Trims Trims, double PartGapMm, double? KerfMm) Gaps(string material, double thicknessMm)
        {
            var m = material.Trim().ToLowerInvariant();
            TechRow? row = null;
            foreach (var t in Techs)
            {
                if (t.Materials.Length > 0 && !t.Materials.Any(x => x.Trim().ToLowerInvariant() == m)) continue;
                var inRange = (t.MinMm == 0 && t.MaxMm == 0) || (thicknessMm >= t.MinMm - 1e-6 && thicknessMm <= (t.MaxMm == 0 ? double.MaxValue : t.MaxMm) + 1e-6);
                if (!inRange) continue;
                row = t.Rows.FirstOrDefault(r => Math.Abs(r.ThicknessMm - thicknessMm) < 1e-6);
                if (row is not null) break;
            }
            var trims = row is { BorderMm: > 0 } ? new Trims(row.BorderMm, row.BorderMm, row.BorderMm, row.BorderMm) : Trims;
            var kerf = row is { KerfMm: > 0 } ? row.KerfMm : KerfMm;
            return (trims, row is { PartGapMm: > 0 } ? row.PartGapMm : PartGapMm, kerf > 0 ? kerf : null);
        }
    }

    public sealed record Machines(string DefaultId, List<Machine> List)
    {
        public Machine Of(string? id) => List.FirstOrDefault(m => m.Id == id) ?? List.FirstOrDefault(m => m.Id == DefaultId) ?? List[0];
    }

    /// <summary>A number however it is held: a double, an int or a decimal (made here), a text ("4,5").</summary>
    internal static double Num(JsonNode? n, double def = 0) => n switch
    {
        JsonValue v when v.TryGetValue<string>(out var s) => double.TryParse(s.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : def,
        JsonValue v => double.TryParse(v.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : def,
        _ => def,
    };

    private static string Text(JsonNode? n, string def = "") => n is JsonValue v && v.TryGetValue<string>(out var s) && s.Length > 0 ? s : def;

    private static async Task<JsonNode?> SettingAsync(GnezdoDb db, string key, CancellationToken ct)
    {
        var s = await db.Settings.AsNoTracking().FirstOrDefaultAsync(x => x.Key == key, ct);
        if (string.IsNullOrWhiteSpace(s?.Value)) return null;
        try { return JsonNode.Parse(s.Value); } catch (JsonException) { return null; }
    }

    /// <summary>The machines (Settings → Machines); none saved: one laser with the defaults, as the app has.</summary>
    public static async Task<Machines> MachinesAsync(GnezdoDb db, CancellationToken ct)
    {
        var raw = await SettingAsync(db, "machines", ct) as JsonObject;
        var list = new List<Machine>();
        foreach (var o in (raw?["list"] as JsonArray)?.OfType<JsonObject>() ?? [])
        {
            var id = Text(o["id"]);
            if (id.Length == 0) continue;
            var t = o["trims"] as JsonObject;
            var techs = ((o["technologies"] as JsonArray)?.OfType<JsonObject>() ?? []).Select(x => new Tech(
                ((x["materials"] as JsonArray)?.Select(m => Text(m)).Where(m => m.Length > 0) ?? []).ToArray(),
                Num(x["minMm"]), Num(x["maxMm"]),
                ((x["rows"] as JsonArray)?.OfType<JsonObject>() ?? []).Select(r => new TechRow(Num(r["thicknessMm"]), Num(r["borderMm"]), Num(r["partGapMm"]), Num(r["kerfMm"]))).ToArray())).ToArray();
            list.Add(new Machine(id, Text(o["name"], id), Text(o["origin"], "top-left"),
                new Trims(Num(t?["xMinus"], DefaultGapMm), Num(t?["xPlus"], DefaultGapMm), Num(t?["yMinus"], DefaultGapMm), Num(t?["yPlus"], DefaultGapMm)),
                Num(o["partGapMm"], DefaultGapMm), Num(o["kerfMm"]), techs));
        }
        if (list.Count == 0) list.Add(new Machine("laser-1", "Laser 1", "top-left", new Trims(5, 5, 5, 5), DefaultGapMm, 0, []));
        var def = Text(raw?["defaultId"]);
        return new Machines(list.Any(m => m.Id == def) ? def : list[0].Id, list);
    }

    /// <summary>A stock sheet as the job tab keeps it (job/stock.ts newSheet), with the machine's gaps.</summary>
    public static JsonObject Sheet(Machine m, string material, decimal thicknessMm, decimal lengthMm, decimal widthMm, int qty, bool unlimited, string source)
    {
        var (trims, gap, kerf) = m.Gaps(material, (double)thicknessMm);
        var o = new JsonObject
        {
            ["id"] = $"st{DateTime.UtcNow.Ticks.ToString("x", CultureInfo.InvariantCulture)}{Interlocked.Increment(ref _seq)}",
            ["source"] = source, ["material"] = material.Trim(), ["thicknessMm"] = thicknessMm, ["lengthMm"] = lengthMm, ["widthMm"] = widthMm,
            ["qty"] = qty, ["unlimited"] = unlimited, ["trims"] = trims.Json(), ["partGapMm"] = gap,
            ["original"] = new JsonObject { ["lengthMm"] = lengthMm, ["widthMm"] = widthMm },
        };
        if (kerf is { } k) o["kerfMm"] = k;
        return o;
    }
    private static int _seq;

    /// <summary>The sheet size Add from: Parts uses (Settings → Stock), default 3000 x 1500.</summary>
    public static async Task<(decimal L, decimal W)> PartSheetSizeAsync(GnezdoDb db, CancellationToken ct)
    {
        var s = await SettingAsync(db, "stock", ct) as JsonObject;
        var l = Num(s?["globalLengthMm"], 3000);
        var w = Num(s?["globalWidthMm"], 1500);
        return ((decimal)(l > 0 ? l : 3000), (decimal)(w > 0 ? w : 1500));
    }

    /// <summary>The next job number of the machine's jobs named with a number only (0001, 0002 ...).</summary>
    public static async Task<string> NextNameAsync(GnezdoDb db, string machine, CancellationToken ct)
    {
        var names = await db.Jobs.AsNoTracking().Where(j => j.Machine == machine).Select(j => j.Name).ToListAsync(ct);
        var nums = names.Select(n => n.Trim()).Where(n => n.Length is > 0 and <= 9 && n.All(char.IsAsciiDigit)).ToList();
        var next = nums.Count == 0 ? 1 : nums.Max(n => long.Parse(n, CultureInfo.InvariantCulture)) + 1;
        var width = Math.Max(4, nums.Count == 0 ? 4 : nums.Max(n => n.Length));
        return next.ToString(CultureInfo.InvariantCulture).PadLeft(width, '0');
    }

    private static string Key(string material, double t) => $"{material.Trim().ToLowerInvariant()}|{t.ToString("0.###", CultureInfo.InvariantCulture)}";

    /// <summary>
    /// The request for a Fast or Thorough nest of a saved job (job/nest.ts buildRequest). Without stock the
    /// sheets come from the part list (one unlimited sheet per material and thickness, as Add from: Parts)
    /// and are returned to be saved with the job. Null request: why not.
    /// </summary>
    public static async Task<(JsonObject? Request, JsonArray Stock, bool StockAdded, string? Why)> NestRequestAsync(GnezdoDb db, Job job, string mode, CancellationToken ct)
    {
        var parts = await db.JobParts.AsNoTracking().Where(jp => jp.JobId == job.Id && jp.Qty > 0)
            .Select(jp => new
            {
                jp.PartId, jp.Part.Name, jp.Part.OutlinePath, jp.Qty, jp.Part.Rotations, jp.Part.Mirror,
                Material = jp.Material ?? jp.Part.Material.Name, Thickness = jp.ThicknessMm ?? jp.Part.ThicknessMm,
            })
            .ToListAsync(ct);
        if (parts.Count == 0) return (null, [], false, "The job has no parts with pieces to nest.");
        var machines = await MachinesAsync(db, ct);
        var machine = machines.Of(job.Machine);
        JsonArray stock;
        try { stock = string.IsNullOrWhiteSpace(job.Stock) ? [] : JsonNode.Parse(job.Stock) as JsonArray ?? []; }
        catch (JsonException) { stock = []; }
        var added = false;
        if (stock.Count == 0)
        {
            var (l, w) = await PartSheetSizeAsync(db, ct);
            foreach (var g in parts.GroupBy(p => Key(p.Material, (double)p.Thickness)))
            {
                var p = g.First();
                stock.Add(Sheet(machine, p.Material, p.Thickness, l, w, 1, true, "parts"));
            }
            added = true;
        }
        var sheets = stock.OfType<JsonObject>().ToList();
        // every material and thickness of the parts needs a sheet (job/nest.ts nestProblem)
        var have = sheets.Select(s => Key(Text(s["material"]), Num(s["thicknessMm"]))).ToHashSet();
        var lacking = parts.Select(p => (p.Material, p.Thickness)).Distinct().Where(p => !have.Contains(Key(p.Material, (double)p.Thickness))).ToList();
        if (lacking.Count > 0)
            return (null, stock, added, $"No stock sheet for {string.Join(", ", lacking.Select(p => $"{p.Material} {p.Thickness:0.##} mm"))}: add one (add_stock_to_job).");

        var rules = await SettingAsync(db, "nestingRules", ct) as JsonObject ?? new JsonObject();
        double R(string k, double def) => rules[k] is JsonValue ? Num(rules[k], def) : def;
        var req = new JsonObject
        {
            ["mode"] = mode, ["origin"] = machine.Origin, ["minutes"] = null, ["stopAfterMinutes"] = null, ["blocks"] = false, ["commonCut"] = false,
            ["partGapMm"] = DefaultGapMm, ["edgeGapMm"] = DefaultGapMm,
            ["blockMarginPct"] = R("blockMarginPct", 10), ["searchGrowth"] = R("searchGrowth", 1.5), ["cleanupPct"] = R("cleanupPct", 35),
            ["thoroughMinutes"] = R("thoroughMinutes", 3), ["thoroughCleanupPct"] = R("thoroughCleanupPct", 45),
            ["fastCleanup"] = rules["fastCleanup"] is JsonValue fc && fc.TryGetValue<bool>(out var f) ? f : true,
            ["secondNest"] = Text(rules["secondNest"], "off") == "auto",
            ["lastSheet"] = Text(rules["lastSheet"], "box"),
            ["parts"] = new JsonArray(parts.Select(p => (JsonNode)new JsonObject
            {
                ["id"] = p.PartId.ToString(CultureInfo.InvariantCulture), ["name"] = p.Name, ["path"] = p.OutlinePath, ["qty"] = p.Qty,
                ["rotations"] = new JsonArray(p.Rotations.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                    .Select(x => int.TryParse(x, NumberStyles.None, CultureInfo.InvariantCulture, out var n) ? n : 0).Where(n => n > 0).Select(n => (JsonNode)n).ToArray()),
                ["mirror"] = p.Mirror, ["material"] = p.Material, ["thicknessMm"] = p.Thickness,
            }).ToArray()),
            ["sheets"] = new JsonArray(sheets.Select(s =>
            {
                var o = new JsonObject
                {
                    ["id"] = s["id"]?.DeepClone(), ["material"] = s["material"]?.DeepClone(), ["thicknessMm"] = s["thicknessMm"]?.DeepClone(),
                    ["lengthMm"] = s["lengthMm"]?.DeepClone(), ["widthMm"] = s["widthMm"]?.DeepClone(),
                    ["qty"] = s["unlimited"] is JsonValue u && u.TryGetValue<bool>(out var un) && un ? null : s["qty"]?.DeepClone(),
                    ["source"] = s["source"]?.DeepClone(),
                    ["trims"] = s["trims"]?.DeepClone() ?? machine.Trims.Json(), ["partGapMm"] = s["partGapMm"]?.DeepClone() ?? DefaultGapMm,
                };
                if (s["priority"] is { } pr) o["priority"] = pr.DeepClone();
                if (s["kerfMm"] is { } k) o["kerfMm"] = k.DeepClone();
                if (s["outline"] is { } ol) o["outline"] = ol.DeepClone();
                return (JsonNode)o;
            }).ToArray()),
        };
        if (Text(rules["cleanupSideBySide"], "auto") == "off" || rules["cleanupSideBySide"] is JsonValue cv && cv.TryGetValue<bool>(out var cb) && !cb)
            req["cleanupSideBySide"] = false;
        return (req, stock, added, null);
    }
}
