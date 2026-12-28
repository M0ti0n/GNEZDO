using System.Globalization;
using Microsoft.Extensions.Options;

namespace Gnezdo.Api;

/// <summary>Converts calendar days in the shop's time zone to UTC instants for date filters.</summary>
public sealed class ShopTime(IOptions<GnezdoOptions> options)
{
    private readonly TimeZoneInfo _zone = TimeZoneInfo.FindSystemTimeZoneById(options.Value.TimeZone);

    public TimeZoneInfo Zone => _zone;

    /// <summary>00:00 local time on <paramref name="day"/>, as a UTC instant.</summary>
    public DateTimeOffset StartOfDay(DateOnly day)
    {
        var local = day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        return new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(local, _zone), TimeSpan.Zero);
    }

    /// <summary>The shop's zone for messages (set from the options at start; UTC until then).</summary>
    private static TimeZoneInfo _messages = TimeZoneInfo.Utc;

    public static void UseForMessages(TimeZoneInfo zone) => _messages = zone;

    /// <summary>A time of day for a message a person reads, in the shop's time ("09:12"); "09:12 UTC" only where the
    /// shop's zone is UTC itself, so the reader knows what it is.</summary>
    public static string Clock(DateTimeOffset? instant)
    {
        if (instant is not { } t) return "";
        var s = TimeZoneInfo.ConvertTime(t, _messages).ToString("HH:mm", CultureInfo.InvariantCulture);
        return _messages.BaseUtcOffset == TimeSpan.Zero && !_messages.SupportsDaylightSavingTime ? $"{s} UTC" : s;
    }

    /// <summary>The local calendar day an instant falls on.</summary>
    public DateOnly LocalDay(DateTimeOffset instant) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(instant, _zone).DateTime);
}
