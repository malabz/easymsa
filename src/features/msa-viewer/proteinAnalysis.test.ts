import { describe, expect, it } from "vitest";
import { buildAlignmentDescriptor } from "./alignmentModel";
import { calculateRangeStats, classifyDifference, searchIupacMotifMatches } from "./analysis";
import { columnMetricAtIndex, columnStatsAtPosition, columnStatsStoreTransferables } from "./columnStatsStore";
import { frequencyLetters } from "./frequencyLogo";
import { calculateMsaAnalysisPayloadV4, MSA_ANALYSIS_PROTOCOL_VERSION } from "./workerProtocol";

const rows = ["HDUEX-B*", "HNTQJ-D*", "HNUEB.N*"].map((sequence, index) => ({
  id: "duplicate", rowKey: String(index), sequence
}));
const request = {
  protocolVersion: MSA_ANALYSIS_PROTOCOL_VERSION, type: "analyze", generation: 1, requestId: 1,
  sourceFingerprint: "protein-test", scope: "all", scopeRowKeys: rows.map(r => r.rowKey),
  sequences: rows, alignmentLength: 8, alphabet: "protein", referenceRowKey: "0", overviewBinCount: 8
} as const;

describe("protein Viewer statistics", () => {
  it("uses residue identities for conservation, logos, ties and entropy, and all rows for gaps and coverage", () => {
    const { columnStore, overview, overviewBins, consensus, semanticsVersion } = calculateMsaAnalysisPayloadV4(request);
    expect(semanticsVersion).toBe("protein-v1");
    expect(overview.totalCells).toBe(24);
    expect(overview.observedResidues).toBe(21);
    expect(overview.gcFraction).toBeNull();
    expect(overview.baseCounts).toMatchObject({ H: 3, U: 2, T: 1, X: 1, "*": 3, gap: 3 });
    expect(columnStatsAtPosition(columnStore, 1)).toMatchObject({ conservation: 1, entropyBits: 0, gapFraction: 0 });
    const h = -(2 / 3) * Math.log2(2 / 3) - (1 / 3) * Math.log2(1 / 3);
    expect(columnStatsAtPosition(columnStore, 2)).toMatchObject({ conservation: 2 / 3, consensusBase: "N", gcFraction: null });
    expect(columnMetricAtIndex(columnStore, 2, "entropy")).toBeCloseTo(h / Math.log2(22), 12);
    expect(overviewBins[2].averageEntropy).toBeCloseTo(h / Math.log2(22), 12);
    expect(frequencyLetters(columnStore, 3).map(l => [l.base, l.count])).toEqual([["T", 1], ["U", 2]]);
    expect(frequencyLetters(columnStore, 7).map(l => l.frequency)).toEqual([1 / 3, 1 / 3]);
    expect(columnStatsAtPosition(columnStore, 5)).toMatchObject({ ambiguityCount: 2, unknownCount: 1, coverage: 1, conservation: null });
    expect(columnStatsAtPosition(columnStore, 6)).toMatchObject({ gapFraction: 1, coverage: 0, conservation: null, entropyBits: null });
    expect(consensus).toEqual({ majority: "HNUEXXDX", iupac: "HNUEXXBX" });
    expect(columnStatsStoreTransferables(columnStore)).toContain(columnStore.aminoAcidCounts!.buffer);
  });

  it("agrees on substitutions, ambiguity and gaps across cells, row checks and selected intervals", () => {
    const { rowQc } = calculateMsaAnalysisPayloadV4(request);
    expect(rowQc[1].reference).toMatchObject({ validComparisonCount: 5, matchCount: 1, substitutionCount: 3, compatibleAmbiguityCount: 1,
      unclassifiedSubstitutionCount: 0, transitionCount: 0, transversionCount: 0, identity: 1 / 5 });
    expect(rowQc[2].reference.identity).toBe(3 / 5);
    expect(calculateRangeStats({ sequences: rows, columns: [], range: { start: 1, end: 8 }, reference: rows[0], alphabet: "protein" }))
      .toMatchObject({ substitutionCount: 4, compatibleAmbiguityCount: 2, comparableCanonicalCount: 8, gcFraction: null, transitionCount: 0, transversionCount: 0 });
    for (const [a, b, difference] of [["O","O","match"], ["U","T","substitution"], ["D","B","compatibleAmbiguity"],
      ["Z","Q","compatibleAmbiguity"], ["I","J","compatibleAmbiguity"], ["X","E","unknown"], ["*","*","unknown"], ["X","-","unknown"], ["-","*","unknown"],
      ["-","K","deletion"], ["L",".","insertion"], [".","-","empty"]]) {
      expect(classifyDifference(a, b, "protein")).toBe(difference);
    }
  });

  it("searches peptide motifs across gaps, distinguishes U/T and keeps ambiguity and forward coordinates", () => {
    const peptides = [{id: "s", sequence: "H-DQUTJ*"}];
    const find = (query: string, matchMode: "strict" | "possible" = "strict") =>
      searchIupacMotifMatches(peptides, query, { alphabet: "protein", matchMode, strandMode: "both" });
    expect(find("HBZ").matches).toMatchObject([{ positions: [1, 3, 4], sequenceStart: 1, sequenceEnd: 3, strand: "+" }]);
    expect(find("U").matches.map(m => m.start)).toEqual([5]);
    expect(find("T").matches.map(m => m.start)).toEqual([6]);
    expect(find("I").totalCount).toBe(0);
    expect(find("I", "possible").matches.map(m => m.start)).toEqual([7]);
  });

  it("keeps malformed and ragged protein inputs out of scientific analysis", () => {
    const options = { sourceKind: "local-file", sourceName: "input.faa", declaredAlphabet: "protein" } as const;
    expect(buildAlignmentDescriptor([{id:"a",sequence:"ME?K"}], options)).toMatchObject({ alignmentMode: "neutral", warnings: expect.arrayContaining(["invalid_alignment_symbol"]) });
    expect(buildAlignmentDescriptor([{id:"a",sequence:"E"}, {id:"b",sequence:"EF"}], options).alignmentMode).toBe("rawUnequal");
    expect(() => calculateMsaAnalysisPayloadV4({ ...request, sequences: [{id:"x", sequence:"ME!K"}], alignmentLength: 4 })).toThrow("Unsupported alignment symbol");
  });
});
