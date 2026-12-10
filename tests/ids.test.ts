import { describe, expect, it } from "vitest";
import { checkIds } from "../src/load/ids";

const account = { name: "Account", keyPrefix: "001" };
const check = (csv: string, column = 0, object: Parameters<typeof checkIds>[3] = account) =>
  checkIds(new Blob([csv]), ",", column, object);

describe("checkIds", () => {
  it("accepts 15 and 18 character IDs of the object", async () => {
    expect(await check("Id\n001000000000001\n001000000000002AAA\n")).toBe("");
    expect(await check("Name,Id\nx,001000000000001\n", 1)).toBe("");
  });

  it("refuses an ID of another object", async () => {
    expect(await check("Id\n001000000000001\n003000000000001\n")).toBe(
      '1 row has no Account ID (row 2 has "003000000000001"). ' +
        "Nothing is sent until every row has one.",
    );
  });

  it("refuses empty and malformed values and counts them", async () => {
    expect(await check("Id,Name\n,a\nAcme,b\n 001000000000001,c\n")).toBe(
      "3 rows have no Account ID (row 1 has no value). Nothing is sent until every row has one.",
    );
  });

  it("checks only the shape when the object has no key prefix", async () => {
    const object = { name: "Odd__c", keyPrefix: null };
    expect(await check("Id\n003000000000001\n", 0, object)).toBe("");
    expect(await check("Id\nnope\n", 0, object)).not.toBe("");
  });
});
