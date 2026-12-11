import { describe, expect, it } from "vitest";
import { describeError, groupFailures } from "../src/load/failures";

describe("describeError", () => {
  it("separates the code from the message", () => {
    expect(
      describeError("REQUIRED_FIELD_MISSING:Required fields are missing: [Name]:Name --"),
    ).toEqual({
      code: "REQUIRED_FIELD_MISSING",
      message: "Required fields are missing: [Name]",
    });
  });

  it("leaves record IDs out, and long words alone", () => {
    expect(
      describeError("DUPLICATE_VALUE:duplicate value on record with id: 001Qy00000AbCdEFGH:--"),
    ).toEqual({ code: "DUPLICATE_VALUE", message: "duplicate value on record with id: …" });
    expect(describeError("Inconsistencies found").message).toBe("Inconsistencies found");
  });

  it("keeps an error of another shape as it is", () => {
    expect(describeError("InvalidBatch : Field name not found")).toEqual({
      code: "",
      message: "InvalidBatch : Field name not found",
    });
  });
});

describe("groupFailures", () => {
  const file = (...rows: string[]) =>
    new Response(['"sf__Id","sf__Error","Name","Phone"', ...rows, ""].join("\n"));

  async function* parts(...files: Response[]) {
    yield* files;
  }

  it("counts reasons across files, most frequent first", async () => {
    const failures = await groupFailures(
      parts(
        file('"","STRING_TOO_LONG:Phone: data value too large:Phone --","Globex","1"'),
        file(
          '"","REQUIRED_FIELD_MISSING:Required fields are missing: [Name]:Name --","","555"',
          '"","REQUIRED_FIELD_MISSING:Required fields are missing: [Name]:Name --","","556"',
        ),
      ),
    );

    expect(failures.other).toBe(0);
    expect(failures.groups.map((g) => [g.code, g.count, g.example])).toEqual([
      ["REQUIRED_FIELD_MISSING", 2, "Phone: 555"],
      ["STRING_TOO_LONG", 1, "Name: Globex, Phone: 1"],
    ]);
  });

  it("stops listing reasons at fifty and counts the rest", async () => {
    const rows = Array.from({ length: 53 }, (_, i) => `"","Reason ${i}x","a","b"`);
    const failures = await groupFailures(parts(file(...rows)));
    expect(failures.groups).toHaveLength(50);
    expect(failures.other).toBe(3);
  });
});
