import { Gzip } from "fflate";

export type GzipReply =
  | { type: "progress"; percent: number }
  | { type: "done"; file: File }
  | { type: "error" };

self.onmessage = async (event: MessageEvent<File>) => {
  const file = event.data;
  let processed = 0;
  let lastPercent = 0;
  let encoder: Gzip;
  try {
    const gzip = new TransformStream<Uint8Array, Uint8Array>({
      start(output) {
        encoder = new Gzip({ level: 4 }, chunk => output.enqueue(chunk));
      },
      transform(chunk) {
        encoder.push(chunk);
        processed += chunk.byteLength;
        const percent = Math.floor(processed / file.size * 100);
        if (percent > lastPercent) {
          lastPercent = percent;
          self.postMessage({ type: "progress", percent } satisfies GzipReply);
        }
      },
      flush() { encoder.push(new Uint8Array(), true); }
    });
    const blob = await new Response(file.stream().pipeThrough(gzip)).blob();
    const result = new File([blob], `${file.name}.gz`, { type: "application/gzip", lastModified: file.lastModified });
    self.postMessage({ type: "done", file: result } satisfies GzipReply);
  } catch {
    self.postMessage({ type: "error" } satisfies GzipReply);
  }
};
