/** Ask where to save. Must be called directly from a click; undefined if the user closed it. */
export async function pickCsv(suggestedName: string): Promise<FileSystemFileHandle | undefined> {
  const picker = (window as unknown as { showSaveFilePicker: SavePicker }).showSaveFilePicker;
  try {
    return await picker({
      suggestedName,
      types: [{ description: "CSV", accept: { "text/csv": [".csv"] } }],
    });
  } catch (error) {
    if ((error as Error).name !== "AbortError") throw error;
  }
}

type SavePicker = (options: object) => Promise<FileSystemFileHandle>;

export async function writeCsv(handle: FileSystemFileHandle, parts: AsyncIterable<Response>) {
  await writeCsvParts(await handle.createWritable(), parts);
}

/**
 * Ask where to save, then stream there. Must be called directly from a click.
 * Returns the file name, or undefined if the user closed the picker.
 */
export async function saveCsvAs(
  suggestedName: string,
  parts: AsyncIterable<Response>,
  onStart: () => void,
): Promise<string | undefined> {
  const handle = await pickCsv(suggestedName);
  if (!handle) return;
  onStart();
  await writeCsv(handle, parts);
  return handle.name;
}

/**
 * Stream several CSV responses with the same header into one file, keeping only
 * the first header. On failure nothing is left behind.
 */
export async function writeCsvParts(
  out: WritableStream<Uint8Array>,
  parts: AsyncIterable<Response>,
): Promise<void> {
  const writer = out.getWriter();
  try {
    let skippingHeader = false;
    for await (const part of parts) {
      let lastByte = 0x0a;
      const reader = part.body!.getReader();
      for (;;) {
        const { done, value } = await reader.read().catch(() => {
          throw new Error("The download was interrupted. Save the file again.");
        });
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
      skippingHeader = true;
    }
    await writer.close();
  } catch (error) {
    await writer.abort(error);
    throw error;
  }
}
