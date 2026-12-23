using System.Text.Json;
using System.Text.Json.Nodes;
using Gnezdo.Api.Auth;
using Gnezdo.Api.Data;

namespace Gnezdo.Api.Mcp;

/// <summary>
/// The AI connector: a Model Context Protocol server (Streamable HTTP, JSON answers, no event stream) at
/// <see cref="Path"/>, for AI assistants and local models. Every call brings an AI key (<see cref="AiKeys"/>);
/// the tools are in <see cref="McpTools"/>: looking at parts, projects, jobs, nests, stock and remnants, and
/// (with the right) preparing jobs: making them, adding parts and stock, starting a nest. Processing, post
/// processing and NC programs stay with people. Server build only. See docs/AI-CONNECTOR.md.
/// </summary>
public static class McpEndpoint
{
    public const string Path = "/api/mcp";
    private static readonly string[] Versions = ["2025-06-18", "2025-03-26", "2024-11-05"];

    public static void MapMcp(this WebApplication app)
    {
        app.MapPost(Path, HandleAsync);
        // no event stream from the server (everything is answered in the reply)
        app.MapGet(Path, () => Results.StatusCode(StatusCodes.Status405MethodNotAllowed));
        app.MapDelete(Path, () => Results.Ok());
    }

    private static JsonObject Error(JsonNode? id, int code, string message) =>
        new() { ["jsonrpc"] = "2.0", ["id"] = id?.DeepClone(), ["error"] = new JsonObject { ["code"] = code, ["message"] = message } };

    private static JsonObject Result(JsonNode? id, JsonNode result) =>
        new() { ["jsonrpc"] = "2.0", ["id"] = id?.DeepClone(), ["result"] = result };

    private static async Task<IResult> HandleAsync(HttpContext http, GnezdoDb db, TimeProvider clock, AuthEndpoints.SignInState signIn, CancellationToken ct)
    {
        var (who, why) = await AiKeys.CheckAsync(http, db, clock, signIn.Required, ct);
        if (who is null)
        {
            http.Response.Headers.WWWAuthenticate = "Bearer realm=\"GNEZDO\"";
            return Results.Json(new { message = why }, statusCode: StatusCodes.Status401Unauthorized);
        }
        JsonNode? body;
        try { body = await JsonNode.ParseAsync(http.Request.Body, cancellationToken: ct); }
        catch (JsonException) { return Results.Json(Error(null, -32700, "Parse error"), statusCode: StatusCodes.Status400BadRequest); }

        // one message, or (older clients) a batch
        var messages = body switch { JsonArray a => a.OfType<JsonObject>().ToList(), JsonObject o => [o], _ => [] };
        if (messages.Count == 0) return Results.Json(Error(null, -32600, "Invalid request"), statusCode: StatusCodes.Status400BadRequest);
        var answers = new List<JsonObject>();
        foreach (var m in messages)
            if (await DispatchAsync(m, who, http.RequestServices, ct) is { } a) answers.Add(a);
        // notifications and responses only: accepted, nothing to answer
        if (answers.Count == 0) return Results.StatusCode(StatusCodes.Status202Accepted);
        return Results.Content(body is JsonArray ? new JsonArray(answers.Select(a => (JsonNode)a).ToArray()).ToJsonString() : answers[0].ToJsonString(), "application/json");
    }

    private static async Task<JsonObject?> DispatchAsync(JsonObject msg, AiKeys.Caller who, IServiceProvider services, CancellationToken ct)
    {
        var id = msg["id"];
        var method = msg["method"] is JsonValue mv && mv.TryGetValue<string>(out var s) ? s : null;
        if (method is null || id is null) return null;   // a response, or a notification (initialized, cancelled ...)
        var p = msg["params"] as JsonObject ?? new JsonObject();
        switch (method)
        {
            case "initialize":
            {
                var asked = p["protocolVersion"] is JsonValue pv && pv.TryGetValue<string>(out var v) ? v : "";
                return Result(id, new JsonObject
                {
                    ["protocolVersion"] = Versions.Contains(asked) ? asked : Versions[0],
                    ["capabilities"] = new JsonObject { ["tools"] = new JsonObject { ["listChanged"] = false } },
                    ["serverInfo"] = new JsonObject { ["name"] = "gnezdo", ["title"] = "GNEZDO nesting", ["version"] = Version() },
                    ["instructions"] = McpTools.Instructions(who),
                });
            }
            case "ping":
                return Result(id, new JsonObject());
            case "tools/list":
                return Result(id, new JsonObject { ["tools"] = McpTools.List(who) });
            case "tools/call":
            {
                var name = p["name"] is JsonValue nv && nv.TryGetValue<string>(out var n) ? n : "";
                var args = p["arguments"] as JsonObject ?? new JsonObject();
                JsonNode? output;
                var failed = false;
                try { output = await McpTools.CallAsync(name, args, who, services, ct); }
                catch (McpTools.ToolError e) { output = new JsonObject { ["error"] = e.Message }; failed = true; }
                if (output is null) return Error(id, -32602, $"Unknown tool: {name}");
                return Result(id, new JsonObject
                {
                    ["content"] = new JsonArray(new JsonObject { ["type"] = "text", ["text"] = output.ToJsonString() }),
                    ["isError"] = failed,
                });
            }
            default:
                return Error(id, -32601, $"Method not found: {method}");
        }
    }

    private static string Version() =>
        typeof(McpEndpoint).Assembly.GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "1";
}
