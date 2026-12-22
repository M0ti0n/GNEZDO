using System.Text.Json.Nodes;
using Gnezdo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Gnezdo.Api.Endpoints;

/// <summary>
/// Settings of one user (their keyboard shortcuts and pie menus), kept on the server so they follow the
/// person to any PC. Each user reads and changes only their own; no admin needed. Without sign-in (the
/// desktop build) there is one user. The app owns the value's shape; the server keeps it as it comes.
/// </summary>
public static class MySettingsEndpoints
{
    /// <summary>Keys a user may store for themselves.</summary>
    public static readonly string[] Keys = ["shortcuts"];

    /// <summary>The value's limit: a shortcut set is a few kilobytes.</summary>
    private const int MaxChars = 200_000;

    public record MySettingSave(JsonNode? Value);

    /// <summary>The settings table's key for a user's own setting (the table's key holds 100 characters).</summary>
    public static string RowKey(string? user, string key)
    {
        var who = (user ?? "").Trim().ToLowerInvariant();
        var row = $"user:{who}:{key}";
        return row.Length <= 100 ? row : row[..100];
    }

    public static void MapMySettingsEndpoints(this WebApplication app)
    {
        // never saved: null, so the app uses its defaults
        app.MapGet("/api/me/settings/{key}", async (string key, GnezdoDb db, HttpContext ctx, CancellationToken ct) =>
        {
            if (!Keys.Contains(key)) return Results.NotFound();
            var row = RowKey(ctx.User.Identity?.Name, key);
            var s = await db.Settings.AsNoTracking().FirstOrDefaultAsync(x => x.Key == row, ct);
            return Results.Content(string.IsNullOrWhiteSpace(s?.Value) ? "null" : s.Value, "application/json");
        });
        // the user's own: the last save wins (one person, their own keys)
        app.MapPut("/api/me/settings/{key}", async (string key, MySettingSave r, GnezdoDb db, TimeProvider clock, HttpContext ctx, CancellationToken ct) =>
        {
            if (!Keys.Contains(key)) return Results.NotFound();
            if (r.Value is null) return Results.ValidationProblem(new Dictionary<string, string[]> { ["value"] = ["A value is required."] });
            var json = r.Value.ToJsonString();
            if (json.Length > MaxChars) return Results.ValidationProblem(new Dictionary<string, string[]> { ["value"] = ["Too big to keep."] });
            var row = RowKey(ctx.User.Identity?.Name, key);
            var s = await db.Settings.FirstOrDefaultAsync(x => x.Key == row, ct);
            if (s is null) { s = new AppSetting { Key = row }; db.Settings.Add(s); }
            s.Value = json;
            s.ModifiedAt = clock.GetUtcNow();
            s.ModifiedBy = ctx.User.Identity?.Name ?? "";
            await db.SaveChangesAsync(ct);
            return Results.Ok(r.Value);
        });
    }
}
