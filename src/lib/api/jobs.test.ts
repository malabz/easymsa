import { describe, expect, it } from "vitest";
import { toFormData } from "./jobs";

describe("toFormData", () => {
  it("sends either plain paste or the gzip file in the paste field", () => {
    const draft = { jobName: "gzip", language: "en" as const, inputMethod: "paste" as const, pastedSequence: ">a\nAC" };
    const original = toFormData(draft);
    expect(original.get("pasted_sequence")).toBe(draft.pastedSequence);
    expect(original.has("pasted_sequence_gzip")).toBe(false);
    const gzip = new File(["bytes"], "pasted.fasta.gz");
    const compressed = toFormData({ ...draft, gzippedPaste: gzip });
    expect(compressed.get("pasted_sequence_gzip")).toBe(gzip);
    expect(compressed.has("pasted_sequence")).toBe(false);
    expect(compressed.has("input_file")).toBe(false);
  });
  it("serializes user-selected algorithm parameters", () => {
    const formData = toFormData({
      jobName: "parameter-test",
      inputMethod: "paste",
      pastedSequence: ">a\nACGT\n>b\nACGA",
      language: "en",
      algorithm: "mafft",
      algorithmParams: {
        thread: 4,
        mode: "localpair",
        maxiterate: 500,
        reorder: true
      },
      preprocessMode: "audit"
    });

    expect(formData.get("algorithm")).toBe("mafft");
    expect(JSON.parse(String(formData.get("algorithm_params")))).toEqual({
      thread: 4,
      mode: "localpair",
      maxiterate: 500,
      reorder: true
    });
  });

  it("serializes new explicit methods with thread params", () => {
    const formData = toFormData({
      jobName: "halign3-test",
      inputMethod: "paste",
      pastedSequence: ">a\nACGT\n>b\nACGA",
      language: "en",
      algorithm: "halign3",
      algorithmParams: { thread: 2 },
      preprocessMode: "audit"
    });

    expect(formData.get("algorithm")).toBe("halign3");
    expect(JSON.parse(String(formData.get("algorithm_params")))).toEqual({
      thread: 2
    });
  });

  it("omits algorithm_params when all server defaults are used", () => {
    const formData = toFormData({
      jobName: "default-test",
      inputMethod: "paste",
      pastedSequence: ">a\nACGT\n>b\nACGA",
      language: "en",
      algorithm: "auto"
    });

    expect(formData.has("algorithm_params")).toBe(false);
  });
});

describe('optional realignment',()=>{
 const request={jobName:'refine-test',inputMethod:'paste' as const,pastedSequence:'>a\nACGT\n>b\nACGA',language:'en' as const,algorithm:'auto' as const};
 it('is omitted by default',()=>expect(toFormData(request).has('realign_enabled')).toBe(false));
 it('uses local-first when enabled',()=>{const form=toFormData({...request,realignEnabled:true});expect(form.get('realign_enabled')).toBe('true');expect(form.get('realign_pattern')).toBe('1');});
 it('preserves the global-first selection',()=>expect(toFormData({...request,realignEnabled:true,realignPattern:2}).get('realign_pattern')).toBe('2'));
});
