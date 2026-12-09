import { describe, expect, it, vi } from "vitest";
import { writeCsvParts } from "../src/ui/saveCsv";

/** A response whose body arrives in the given pieces. */
const part = (...pieces: string[]) => async () =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece));
        controller.close();
      },
    }),
  );

function sink() {
  const chunks: Uint8Array[] = [];
  const abort = vi.fn();
  const out = new WritableStream<Uint8Array>({ write: (c) => void chunks.push(c), abort });
  return { out, abort, text: () => new Blob(chunks as BlobPart[]).text() };
}

describe("writeCsvParts", () => {
  it("keeps one header, even when it spans several pieces", async () => {
    const { out, text } = sink();
    await writeCsvParts(out, [part("Id,N\n1,a\n"), part("Id", ",N", "\n2,b\n"), part("Id,N\n")]);
    expect(await text()).toBe("Id,N\n1,a\n2,b\n");
  });

  it("does not glue rows together when a part lacks a final newline", async () => {
    const { out, text } = sink();
    await writeCsvParts(out, [part("h\n1"), part("h\n2\n")]);
    expect(await text()).toBe("h\n1\n2\n");
  });

  it("discards the file if a download fails", async () => {
    const { out, abort } = sink();
    const failing = async () => {
      throw new Error("expired");
    };
    await expect(writeCsvParts(out, [part("h\n1\n"), failing])).rejects.toThrow("expired");
    expect(abort).toHaveBeenCalled();
  });
});
