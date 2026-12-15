using System.Text.Json;
using System.Text.Json.Nodes;
using Gnezdo.Api.Auth;
using Gnezdo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Endpoints;

public record FolderCheckRequest(string? Path);
public record NcWriteRequest(string? Name, string? Content);
public record FolderFile(string Name, DateTime At);

/// <summary>
/// A machine's folders (Settings -> Machines -> Machine -> Folders), written by this server: its NC
/// programs, and when "Also write a job file" is ticked a file of every job saved for it. The paths are
/// on the server's PC (or a network share it reaches); they come from the machine in the "machines"
/// setting, never from the request, so only an admin decides where GNEZDO writes.
/// </summary>
public static class MachineFolders
{
    /// <param name="Ext">The machine's NC extension (its postprocessor's, ".CNC"; none: ".nc"): a name with
    /// nothing left to it ("..." gave program.nc, not the machine's .CNC: QA R3-12) is "program" with it.</param>
    public sealed record Folders(string Jobs, string Nc, bool JobFile, bool NcDownload, string Ext = ".nc", string Name = "")
    {
        /// <summary>The name a program gets when its own has nothing left to it.</summary>
        public string Fallback => "program" + Ext;
    }

    private static readonly Folders None = new("", "", false, false);
    private static readonly JsonSerializerOptions Indented = new() { WriteIndented = true };

    private static string Str(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";
    private static bool Bool(JsonNode? n) => n is JsonValue v && v.TryGetValue<bool>(out var b) && b;

    /// <summary>The machine's folders; empty id = the default machine; unknown machine = null.</summary>
    public static async Task<Folders?> FindAsync(GnezdoDb db, string? machineId, CancellationToken ct)
    {
        var s = await db.Settings.AsNoTracking().FirstOrDefaultAsync(x => x.Key == "machines", ct);
        if (string.IsNullOrWhiteSpace(s?.Value)) return null;
        JsonNode? root;
        try { root = JsonNode.Parse(s.Value); } catch (JsonException) { return null; }
        if (root?["list"] is not JsonArray list) return null;
        var id = string.IsNullOrWhiteSpace(machineId) ? Str(root["defaultId"]) : machineId.Trim();
        var m = list.OfType<JsonObject>().FirstOrDefault(x => Str(x["id"]) == id);
        if (m is null) return null;
        var ext = ExtOf(m["postprocessor"] is JsonObject pp ? Str(pp["extension"]) : "");
        var name = Str(m["name"]).Trim();
        if (m["folders"] is not JsonObject f) return None with { Ext = ext, Name = name };
        return new Folders(Str(f["jobs"]).Trim(), Str(f["nc"]).Trim(), Bool(f["jobFile"]), Bool(f["ncDownload"]), ext, name);
    }

    /// <summary>Every machine's id (the "machines" setting).</summary>
    public static async Task<List<string>> MachineIdsAsync(GnezdoDb db, CancellationToken ct)
    {
        var s = await db.Settings.AsNoTracking().FirstOrDefaultAsync(x => x.Key == "machines", ct);
        if (string.IsNullOrWhiteSpace(s?.Value)) return [];
        try { return JsonNode.Parse(s.Value)?["list"] is JsonArray list ? list.OfType<JsonObject>().Select(x => Str(x["id"])).Where(x => x.Length > 0).ToList() : []; }
        catch (JsonException) { return []; }
    }

    /// <summary>A postprocessor's extension as a file's (".CNC" from "CNC" or ".CNC"); none, or not a safe one: ".nc".</summary>
    public static string ExtOf(string? ext)
    {
        var e = (ext ?? "").Trim().TrimStart('.');
        return e.Length is > 0 and <= 12 && e.All(char.IsLetterOrDigit) ? "." + e : ".nc";
    }

    /// <summary>Names Windows keeps for devices (with any extension): "NUL.CNC" is written nowhere.</summary>
    private static readonly HashSet<string> Devices = new(StringComparer.OrdinalIgnoreCase)
    {
        "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$",
        "COM0", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT0", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    };

    /// <summary>
    /// A file name safe on Windows and Linux (no folders in it). Shortened to 150 characters with its
    /// extension kept (a 300-character name lost its .CNC); a device name gets a "_" in front (NUL was
    /// "written" to the null device); nothing left but an extension: the fallback's name with it.
    /// </summary>
    public static string SafeName(string? name, string fallback)
    {
        var bad = "<>:\"/\\|?*".ToHashSet();
        var s = new string((name ?? "").Select(c => c < 32 || bad.Contains(c) ? '_' : c).ToArray()).Trim().TrimEnd('.', ' ');
        if (s.Length == 0 || s.All(c => c == '.')) return fallback;
        var ext = Path.GetExtension(s);
        if (ext.Length > 12) ext = "";
        var stem = s[..^ext.Length].TrimEnd('.', ' ');
        if (stem.Length == 0) stem = Path.GetFileNameWithoutExtension(fallback);
        if (stem.Length + ext.Length > 150) stem = stem[..(150 - ext.Length)].TrimEnd('.', ' ');
        var first = stem.Split('.')[0].TrimEnd(' ');
        if (Devices.Contains(first)) stem = "_" + stem;
        return stem + ext;
    }

    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, SemaphoreSlim> Writing = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// Writes the file whole or not at all: into a temporary file in the same folder, then moved over the
    /// name. The machine reading the folder never sees a half-written program (it did, in 22 of 50 reads,
    /// while two users posted the same name). Writes of one name wait for each other; a name the machine
    /// holds open is tried again for a few seconds.
    /// </summary>
    public static async Task WriteWholeAsync(string path, string content, CancellationToken ct)
    {
        var gate = Writing.GetOrAdd(Path.GetFullPath(path), _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(ct);
        var tmp = Path.Combine(Path.GetDirectoryName(path) ?? ".", $".{Path.GetFileName(path)}.{Guid.NewGuid():N}.tmp");
        try
        {
            await File.WriteAllTextAsync(tmp, content, ct);
            for (var attempt = 1; ; attempt++)
            {
                try { File.Move(tmp, path, overwrite: true); return; }
                catch (Exception e) when ((e is IOException or UnauthorizedAccessException) && attempt < 15)
                {
                    await Task.Delay(200, ct);
                }
            }
        }
        finally
        {
            try { if (File.Exists(tmp)) File.Delete(tmp); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* left behind: harmless */ }
            gate.Release();
        }
    }

    /// <summary>Why the server cannot write there, or null when it can.</summary>
    public static string? Problem(string folder)
    {
        if (folder.Length == 0) return "No folder set.";
        if (!Path.IsPathFullyQualified(folder)) return @"Give the full path, e.g. D:\NC\Plasma or \\server\share\NC.";
        if (!Directory.Exists(folder)) return $"The server cannot find {folder}.";
        return null;
    }

    public static void MapMachineFolderEndpoints(this WebApplication app)
    {
        // Settings: can the server write to this folder? (admin: it tells about the server's disks)
        app.MapPost("/api/folders/check", (FolderCheckRequest r, HttpContext ctx) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Results.Json(new { message = "Only an admin can check folders." }, statusCode: StatusCodes.Status403Forbidden);
            var p = (r.Path ?? "").Trim();
            if (Problem(p) is { } why) return Results.Ok(new { ok = false, message = why });
            try
            {
                var t = Path.Combine(p, $".gnezdo-check-{Guid.NewGuid():N}.tmp");
                File.WriteAllText(t, "");
                File.Delete(t);
                return Results.Ok(new { ok = true, message = $"GNEZDO can write to {p}." });
            }
            catch (Exception e) when (e is UnauthorizedAccessException or IOException)
            {
                return Results.Ok(new { ok = false, message = $"The server cannot write to {p}: {e.Message}" });
            }
        });

        // is there an NC program of this name in the machine's NC folder already? (POST PROCESS asks before replacing it)
        app.MapGet("/api/machines/{id}/nc/exists", async (string id, string? name, GnezdoDb db, CancellationToken ct) =>
        {
            var f = await FindAsync(db, id, ct);
            if (f is null || f.Nc.Length == 0 || Problem(f.Nc) is not null) return Results.Ok(new { exists = false });
            return Results.Ok(new { exists = File.Exists(Path.Combine(f.Nc, SafeName(name, f.Fallback))) });
        });

        // file names starting with a job name in the machine's NC and job folders (New job suggests the next
        // number from them too: programs written before GNEZDO, or by another program, count): names without
        // their extension, newest first, at most 2000. numbers=true: the names starting with a digit (jobs
        // named with a number only: 0004P1, 0004_1)
        app.MapGet("/api/machines/{id}/files", async (string id, string? prefix, bool? numbers, GnezdoDb db, CancellationToken ct) =>
        {
            var f = await FindAsync(db, id, ct);
            var num = numbers == true;
            var p = num ? "" : SafeName(prefix, "");
            if (f is null || (p.Length == 0 && !num)) return Results.Ok(Array.Empty<FolderFile>());
            var found = new List<FolderFile>();
            foreach (var dir in new[] { f.Nc, f.Jobs }.Where(d => d.Length > 0 && Problem(d) is null).Distinct(StringComparer.OrdinalIgnoreCase))
            {
                try
                {
                    found.AddRange(new DirectoryInfo(dir).EnumerateFiles(p + "*", new EnumerationOptions { MatchCasing = MatchCasing.CaseInsensitive, IgnoreInaccessible = true })
                        .Where(x => !num || char.IsAsciiDigit(x.Name[0])).Take(5000)
                        .Select(x => new FolderFile(Path.GetFileNameWithoutExtension(x.Name), x.LastWriteTimeUtc)));
                }
                catch (Exception e) when (e is UnauthorizedAccessException or IOException) { /* a folder it cannot read: none from it */ }
            }
            return Results.Ok(found.OrderByDescending(x => x.At).Take(2000).ToList());
        });

        // an NC program into the machine's NC folder (409: no folder set, the app may download it instead)
        app.MapPost("/api/machines/{id}/nc", async (string id, NcWriteRequest r, GnezdoDb db, CancellationToken ct) =>
        {
            var f = await FindAsync(db, id, ct);
            if (f is null) return Results.Json(new { message = "There is no such machine." }, statusCode: StatusCodes.Status404NotFound);
            if (f.Nc.Length == 0) return Results.Json(new { message = "This machine has no NC folder (Settings → Machines → Machine → Folders)." }, statusCode: StatusCodes.Status409Conflict);
            if (Problem(f.Nc) is { } why) return Results.Json(new { message = $"NC folder: {why}" }, statusCode: StatusCodes.Status409Conflict);
            var path = Path.Combine(f.Nc, SafeName(r.Name, f.Fallback));
            try
            {
                await WriteWholeAsync(path, r.Content ?? "", ct);
                return Results.Ok(new { path });
            }
            catch (Exception e) when (e is UnauthorizedAccessException or IOException)
            {
                return Results.Json(new { message = $"Could not write {path}: {e.Message}" }, statusCode: StatusCodes.Status500InternalServerError);
            }
        });
    }

    /// <summary>
    /// After a job is saved: its file in the machine's job folder when the machine asks for one, with the
    /// parts' drawings (a whole copy of the job). (file written, problem); both null = no file wanted.
    /// </summary>
    public static async Task<(string? File, string? Error)> WriteJobFileAsync(GnezdoDb db, Job job, CancellationToken ct)
    {
        var f = await FindAsync(db, job.Machine, ct);
        if (f is null || !f.JobFile) return (null, null);
        if (Problem(f.Jobs) is { } why) return (null, $"Job folder: {why}");
        var parts = await db.JobParts.AsNoTracking().Where(jp => jp.JobId == job.Id)
            .Include(jp => jp.Part).ThenInclude(p => p.Material).Include(jp => jp.Part).ThenInclude(p => p.Project)
            .OrderBy(jp => jp.No).ToListAsync(ct);
        JsonNode? Parse(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return null;
            try { return JsonNode.Parse(json); } catch (JsonException) { return null; }
        }
        var doc = new JsonObject
        {
            ["format"] = "gnezdo-job", ["version"] = 1,
            ["id"] = job.Id.ToString(), ["name"] = job.Name, ["machine"] = job.Machine, ["status"] = job.Status.ToString().ToLowerInvariant(),
            ["createdAt"] = job.CreatedAt, ["modifiedAt"] = job.ModifiedAt, ["modifiedBy"] = job.ModifiedBy,
            ["parts"] = new JsonArray(parts.Select(jp => (JsonNode)new JsonObject
            {
                ["no"] = jp.No, ["qty"] = jp.Qty, ["qtyMax"] = jp.QtyMax,
                ["material"] = jp.Material ?? jp.Part.Material.Name, ["thicknessMm"] = jp.ThicknessMm ?? jp.Part.ThicknessMm,
                ["part"] = new JsonObject
                {
                    ["id"] = jp.PartId.ToString(), ["name"] = jp.Part.Name, ["description"] = jp.Part.Description,
                    ["project"] = jp.Part.Project?.Code, ["material"] = jp.Part.Material.Name, ["thicknessMm"] = jp.Part.ThicknessMm,
                    ["widthMm"] = jp.Part.WidthMm, ["heightMm"] = jp.Part.HeightMm, ["areaMm2"] = jp.Part.AreaMm2,
                    ["outlinePath"] = jp.Part.OutlinePath, ["geometry"] = Parse(jp.Part.Geometry),
                    ["rotations"] = jp.Part.Rotations, ["mirror"] = jp.Part.Mirror, ["filler"] = jp.Part.Filler,
                    ["commonCut"] = jp.Part.CommonCut, ["sourceFile"] = jp.Part.SourceFile, ["revision"] = jp.Part.Revision,
                },
            }).ToArray()),
            ["stock"] = Parse(job.Stock), ["nest"] = Parse(job.Nest),
        };
        var path = Path.Combine(f.Jobs, $"{SafeName(job.Name, "job")} ({job.Id}).gnezdo-job.json");
        try
        {
            await WriteWholeAsync(path, doc.ToJsonString(Indented), ct);
            return (path, null);
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException)
        {
            return (null, $"Could not write {path}: {e.Message}");
        }
    }

    /// <summary>Where old files go instead of being deleted: a subfolder the machine and the number suggestion do not look in.</summary>
    public const string Replaced = "replaced";

    /// <summary>
    /// Moves a file of the folder into its "replaced" subfolder (a name already there gets " (2)", " (3)", ...),
    /// so it is out of the machine's way but can still be got back. Throws as File.Move does.
    /// </summary>
    public static string MoveAside(string folder, string path)
    {
        var dir = Directory.CreateDirectory(Path.Combine(folder, Replaced)).FullName;
        var name = Path.GetFileNameWithoutExtension(path);
        var ext = Path.GetExtension(path);
        if (path.EndsWith(".gnezdo-job.json", StringComparison.OrdinalIgnoreCase)) { name = Path.GetFileName(path)[..^".gnezdo-job.json".Length]; ext = ".gnezdo-job.json"; }
        var dest = Path.Combine(dir, name + ext);
        for (var i = 2; File.Exists(dest); i++) dest = Path.Combine(dir, $"{name} ({i}){ext}");
        File.Move(path, dest);
        return dest;
    }

    /// <summary>
    /// After a job is saved: its older job files (another machine before, or another name) moved aside from
    /// the folder they are in, so that folder shows only what is current. The file just written stays.
    /// </summary>
    public static async Task MoveOldJobFilesAsync(GnezdoDb db, Job job, string oldMachine, string? written, CancellationToken ct)
    {
        // the same machine with no job file wanted now: its copies are left as they are
        if (written is null && string.Equals(oldMachine, job.Machine, StringComparison.OrdinalIgnoreCase)) return;
        var folders = new List<string>();
        foreach (var m in new[] { oldMachine, job.Machine }.Distinct(StringComparer.OrdinalIgnoreCase))
            if (await FindAsync(db, m, ct) is { } f && f.Jobs.Length > 0 && Problem(f.Jobs) is null) folders.Add(f.Jobs);
        var keep = written is null ? null : Path.GetFullPath(written);
        foreach (var dir in folders.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            try
            {
                foreach (var file in Directory.EnumerateFiles(dir, $"* ({job.Id}).gnezdo-job.json"))
                {
                    if (keep is not null && string.Equals(Path.GetFullPath(file), keep, StringComparison.OrdinalIgnoreCase)) continue;
                    try { MoveAside(dir, file); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
    }
}
