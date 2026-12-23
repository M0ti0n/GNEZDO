using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Gnezdo.Api.Auth;
using Gnezdo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Mcp;

public record AiSettingsSave(bool UserKeys, bool AppKeys);
public record AiKeyCreate(string? Name, bool App = false, bool Prepare = true);

/// <summary>
/// Keys for the AI connector (MCP, <see cref="McpEndpoint"/>). An admin decides in Settings → Administration
/// whose rights an AI works with: users may make their own key (the AI is then that user, and what it changes
/// is saved under their name), and/or an admin makes keys for apps (named, each "look" or "look and
/// prepare"). Both off (the start): no AI can connect. Kept in the settings table (one row per key, only the
/// key's SHA-256: the key itself is shown once).
/// </summary>
public static class AiKeys
{
    public const string SettingKey = "ai";
    public const string RowPrefix = "aikey:";

    public sealed record Settings(bool UserKeys, bool AppKeys);

    /// <summary>A key as kept (never the key itself).</summary>
    public sealed class Info
    {
        public string Name { get; set; } = "";
        public string Hash { get; set; } = "";
        public string Prefix { get; set; } = "";
        /// <summary>The user it acts as ("" for an app key, or without sign-in).</summary>
        public string Owner { get; set; } = "";
        public bool App { get; set; }
        /// <summary>May make jobs, add parts and stock, start nests (an app key: as the admin chose; a user's own: always).</summary>
        public bool Prepare { get; set; } = true;
        public DateTimeOffset CreatedAt { get; set; }
        public string CreatedBy { get; set; } = "";
        public DateTimeOffset? LastUsedAt { get; set; }
    }

    /// <summary>Who an AI call comes from: the name its changes are saved under, and what it may do.</summary>
    public sealed record Caller(string Name, bool Prepare, string KeyName);

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static string HashOf(string key) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(key.Trim())));
    private static string RowOf(string hash) => RowPrefix + hash[..40];

    public static async Task<Settings> SettingsAsync(GnezdoDb db, CancellationToken ct)
    {
        var s = await db.Settings.AsNoTracking().FirstOrDefaultAsync(x => x.Key == SettingKey, ct);
        if (string.IsNullOrWhiteSpace(s?.Value)) return new Settings(false, false);
        try { return JsonSerializer.Deserialize<Settings>(s.Value, Json) ?? new Settings(false, false); }
        catch (JsonException) { return new Settings(false, false); }
    }

    private static async Task<List<(AppSetting Row, Info Key)>> AllAsync(GnezdoDb db, CancellationToken ct)
    {
        var rows = await db.Settings.Where(x => x.Key.StartsWith(RowPrefix)).ToListAsync(ct);
        var list = new List<(AppSetting, Info)>();
        foreach (var r in rows)
        {
            try { if (JsonSerializer.Deserialize<Info>(r.Value, Json) is { } k) list.Add((r, k)); }
            catch (JsonException) { }
        }
        return list;
    }

    private static object View(Info k) => new
    {
        id = k.Hash[..40], name = k.Name, prefix = k.Prefix, owner = k.Owner, app = k.App, prepare = k.Prepare,
        createdAt = k.CreatedAt, createdBy = k.CreatedBy, lastUsedAt = k.LastUsedAt,
    };

    private static IResult Invalid(string field, string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { [field] = [message] });

    /// <summary>
    /// The key a call brings (Authorization: Bearer, X-Api-Key, or ?key= for apps that can set only an
    /// address), checked: its owner still a user, the kind of key still allowed. Null: no valid key, with why.
    /// </summary>
    public static async Task<(Caller? Who, string? Why)> CheckAsync(HttpContext http, GnezdoDb db, TimeProvider clock, bool signIn, CancellationToken ct)
    {
        string? given = null;
        if (http.Request.Headers.Authorization.FirstOrDefault() is { } auth && auth.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) given = auth[7..];
        if (string.IsNullOrWhiteSpace(given)) given = http.Request.Headers["X-Api-Key"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(given)) given = http.Request.Query["key"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(given)) return (null, "An AI key is needed (Authorization: Bearer gzai_…). Make one in GNEZDO: Settings → Personal → AI connector, or ask an admin.");
        var hash = HashOf(given);
        var row = await db.Settings.FirstOrDefaultAsync(x => x.Key == RowOf(hash), ct);
        Info? key = null;
        try { if (row is not null) key = JsonSerializer.Deserialize<Info>(row.Value, Json); } catch (JsonException) { }
        if (row is null || key is null || key.Hash != hash) return (null, "This AI key is not valid (removed, or mistyped).");
        var st = await SettingsAsync(db, ct);
        if (key.App ? !st.AppKeys : !st.UserKeys)
            return (null, $"The AI connector is switched off for {(key.App ? "app keys" : "users' own keys")} (Settings → Administration → AI connector).");
        if (!key.App && signIn && !await db.Users.AsNoTracking().AnyAsync(u => u.Name == key.Owner, ct))
            return (null, $"This AI key belonged to {key.Owner}, who is no longer a user.");
        var now = clock.GetUtcNow();
        if (key.LastUsedAt is null || now - key.LastUsedAt.Value > TimeSpan.FromMinutes(1))
        {
            key.LastUsedAt = now;
            row.Value = JsonSerializer.Serialize(key, Json);
            await db.SaveChangesAsync(ct);
        }
        var name = key.App ? $"AI: {key.Name}" : key.Owner is { Length: > 0 } o ? o : $"AI: {key.Name}";
        return (new Caller(name, key.App ? key.Prepare : true, key.Name), null);
    }

    public static void MapAiKeys(this WebApplication app)
    {
        // what is allowed: anyone signed in may read it (to know whether they may make a key)
        app.MapGet("/api/ai/settings", async (GnezdoDb db, CancellationToken ct) =>
        {
            var s = await SettingsAsync(db, ct);
            return Results.Ok(new { userKeys = s.UserKeys, appKeys = s.AppKeys, path = McpEndpoint.Path });
        });
        app.MapPut("/api/ai/settings", async (AiSettingsSave r, HttpContext ctx, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            if (!AuthEndpoints.Admin(ctx)) return Results.Json(new { message = "Only an admin may change this." }, statusCode: StatusCodes.Status403Forbidden);
            var row = await db.Settings.FirstOrDefaultAsync(x => x.Key == SettingKey, ct);
            if (row is null) { row = new AppSetting { Key = SettingKey }; db.Settings.Add(row); }
            row.Value = JsonSerializer.Serialize(new Settings(r.UserKeys, r.AppKeys), Json);
            row.ModifiedAt = clock.GetUtcNow();
            row.ModifiedBy = ctx.User.Identity?.Name ?? "";
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { userKeys = r.UserKeys, appKeys = r.AppKeys, path = McpEndpoint.Path });
        });

        // an admin sees every key; a user their own
        app.MapGet("/api/ai/keys", async (HttpContext ctx, GnezdoDb db, CancellationToken ct) =>
        {
            var me = ctx.User.Identity?.Name ?? "";
            var admin = AuthEndpoints.Admin(ctx);
            var keys = (await AllAsync(db, ct)).Select(x => x.Key).Where(k => admin || (!k.App && k.Owner == me))
                .OrderBy(k => k.App).ThenBy(k => k.Owner).ThenBy(k => k.Name);
            return Results.Ok(keys.Select(View));
        });
        app.MapPost("/api/ai/keys", async (AiKeyCreate r, HttpContext ctx, GnezdoDb db, TimeProvider clock, CancellationToken ct) =>
        {
            var st = await SettingsAsync(db, ct);
            var me = ctx.User.Identity?.Name ?? "";
            if (r.App)
            {
                if (!AuthEndpoints.Admin(ctx)) return Results.Json(new { message = "Only an admin makes keys for apps." }, statusCode: StatusCodes.Status403Forbidden);
                if (!st.AppKeys) return Invalid("app", "Keys for apps are switched off (Settings → Administration → AI connector).");
            }
            else if (!st.UserKeys) return Invalid("app", "Users' own AI keys are switched off (Settings → Administration → AI connector).");
            var name = r.Name?.Trim() ?? "";
            if (name.Length is 0 or > 100) return Invalid("name", "Give the key a name (the AI app or PC that uses it), up to 100 characters.");
            var key = "gzai_" + Convert.ToBase64String(RandomNumberGenerator.GetBytes(30)).Replace('+', '-').Replace('/', '_').TrimEnd('=');
            var info = new Info
            {
                Name = name, Hash = HashOf(key), Prefix = key[..11], Owner = r.App ? "" : me, App = r.App, Prepare = !r.App || r.Prepare,
                CreatedAt = clock.GetUtcNow(), CreatedBy = me,
            };
            db.Settings.Add(new AppSetting { Key = RowOf(info.Hash), Value = JsonSerializer.Serialize(info, Json), ModifiedAt = info.CreatedAt, ModifiedBy = me });
            await db.SaveChangesAsync(ct);
            // the key itself only now: it is not kept
            return Results.Ok(new { key, info = View(info) });
        });
        app.MapDelete("/api/ai/keys/{id}", async (string id, HttpContext ctx, GnezdoDb db, CancellationToken ct) =>
        {
            var me = ctx.User.Identity?.Name ?? "";
            var hit = (await AllAsync(db, ct)).FirstOrDefault(x => x.Key.Hash.StartsWith(id, StringComparison.Ordinal) && id.Length >= 12);
            if (hit.Row is null) return Results.NotFound();
            if (!AuthEndpoints.Admin(ctx) && (hit.Key.App || hit.Key.Owner != me))
                return Results.Json(new { message = "Only your own keys (an admin: any)." }, statusCode: StatusCodes.Status403Forbidden);
            db.Settings.Remove(hit.Row);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }
}
