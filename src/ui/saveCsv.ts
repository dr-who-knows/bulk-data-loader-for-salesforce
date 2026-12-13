/**
 * Download several CSV responses with the same header as one file, the way
 * Chrome downloads any file. Nothing is downloaded if one of them fails.
 */
export async function downloadCsv(name: string, parts: AsyncIterable<Response>): Promise<void> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  // Collected as a Blob, which Chrome moves to disk when it is large.
  const [file] = await Promise.all([
    new Response(readable, { headers: { "Content-Type": "text/csv" } }).blob(),
    writeCsvParts(writable, parts),
  ]);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // Not at once: Chrome may still be starting the download.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/**
 * Stream several CSV responses with the same header into one file, keeping only
 * the first header. A failure aborts the stream.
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
          throw new Error("The download was interrupted. Try again.");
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
