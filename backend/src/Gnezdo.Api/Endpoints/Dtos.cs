using System.Globalization;

namespace Gnezdo.Api.Endpoints;

// Response shapes. Property names match frontend/src/api/types.ts (JSON is camelCase).

public record PartDto(
    string Id, string Name, string Project, string Material, decimal ThicknessMm, int Qty,
    double W, double H, double AreaMm2, string Path, string Description, bool Engraved,
    string ImportId, DateTimeOffset ImportedAt, DateTimeOffset CreatedAt, DateTimeOffset ModifiedAt,
    int Revision, string Customer);

public record ThicknessFacet(string Material, decimal ThicknessMm);

public record PartFacetsDto(IReadOnlyList<string> Materials, IReadOnlyList<ThicknessFacet> Thicknesses);

public record JobSummaryDto(
    string Id, string Name, string Material, decimal ThicknessMm, int PartCount, int SheetCount,
    string Status, DateTimeOffset CreatedAt, DateTimeOffset ModifiedAt, string ModifiedBy,
    IReadOnlyList<string> Projects,
    /// <summary>All materials in the job, A–Z.</summary>
    IReadOnlyList<string> Materials,
    /// <summary>All thicknesses in the job, thin to thick.</summary>
    IReadOnlyList<decimal> Thicknesses,
    /// <summary>The machine the job is nested for (id in the "machines" setting); empty = the default machine.</summary>
    string Machine = "",
    /// <summary>Done: every part nested (as many as asked for) and every sheet post processed, or the job marked as cut.</summary>
    bool Done = false,
    /// <summary>The materials and thicknesses in the job (its own where set on the work part list), A–Z, thin to thick.</summary>
    IReadOnlyList<MaterialThicknessDto>? Kinds = null,
    /// <summary>Not done: why it is still in progress ("sheets 2, 3 not post processed"), for the home page.</summary>
    string? Why = null);

public record MaterialThicknessDto(string Material, decimal ThicknessMm);

/// <summary>A part of a job: Qty req, Qty max and its ID number in the job's part list.</summary>
/// <summary>A part of a job. Material / ThicknessMm: set in this job only (null = the part's own, in Part).</summary>
public record JobPartDto(PartDto Part, int Qty, int QtyMax = 0, int No = 0, string? Material = null, decimal? ThicknessMm = null);

public record ImportSummaryDto(
    string Id, string Source, string Project, int PartCount, IReadOnlyList<string> Materials,
    DateTimeOffset ImportedAt, string ImportedBy, int Warnings);

/// <summary>A project in a pick list.</summary>
public record ProjectOptionDto(string Code, string Name, string? Customer);

public record ProjectSummaryDto(
    string Id, string Code, string Name, string? Customer, int PartCount, int JobCount,
    int CutPercent, DateTimeOffset LastActivityAt);

public static class Format
{
    /// <summary>"S235 3 mm", "HARDOX 1 mm", "S355 2.5 mm".</summary>
    public static string MaterialKey(string material, decimal thicknessMm) =>
        $"{material} {thicknessMm.ToString("0.##", CultureInfo.InvariantCulture)} mm";
}
