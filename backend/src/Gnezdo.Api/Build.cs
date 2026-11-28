using System.Reflection;

namespace Gnezdo.Api;

/// <summary>
/// The build this server is: the commit it was made from (the Windows and Linux builds give it as
/// SourceRevisionId; built by hand: none). Its web pages are of the same commit, so a page that has another
/// one was opened before the server was updated: it is told to reload before Auto cut and Post process, or
/// it makes cut paths and programs with the old code (QA R3-05). In /api/health and the X-Gnezdo-Build header.
/// </summary>
public static class Build
{
    public static readonly string Commit = Of(typeof(Build).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion);

    /// <summary>The commit part of an informational version ("1.0.0+abc1234…": "abc1234"; none: "").</summary>
    public static string Of(string? informational)
    {
        var plus = informational?.IndexOf('+') ?? -1;
        if (plus < 0) return "";
        var sha = informational![(plus + 1)..].Trim();
        return sha.Length > 7 ? sha[..7] : sha;
    }
}
