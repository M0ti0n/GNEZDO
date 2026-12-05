using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text.Json;
using Gnezdo.Api.Diagnostics;

namespace Gnezdo.Api.Desktop;

/// <summary>
/// The desktop build (GNEZDO --desktop): one person on one PC. The data (an SQLite file), the log and
/// the browser profile are in the user's own app-data folder (see PickRoot); the program answers only this PC; the window is Edge (Windows) or Chromium / Chrome
/// (Linux) in app mode. Closing the window stops GNEZDO 30 s later, unless the window comes back
/// (a reload, or GNEZDO started again in the meantime). Started twice, the second start only opens a window.
/// The window is seen by: its event stream (open while it is), any call it makes (it calls every 20 s),
/// and a "closing" beacon when it closes. A dropped stream alone does not stop GNEZDO (Firefox drops it
/// now and then); no sign of the window for 2 minutes does (a crashed browser sends no beacon), but
/// not while the browser GNEZDO opened its window in still runs: left open overnight, the PC asleep or
/// the browser holding back a window not looked at, the window said nothing for hours and GNEZDO stopped
/// under it ("Failed to fetch" in the morning). After the PC wakes it has 2 minutes again.
/// </summary>
public sealed class DesktopHost
{
    public const int DefaultPort = 8095;
    /// <summary>After the last window closes: time to come back before GNEZDO stops.</summary>
    public static readonly TimeSpan Grace = TimeSpan.FromSeconds(30);
    /// <summary>No stream, no call, no "closing": the window is taken as gone after this.</summary>
    public static readonly TimeSpan Silence = TimeSpan.FromMinutes(2);
    /// <summary>No window at all after the start (the browser did not open): GNEZDO stops.</summary>
    public static readonly TimeSpan StartWait = TimeSpan.FromMinutes(3);

    public string Root { get; }
    public string DataDir => Path.Combine(Root, "data");
    public string LogDir => Path.Combine(Root, "logs");
    public int Port { get; private set; }
    public string Url => $"http://127.0.0.1:{Port}/";
    /// <summary>Another GNEZDO desktop already runs on this data: only its window is opened.</summary>
    public bool AlreadyRunning { get; private set; }

    private readonly IConfiguration _config;
    private FileStream? _lock;
    private readonly object _gate = new();
    private int _windows;
    private readonly DateTimeOffset _started = DateTimeOffset.UtcNow;
    private DateTimeOffset _seen = DateTimeOffset.UtcNow;   // the window's last sign of life
    private bool _everSeen;
    private bool _closing;                                   // its "closing" beacon came after that
    private readonly List<Process> _browsers = [];           // the browsers this GNEZDO opened its window in

    private DesktopHost(IConfiguration config, string root)
    {
        _config = config;
        Root = root;
    }

    private string InfoFile => Path.Combine(DataDir, "desktop.json");

    /// <summary>
    /// Before the app is built: where the data goes, whether it already runs, the port. Program then
    /// uses SQLite, no sign-in, this PC only.
    /// </summary>
    public static DesktopHost Prepare(WebApplicationBuilder builder)
    {
        var cfg = builder.Configuration;
        var root = cfg["Gnezdo:DesktopRoot"] is { Length: > 0 } r ? r : PickRoot();
        var host = new DesktopHost(cfg, root);
        Directory.CreateDirectory(host.DataDir);
        try
        {
            host._lock = new FileStream(Path.Combine(host.DataDir, "desktop.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        }
        catch (IOException)
        {
            host.AlreadyRunning = true;
            host.Port = host.ReadInfo() ?? DefaultPort;
            return host;
        }

        host.Port = cfg.GetValue<int?>("Gnezdo:DesktopPort") ?? FreePort(host.ReadInfo() ?? DefaultPort);
        File.WriteAllText(host.InfoFile, JsonSerializer.Serialize(new { port = host.Port, pid = Environment.ProcessId }));
        return host;
    }

    /// <summary>The desktop build's database: always its own SQLite file (no SQL Server).</summary>
    public string Database => new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder { DataSource = Path.Combine(DataDir, "gnezdo.db") }.ToString();

    /// <summary>
    /// The user's own app-data folder, never the program's folder (an update or a deleted GNEZDO
    /// folder must not take the data with it): %LOCALAPPDATA%\GNEZDO on Windows (not Documents:
    /// often synced by OneDrive, which does not go well with a database being written),
    /// ~/.local/share/gnezdo on Linux. "Gnezdo:DesktopRoot" in config.json sets another folder.
    /// </summary>
    private static string PickRoot()
    {
        var own = Environment.GetEnvironmentVariable("XDG_DATA_HOME") is { Length: > 0 } xdg && !OperatingSystem.IsWindows()
            ? Path.Combine(xdg, "gnezdo")
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.Create),
                OperatingSystem.IsWindows() ? "GNEZDO" : "gnezdo");
        Directory.CreateDirectory(own);
        return own;
    }

    private int? ReadInfo()
    {
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(InfoFile));
            return doc.RootElement.GetProperty("port").GetInt32();
        }
        catch (Exception e) when (e is IOException or JsonException or KeyNotFoundException or InvalidOperationException) { return null; }
    }

    /// <summary>The same port as last time when free (the browser keeps its settings per port), else the next free one.</summary>
    private static int FreePort(int wanted)
    {
        for (var p = wanted; p < wanted + 40; p++)
        {
            try
            {
                var l = new TcpListener(IPAddress.Loopback, p);
                l.Start();
                l.Stop();
                return p;
            }
            catch (SocketException) { }
        }
        return 0;   // let the system choose
    }

    // ---- the window ---------------------------------------------------------

    /// <summary>
    /// Edge / Chromium / Chrome / Brave in app mode, with a browser profile of GNEZDO's own (its own
    /// window, settings and size; nothing mixed with the person's own browsing). On Linux also Ungoogled
    /// Chromium, and a snap, flatpak or AppImage (BrowserFinder). None found: the default browser.
    /// "Gnezdo:Browser" in config.json names another one (a program, an AppImage or a flatpak's id).
    /// </summary>
    public void OpenWindow(DiagLog? log = null)
    {
        // every browser found, best first: when one does not start (a broken install), the next one
        foreach (var launch in Browsers())
        {
            try
            {
                var psi = new ProcessStartInfo(launch.File) { UseShellExecute = false };
                foreach (var a in launch.Before) psi.ArgumentList.Add(a);
                Directory.CreateDirectory(launch.ProfileDir);
                psi.ArgumentList.Add($"--app={Url}");
                psi.ArgumentList.Add($"--user-data-dir={launch.ProfileDir}");
                psi.ArgumentList.Add("--no-first-run");
                psi.ArgumentList.Add("--no-default-browser-check");
                // the window opens maximized (the browser's own size for a new profile is about half the screen)
                psi.ArgumentList.Add("--start-maximized");
                // no add-ons in GNEZDO's window: it needs none, and an antivirus's add-on put in this
                // profile can make the antivirus guard the whole folder (it then cannot be deleted)
                psi.ArgumentList.Add("--disable-extensions");
                if (OperatingSystem.IsLinux()) psi.ArgumentList.Add("--class=GNEZDO");
                var started = Process.Start(psi);
                if (started is not null) lock (_gate) _browsers.Add(started);
                log?.Write("desktop", $"Window opened in {Path.GetFileName(launch.File)} ({launch.Kind})", new { browser = launch.File, args = launch.Before, profile = launch.ProfileDir, url = Url });
                return;
            }
            catch (Exception e) when (e is System.ComponentModel.Win32Exception or IOException or InvalidOperationException or UnauthorizedAccessException)
            {
                log?.Write("desktop", $"{launch.File} could not start: {e.Message}; trying the next browser");
            }
        }
        try
        {
            if (OperatingSystem.IsWindows()) Process.Start(new ProcessStartInfo(Url) { UseShellExecute = true });
            else Process.Start(new ProcessStartInfo("xdg-open", Url) { UseShellExecute = false });
            log?.Write("desktop", "No Edge or Chromium found: opened in the default browser", new { url = Url });
        }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or IOException or InvalidOperationException)
        {
            Fail($"GNEZDO runs, but no browser could be opened.\nOpen {Url} in a browser.");
        }
    }

    private IEnumerable<BrowserLaunch> Browsers()
    {
        var profile = Path.Combine(DataDir, "browser");
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var path = Environment.GetEnvironmentVariable("PATH");
        if (_config["Gnezdo:Browser"] is { Length: > 0 } own) return [BrowserFinder.Named(own, home, path, profile)];
        if (OperatingSystem.IsWindows())
        {
            var bases = new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            }.Where(b => b.Length > 0);
            var rel = new[]
            {
                @"Microsoft\Edge\Application\msedge.exe",
                @"Google\Chrome\Application\chrome.exe",
                @"Chromium\Application\chrome.exe",
                @"BraveSoftware\Brave-Browser\Application\brave.exe",
            };
            return rel.SelectMany(r => bases.Select(b => Path.Combine(b, r))).Where(File.Exists)
                .Select(exe => new BrowserLaunch(exe, [], profile, "package")).ToList();
        }
        return BrowserFinder.CandidatesLinux(home, path, profile).ToList();
    }

    private static string? OnPath(string name) =>
        (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
            .Select(d => Path.Combine(d, name)).FirstOrDefault(File.Exists);

    // ---- open windows -------------------------------------------------------

    /// <summary>A window is open (its /api/desktop/session connection).</summary>
    public void WindowOpened()
    {
        lock (_gate) { _windows++; Saw(); }
    }

    public void WindowClosed()
    {
        lock (_gate) { _windows--; _seen = DateTimeOffset.UtcNow; }
    }

    /// <summary>A call from the window (any /api call; it calls every 20 s).</summary>
    public void Seen()
    {
        lock (_gate) Saw();
    }

    private void Saw() { _seen = DateTimeOffset.UtcNow; _everSeen = true; _closing = false; }

    /// <summary>The window says it is closing (page hidden for good: closed, reloaded, left).</summary>
    public void Closing()
    {
        lock (_gate) { _closing = true; _seen = DateTimeOffset.UtcNow; }
    }

    /// <summary>The PC woke up (the watch was held up for a while): the window has its time again to say it is there.</summary>
    public void Woke()
    {
        lock (_gate) _seen = DateTimeOffset.UtcNow;
    }

    /// <summary>
    /// A browser GNEZDO opened its window in still runs (its own profile: the process is that window's
    /// browser; when the window is closed it ends). A browser that handed the window to one already
    /// running ends at once and does not count.
    /// </summary>
    private bool BrowserRuns()
    {
        _browsers.RemoveAll(p =>
        {
            try { return p.HasExited; }
            catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException) { return true; }
        });
        return _browsers.Count > 0;
    }

    /// <summary>Time to stop: the window closed for the grace time, silent for long, or never came.</summary>
    public string? ShouldStop(DateTimeOffset now)
    {
        lock (_gate)
        {
            if (_windows > 0) return null;
            if (!_everSeen) return now - _started >= StartWait ? "no window was opened" : null;
            if (_closing && now - _seen >= Grace) return "the window was closed";
            if (now - _seen >= Silence && !BrowserRuns()) return "no sign of the window for 2 minutes (and its browser is closed)";
            return null;
        }
    }

    public void Release()
    {
        try { File.Delete(InfoFile); } catch (IOException) { }
        _lock?.Dispose();
        _lock = null;
    }

    /// <summary>A message the person sees (no console in the desktop build).</summary>
    public static void Fail(string message)
    {
        Console.Error.WriteLine(message);
        try
        {
            if (OperatingSystem.IsWindows()) _ = MessageBoxW(IntPtr.Zero, message, "GNEZDO", 0x10);
            else if (OnPath("zenity") is { } z) Process.Start(z, ["--error", "--title=GNEZDO", $"--text={message}"])?.WaitForExit(60_000);
            else if (OnPath("notify-send") is { } n) Process.Start(n, ["GNEZDO", message]);
        }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or IOException or InvalidOperationException) { }
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);
}

/// <summary>Stops GNEZDO once its window has been closed for the grace time.</summary>
public sealed class DesktopWatch(DesktopHost host, IHostApplicationLifetime life, DiagLog log, TimeProvider clock) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        try
        {
            var last = clock.GetUtcNow();
            while (!ct.IsCancellationRequested)
            {
                await Task.Delay(TimeSpan.FromSeconds(2), ct);
                // held up far longer than the 2 s: the PC was asleep; the window gets its time to come back
                var now = clock.GetUtcNow();
                if (now - last > TimeSpan.FromSeconds(30))
                {
                    log.Write("desktop", $"The PC was asleep ({(int)(now - last).TotalMinutes} min): waiting for the window again");
                    host.Woke();
                }
                last = now;
                if (host.ShouldStop(now) is { } why)
                {
                    log.Write("desktop", $"GNEZDO stops: {why}");
                    life.StopApplication();
                    return;
                }
            }
        }
        catch (OperationCanceledException) { }
    }
}

public static class DesktopEndpoints
{
    /// <summary>
    /// The window holds this open as long as it is open (an event stream: not slowed down when the
    /// window is minimised, unlike timers). A reload drops it for a moment and opens it again.
    /// </summary>
    public static void MapDesktopEndpoints(this WebApplication app, DesktopHost host)
    {
        // every call from the window is a sign it is there (but its "closing" beacon)
        app.Use(async (ctx, next) =>
        {
            var path = ctx.Request.Path;
            if (path.StartsWithSegments("/api") && !path.StartsWithSegments("/api/desktop/closing")) host.Seen();
            await next(ctx);
        });
        app.MapPost("/api/desktop/alive", () => Results.NoContent());
        app.MapPost("/api/desktop/closing", () => { host.Closing(); return Results.NoContent(); });

        app.MapGet("/api/desktop/session", async (HttpContext ctx) =>
        {
            var ct = ctx.RequestAborted;
            ctx.Response.ContentType = "text/event-stream";
            ctx.Response.Headers.CacheControl = "no-cache";
            host.WindowOpened();
            try
            {
                await ctx.Response.WriteAsync("retry: 1000\n\n", ct);
                await ctx.Response.Body.FlushAsync(ct);
                while (!ct.IsCancellationRequested)
                {
                    await Task.Delay(TimeSpan.FromSeconds(15), ct);
                    await ctx.Response.WriteAsync(": still here\n\n", ct);
                    await ctx.Response.Body.FlushAsync(ct);
                }
            }
            catch (Exception e) when (e is OperationCanceledException or IOException) { }
            finally { host.WindowClosed(); }
        });
    }
}
