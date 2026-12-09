/** Where to write a CSV. Must be called directly from a click. */
export function pickCsvFile(suggestedName: string): Promise<FileSystemFileHandle> {
  const picker = (window as unknown as { showSaveFilePicker: SavePicker }).showSaveFilePicker;
  return picker({
    suggestedName,
    types: [{ description: "CSV", accept: { "text/csv": [".csv"] } }],
  });
}

type SavePicker = (options: object) => Promise<FileSystemFileHandle>;

/**
 * Stream several CSV responses with the same header into one file, keeping only
 * the first header. On failure nothing is left behind.
 */
export async function writeCsvParts(
  out: WritableStream<Uint8Array>,
  parts: (() => Promise<Response>)[],
): Promise<void> {
  const writer = out.getWriter();
  try {
    for (const [index, part] of parts.entries()) {
      let skippingHeader = index > 0;
      let lastByte = 0x0a;
      const reader = (await part()).body!.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        let chunk = value;
        if (skippingHeader) {
          const end = chunk.indexOf(0x0a);
          if (end < 0) continue;
          chunk = chunk.subarray(end + 1);
          skippingHeader = false;
        }
        if (chunk.length) {
          await writer.write(chunk);
          lastByte = chunk[chunk.length - 1]!;
        }
      }
      // Keep the next part from continuing this one's last row.
      if (lastByte !== 0x0a) await writer.write(new Uint8Array([0x0a]));
    }
    await writer.close();
  } catch (error) {
    await writer.abort(error);
    throw error;
  }
}
