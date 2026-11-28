using System.Net.Http.Json;

namespace Gnezdo.Api.Tests;

internal static class SettingSave
{
    /// <summary>Saves a shared setting from the version there now (a save says the version it was made on).</summary>
    public static async Task<HttpResponseMessage> PutSettingAsync(this HttpClient c, string key, object value, string? modifiedBy = null)
    {
        var got = await c.GetAsync($"/api/settings/{key}");
        var v = got.Headers.ETag?.Tag ?? "\"none\"";
        return await c.PutAsJsonAsync($"/api/settings/{key}", new { value, modifiedBy, @base = v });
    }
}
