import { describe, expect, it } from "vitest";
import { buildUploads } from "../src/load/chunks";

const column = (index: number, target: string, blankClears = false) => ({
  index,
  target,
  blankClears,
});

async function uploads(csv: string, columns: ReturnType<typeof column>[], maxBytes?: number) {
  const result = [];
  for await (const u of buildUploads(new Blob([csv]), ",", columns, maxBytes)) {
    result.push({ text: await u.csv.text(), rows: [u.firstRow, u.lastRow], bytes: u.csv.size });
  }
  return result;
}

describe("buildUploads", () => {
  it("renames, reorders and drops columns", async () => {
    const [only] = await uploads("a,b,c\n1,2,3\n", [column(2, "Name"), column(0, "Id")]);
    expect(only!.text).toBe("Name,Id\n3,1\n");
  });

  it("turns blank cells into #N/A only where asked", async () => {
    const [only] = await uploads("a,b\n,\n", [column(0, "Id"), column(1, "Name", true)]);
    expect(only!.text).toBe("Id,Name\n,#N/A\n");
  });

  it("splits by encoded size and loses no row, including an overflowing last one", async () => {
    // Header is 2 bytes; each row is "éé🦩\n" = 9 bytes.
    const csv = "n\n" + "éé🦩\n".repeat(5);
    const result = await uploads(csv, [column(0, "N")], 20);
    expect(result.map((r) => r.rows)).toEqual([[1, 2], [3, 4], [5, 5]]);
    expect(result.map((r) => r.bytes)).toEqual([20, 20, 11]);
    expect(result.map((r) => r.text).join("")).toBe(
      "N\néé🦩\néé🦩\nN\néé🦩\néé🦩\nN\néé🦩\n",
    );
  });

  it("sends a row larger than the limit on its own", async () => {
    const result = await uploads("n\nlonglonglong\nb\n", [column(0, "N")], 5);
    expect(result.map((r) => r.rows)).toEqual([[1, 1], [2, 2]]);
  });

  it("yields nothing for a header-only file", async () => {
    expect(await uploads("n\n", [column(0, "N")])).toEqual([]);
  });

  it("keeps every row across many internal blocks", async () => {
    const rows = Array.from({ length: 30_000 }, (_, i) => `${i},${"x".repeat(100)}\n`).join("");
    const result = await uploads("a,b\n" + rows, [column(0, "A"), column(1, "B")]);
    expect(result).toHaveLength(1);
    expect(result[0]!.text).toBe("A,B\n" + rows);
  });
});
