import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadCsv, writeCsvParts } from "../src/ui/saveCsv";

/** A response whose body arrives in the given pieces. */
const part = (...pieces: string[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece));
        controller.close();
      },
    }),
  );

async function* inTurn(...parts: Response[]) {
  yield* parts;
}

function sink() {
  const chunks: Uint8Array[] = [];
  const abort = vi.fn();
  const out = new WritableStream<Uint8Array>({ write: (c) => void chunks.push(c), abort });
  return { out, abort, text: () => new Blob(chunks as BlobPart[]).text() };
}

describe("writeCsvParts", () => {
  it("keeps one header, even when it spans several pieces", async () => {
    const { out, text } = sink();
    const parts = [part("Id,N\n1,a\n"), part("Id", ",N", "\n2,b\n"), part("Id,N\n")];
    await writeCsvParts(out, inTurn(...parts));
    expect(await text()).toBe("Id,N\n1,a\n2,b\n");
  });

  it("does not glue rows together when a part lacks a final newline", async () => {
    const { out, text } = sink();
    await writeCsvParts(out, inTurn(part("h\n1"), part("h\n2\n")));
    expect(await text()).toBe("h\n1\n2\n");
  });

  it("explains a download that is cut off", async () => {
    const { out, abort } = sink();
    const cut = new Response(
      new ReadableStream({ start: (c) => c.error(new TypeError("network error")) }),
    );
    await expect(writeCsvParts(out, inTurn(cut))).rejects.toThrow("download was interrupted");
    expect(abort).toHaveBeenCalled();
  });

  it("discards the file if a download fails", async () => {
    const { out, abort } = sink();
    async function* failing() {
      yield part("h\n1\n");
      throw new Error("expired");
    }
    await expect(writeCsvParts(out, failing())).rejects.toThrow("expired");
    expect(abort).toHaveBeenCalled();
  });
});

describe("downloadCsv", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function page() {
    const link = { href: "", download: "", click: vi.fn() };
    vi.stubGlobal("document", { createElement: () => link });
    const url = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:file");
    return { link, file: () => url.mock.calls[0]![0] as Blob };
  }

  it("downloads the parts as one file under the given name", async () => {
    const { link, file } = page();
    await downloadCsv("a.csv", inTurn(part("h\n1\n"), part("h\n2\n")));
    expect(link).toMatchObject({ href: "blob:file", download: "a.csv" });
    expect(link.click).toHaveBeenCalledOnce();
    expect(await file().text()).toBe("h\n1\n2\n");
  });

  it("downloads nothing if a part fails", async () => {
    const { link } = page();
    async function* failing() {
      yield part("h\n1\n");
      throw new Error("expired");
    }
    await expect(downloadCsv("a.csv", failing())).rejects.toThrow("expired");
    expect(link.click).not.toHaveBeenCalled();
  });
});
