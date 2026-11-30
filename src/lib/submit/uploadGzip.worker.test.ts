// @vitest-environment node
import { gunzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { isPackagedInput } from "../utils/fileValidation";
import type { GzipReply } from "./uploadGzip.worker";

afterEach(() => vi.unstubAllGlobals());

it("round-trips multiple chunks without changing headers, newlines or residue bytes", async () => {
  const parts = ["\uFEFF>序列 α\r\n", ...Array<string>(128).fill("ac-GURY".repeat(4096) + "\r\n"), ">β\r\nac-g"];
  const source = new File(parts, "标本.FA", { lastModified: 123456 });
  const messages: GzipReply[] = [];
  const worker = { onmessage: null as ((event: MessageEvent<File>) => Promise<void>) | null,
    postMessage: (reply: GzipReply) => messages.push(reply) };
  vi.stubGlobal("self", worker);
  await import("./uploadGzip.worker");
  await worker.onmessage!(new MessageEvent("message", { data: source }));
  const result = messages.pop();
  expect(result?.type).toBe("done");
  if (result?.type !== "done") throw new Error("Missing gzip file");
  expect(result.file.name).toBe("标本.FA.gz");
  expect(result.file.type).toBe("application/gzip");
  expect(result.file.size).toBeLessThan(source.size);
  expect(result.file.lastModified).toBe(source.lastModified);
  const restored = gunzipSync(Buffer.from(await result.file.arrayBuffer()));
  expect(restored.equals(Buffer.from(parts.join("")))).toBe(true);
  const percents = messages.map(reply => reply.type === "progress" ? reply.percent : -1);
  expect(percents).toEqual([...new Set(percents)].sort((a, b) => a - b));
  expect(percents[percents.length - 1]).toBe(100);
});

it("skips every supported compressed or archive suffix", () => {
  for (const suffix of ["fa.GZ", "FASTA.XZ", "faa.bz2", "zip", "tar", "tar.gz", "tgz", "tar.xz", "txz", "tar.bz2", "tbz2"]) {
    expect(isPackagedInput(new File([], "sample." + suffix))).toBe(true);
  }
  expect(isPackagedInput(new File([], "sample.FAA"))).toBe(false);
});
