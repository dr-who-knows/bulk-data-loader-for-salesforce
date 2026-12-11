import { describe, expect, it } from "vitest";
import { detectDelimiter, inspectCsv, readRows, toLine } from "../src/load/csv";

/** A stream delivering the bytes in pieces of the given size. */
function stream(bytes: Uint8Array, size: number): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(at, (at += size)));
    },
  });
}

async function parse(text: string, delimiter = ",", size = 1_000) {
  const rows = [];
  for await (const row of readRows(stream(new TextEncoder().encode(text), size), delimiter)) {
    rows.push(row);
  }
  return rows;
}

const TRICKY = [
  ["Name", "Note"],
  ["Zoë 🦩 Ünal", 'says "hi", twice'],
  ["line one\nline two", "crlf\r\ninside"],
  ["", " padded "],
  ["trailing empty", ""],
  ["#N/A", "a;b|c\td"],
];

describe("readRows", () => {
  it("gives the same rows however the bytes are split", async () => {
    const text = TRICKY.map(toLine).join("");
    for (const size of [1, 2, 3, 5, 7, 13, 1_000]) {
      expect(await parse(text, ",", size), `pieces of ${size}`).toEqual(TRICKY);
    }
  });

  it("reads CRLF files, a BOM, blank lines and a missing final newline", async () => {
    expect(await parse('﻿a,b\r\n1,"2"\r\n\r\n3,4')).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("keeps a quote in the middle of an unquoted value", async () => {
    expect(await parse('5" pipe,x\n')).toEqual([['5" pipe', "x"]]);
  });

  it.each([
    ['a\n"open', "never closed"],
    ['a\n"x"y\n', "after a closing quote"],
    [`a\n"${"x".repeat(1_000_001)}`, "too long"],
  ])("refuses broken quoting (%#)", async (text, message) => {
    await expect(parse(text, ",", 100_000)).rejects.toThrow(message);
  });

  it.each([
    ["Windows-1252", [0x61, 0x0a, 0xe9, 0x0a]],
    ["UTF-16", [0xff, 0xfe, 0x61, 0x00]],
    ["a cut-off character", [0x61, 0x0a, 0xc3]],
  ])("refuses %s", async (_, bytes) => {
    const read = async () => {
      for await (const _row of readRows(stream(new Uint8Array(bytes), 1), ",")) void _row;
    };
    await expect(read()).rejects.toThrow("not UTF-8");
  });
});

describe("toLine", () => {
  it("never writes a blank line for a row", () => {
    expect(toLine([""])).toBe('""\n');
  });
});

describe("detectDelimiter", () => {
  it.each([
    ["Id,Name\n", ","],
    ["Id;Name;a,b\n", ";"],
    ['Id\t"a,b,c"\tx\n', "\t"],
    ["Name\n1;2;3\n", ","],
  ])("reads %j", (head, delimiter) => {
    expect(detectDelimiter(head)).toBe(delimiter);
  });
});

describe("inspectCsv", () => {
  it("summarises a file", async () => {
    const summary = await inspectCsv(new Blob(["a;b\n1;#N/A\n2;x\n"]));
    expect(summary).toEqual({
      delimiter: ";",
      header: ["a", "b"],
      sample: [["1", "#N/A"], ["2", "x"]],
      rows: 2,
      naCounts: [0, 1],
    });
  });

  it.each([
    ["", "empty"],
    ["a,b\n1\n", "Data row 1 has 1 values"],
    ["a,b\n1,2,3\n", "Data row 1 has 3 values"],
    ["a,b\r1,2\r", "line endings"],
  ])("refuses %j", async (text, message) => {
    await expect(inspectCsv(new Blob([text]))).rejects.toThrow(message);
  });
});
