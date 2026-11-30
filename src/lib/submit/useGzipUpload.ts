import { useEffect, useRef, useState } from "react";
import { EasyMsaApiError } from "../api/client";
import type { GzipReply } from "./uploadGzip.worker";

export class UploadCompressionCancelled extends Error {}

export function useGzipUpload() {
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<(() => void) | null>(null);
  useEffect(() => () => abort.current?.(), []);

  async function compress(file: File): Promise<File> {
    setProgress(0);
    let worker: Worker | undefined;
    try {
      const compressor = new Worker(new URL("./uploadGzip.worker.ts", import.meta.url), { type: "module" });
      worker = compressor;
      return await new Promise<File>((resolve, reject) => {
        abort.current = () => reject(new UploadCompressionCancelled("Compression cancelled"));
        compressor.onmessage = ({ data }: MessageEvent<GzipReply>) => {
          if (data.type === "progress") setProgress(data.percent);
          else if (data.type === "done") resolve(data.file);
          else reject(new Error("Gzip worker failed"));
        };
        compressor.onerror = compressor.onmessageerror = () => reject(new Error("Gzip worker failed"));
        compressor.postMessage(file);
      });
    } catch (error) {
      if (error instanceof UploadCompressionCancelled) throw error;
      throw new EasyMsaApiError({ code: "UPLOAD_COMPRESSION_FAILED", message: "Could not compress the input." });
    } finally {
      worker?.terminate();
      abort.current = null;
      setProgress(null);
    }
  }

  return { compress, progress, cancel: () => abort.current?.() };
}
