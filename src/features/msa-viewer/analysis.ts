import { AMINO_ACIDS, PROTEIN_AMBIGUITY, PROTEIN_ENTROPY_MAX, PROTEIN_SYMBOLS, proteinDifference, proteinPossibilities, proteinTieConsensus } from "./aminoAcids";
import { drainTask, type CooperativeTask } from "./cooperativeTask";
import type { MSASequence, SequenceAlphabet } from "../../lib/types/msa";
import { normalizeAlignmentSequence, rowKeyForSequence } from "./alignmentModel";
import { materializeAllColumnStats } from "./columnStatsStore";
import type {
  AlignmentOverviewBase,
  ColumnRange,
  ColumnStats,
  ConsensusMode,
  DifferenceKind,
  MotifMatch,
  MotifSearchOptions as SharedMotifOptions,
  MotifSearchResult,
  MsaAnalysisResult,
  MsaAnalysisStoreResult,
  NucleotideAnalysisOptions,
  RangeStats,
  ReferenceCoordinateMap,
  RowQcStats
} from "./types";
import {
  COLUMN_STATS_FLAGS,
  COLUMN_STATS_STORE_VERSION
} from "./types";

type MotifSearchOptions = SharedMotifOptions & { alphabet?: SequenceAlphabet };

const CANONICAL_DNA_BASES = new Set(["A", "C", "G", "T"]);
const IUPAC_BASES: Record<string, string> = {
  A: "A",
  C: "C",
  G: "G",
  T: "T",
  U: "T",
  R: "AG",
  Y: "CT",
  S: "CG",
  W: "AT",
  K: "GT",
  M: "AC",
  B: "CGT",
  D: "AGT",
  H: "ACT",
  V: "ACG",
  N: "ACGT"
};
const IUPAC_COMPLEMENT: Record<string, string> = {
  A: "T",
  C: "G",
  G: "C",
  T: "A",
  R: "Y",
  Y: "R",
  S: "S",
  W: "W",
  K: "M",
  M: "K",
  B: "V",
  D: "H",
  H: "D",
  V: "B",
  N: "N"
};
const BASES_TO_IUPAC: Record<string, string> = Object.fromEntries(
  Object.entries(IUPAC_BASES)
    .filter(([code]) => code !== "U")
    .map(([code, bases]) => [bases.split("").sort().join(""), code])
);
const OVERVIEW_BASES: AlignmentOverviewBase[] = [
  "A",
  "C",
  "G",
  "T",
  "U",
  "N",
  "other",
  "gap"
];

const COLUMN_KIND = new Uint8Array(128).fill(5);
const OVERVIEW_KIND = new Uint8Array(128).fill(6);
for (let code = 0; code < 128; code++) {
  const base = String.fromCharCode(code);
  const canonical = "ACGT".indexOf(base === "U" ? "T" : base);
  COLUMN_KIND[code] = canonical >= 0 ? canonical : base === "-" || base === "." ? 6 : IUPAC_BASES[base] ? 4 : 5;
  const overview = OVERVIEW_BASES.indexOf(base as AlignmentOverviewBase);
  OVERVIEW_KIND[code] = base === "-" || base === "." ? 7 : overview >= 0 ? overview : 6;
}

const GAP_CODE = "-".charCodeAt(0);
const PROTEIN_KIND = new Uint8Array(128).fill(AMINO_ACIDS.length + 1);
for (const [index, symbol] of [...AMINO_ACIDS].entries()) PROTEIN_KIND[symbol.charCodeAt(0)] = index;
for (const symbol of Object.keys(PROTEIN_AMBIGUITY)) PROTEIN_KIND[symbol.charCodeAt(0)] = AMINO_ACIDS.length;
for (const gap of "-.") PROTEIN_KIND[gap.charCodeAt(0)] = AMINO_ACIDS.length + 2;

type ColumnSymbol =
  | { kind: "gap" }
  | { kind: "canonical"; base: string }
  | { kind: "ambiguity"; code: string }
  | { kind: "unknown"; code: string };

function isRnaAlphabet(alphabet?: SequenceAlphabet) {
  return alphabet === "rna";
}

function isGap(base: string) {
  return !base || base === "-" || base === ".";
}

function normalizedNucleotide(base: string) {
  return base.toUpperCase() === "U" ? "T" : base.toUpperCase();
}

function canonicalMetricBase(base: string, alphabet?: SequenceAlphabet) {
  const normalized = base.toUpperCase();
  if (alphabet === "protein") return normalized && AMINO_ACIDS.includes(normalized) ? normalized : null;
  if (normalized === "A" || normalized === "C" || normalized === "G") {
    return normalized;
  }
  if (normalized === "T" || normalized === "U") {
    return isRnaAlphabet(alphabet) ? "U" : "T";
  }
  return null;
}

function classifyColumnSymbol(base: string, alphabet?: SequenceAlphabet): ColumnSymbol {
  const normalized = base.toUpperCase();
  if (isGap(normalized)) {
    return { kind: "gap" };
  }
  const canonical = canonicalMetricBase(normalized, alphabet);
  if (canonical) {
    return { kind: "canonical", base: canonical };
  }
  if ((alphabet === "protein" ? PROTEIN_AMBIGUITY : IUPAC_BASES)[normalized]) {
    return { kind: "ambiguity", code: normalized };
  }
  return { kind: "unknown", code: normalized };
}

function iupacForBases(bases: string[], alphabet?: SequenceAlphabet) {
  const normalized = Array.from(
    new Set(
      bases
        .map(normalizedNucleotide)
        .filter((base) => CANONICAL_DNA_BASES.has(base))
    )
  ).sort();
  if (!normalized.length) {
    return "N";
  }
  const code = BASES_TO_IUPAC[normalized.join("")] ?? "N";
  return code === "T" && isRnaAlphabet(alphabet) ? "U" : code;
}

function overviewBase(base: string): AlignmentOverviewBase {
  const normalized = base.toUpperCase();
  if (isGap(normalized)) {
    return "gap";
  }
  if (
    normalized === "A" ||
    normalized === "C" ||
    normalized === "G" ||
    normalized === "T" ||
    normalized === "U" ||
    normalized === "N"
  ) {
    return normalized;
  }
  return "other";
}

export function* calculateMsaAnalysisStoreCooperative(
  sequences: Array<{ sequence: string }>,
  alignmentLength: number,
  options: NucleotideAnalysisOptions = {},
  basicRows?: RowQcStats[]
): CooperativeTask<MsaAnalysisStoreResult> {
  const normalizedSequences = [];
  for (const sequence of sequences) {
    normalizedSequences.push({ ...sequence, sequence: normalizeAlignmentSequence(sequence.sequence) });
    if ((normalizedSequences.length & 127) === 0) yield;
  }
  const protein = options.alphabet === "protein";
  const symbols = protein ? AMINO_ACIDS : isRnaAlphabet(options.alphabet) ? "ACGU" : "ACGT";
  const stride = symbols.length;
  const kinds = protein ? PROTEIN_KIND : COLUMN_KIND;
  const entropyMax = protein ? PROTEIN_ENTROPY_MAX : 2;
  const baseCounts: Record<string, number> = {};
  let conservationTotal = 0;
  let coverageTotal = 0;
  let entropyTotal = 0;
  let variableColumns = 0;
  let highGapColumns = 0;
  let informativeColumns = 0;
  let informativeResidues = 0;
  let ambiguityResidues = 0;
  let unknownResidues = 0;
  const canonicalCounts = new Uint32Array(alignmentLength);
  const residueCounts = new Uint32Array(alignmentLength * stride);
  const ambiguityCounts = new Uint32Array(alignmentLength);
  const unknownCounts = new Uint32Array(alignmentLength);
  const gapCounts = new Uint32Array(alignmentLength);
  const dominantCounts = new Uint32Array(alignmentLength);
  const gcCounts = new Uint32Array(alignmentLength);
  const entropyBits = new Float64Array(alignmentLength);
  entropyBits.fill(Number.NaN);
  const flags = new Uint8Array(alignmentLength);
  const majorityConsensus = new Array<string>(alignmentLength);
  const iupacConsensus = new Array<string>(alignmentLength);
  let checkpoint = 0;
  const totalRows = normalizedSequences.length;

  const overviewCounts = new Float64Array(protein ? 128 : 8);
  // Row-major traversal reuses each string and accumulates column and row counts
  // together. Numeric classification avoids allocating an object for every cell.
  for (let rowIndex = 0; rowIndex < normalizedSequences.length; rowIndex++) {
    const normalized = normalizedSequences[rowIndex].sequence;
    let canonicalCount = 0, ambiguityCount = 0, unknownCount = 0, gapCount = 0, gcCount = 0;
    for (let index = 0; index < alignmentLength; index++) {
      if ((++checkpoint & 16383) === 0) yield;
      const code = normalized.charCodeAt(index);
      const kind = Number.isNaN(code) ? stride + 2 : (kinds[code] ?? stride + 1);
      const overviewIndex = protein ? (kind === stride + 2 ? GAP_CODE : code) : (Number.isNaN(code) ? 7 : (OVERVIEW_KIND[code] ?? 6));
      overviewCounts[overviewIndex]++;
      if (kind < stride) {
        residueCounts[index * stride + kind]++; canonicalCount++;
        if (!protein && (kind === 1 || kind === 2)) gcCount++;
      } else if (kind === stride) { ambiguityCounts[index]++; ambiguityCount++; }
      else if (kind === stride + 1) { unknownCounts[index]++; unknownCount++; }
      else { gapCounts[index]++; gapCount++; }
    }
    if (basicRows) {
      const source = sequences[rowIndex] as MSASequence;
      const nonGapLength = canonicalCount + ambiguityCount + unknownCount;
      const divisor = alignmentLength > 0 ? alignmentLength : 1;
      basicRows.push({
        rowKey: rowKeyForSequence(source, rowIndex),
        sequenceId: source.id,
        originalIndex: source.originalIndex ?? rowIndex,
        sequenceLength: normalized.length,
        rawLength: source.sequence.length,
        ungappedLength: nonGapLength,
        nonGapLength,
        alignmentLength: alignmentLength,
        canonicalCount,
        ambiguityCount,
        unknownCount,
        gapCount,
        gapFraction: alignmentLength > 0 ? gapCount / divisor : 0,
        coverage: alignmentLength > 0
          ? (canonicalCount + ambiguityCount + unknownCount) / divisor
          : 0,
        informativeCoverage: alignmentLength > 0 ? canonicalCount / divisor : 0,
        ambiguityFraction: alignmentLength > 0 ? ambiguityCount / divisor : 0,
        unknownFraction: alignmentLength > 0 ? unknownCount / divisor : 0,
        gcFraction: options.alphabet !== "protein" && canonicalCount > 0 ? gcCount / canonicalCount : null
      });
    }
  }
  if (protein) {
    for (const symbol of PROTEIN_SYMBOLS) baseCounts[symbol] = overviewCounts[symbol.charCodeAt(0)];
    baseCounts.gap = overviewCounts[GAP_CODE];
  } else {
    OVERVIEW_BASES.forEach((base, index) => { baseCounts[base] = overviewCounts[index]; });
  }
  for (let index = 0; index < alignmentLength; index += 1) {
    if ((index & 2047) === 0) yield;
    const ambiguityCount = ambiguityCounts[index], unknownCount = unknownCounts[index], gapCount = gapCounts[index];
    const offset = index * stride;
    let canonicalCount = 0, dominantCount = 0, observedCanonicalTypes = 0;
    let tied = "";
    for (let k = 0; k < stride; k++) {
      const count = residueCounts[offset + k];
      if (!count) continue;
      canonicalCount += count;
      observedCanonicalTypes++;
      if (count > dominantCount) {
        dominantCount = count;
        tied = symbols[k];
      } else if (count === dominantCount) {
        tied += symbols[k];
      }
    }
    canonicalCounts[index] = canonicalCount;
    if (!protein) gcCounts[index] = residueCounts[offset + 1] + residueCounts[offset + 2];
    informativeResidues += canonicalCount;
    ambiguityResidues += ambiguityCount;
    unknownResidues += unknownCount;
    coverageTotal += totalRows > 0
      ? (canonicalCount + ambiguityCount + unknownCount) / totalRows
      : 0;

    dominantCounts[index] = dominantCount;
    majorityConsensus[index] = tied[0] ?? (protein ? "X" : "N");
    iupacConsensus[index] = protein ? proteinTieConsensus(tied) : iupacForBases([...tied], options.alphabet);

    if (canonicalCount > 0) {
      flags[index] |= COLUMN_STATS_FLAGS.informative;
      informativeColumns += 1;
      conservationTotal += dominantCount / canonicalCount;
      let columnEntropy = 0;
      for (let k = 0; k < stride; k++) {
        const count = residueCounts[offset + k];
        if (count <= 0) continue;
        const probability = count / canonicalCount;
        columnEntropy -= probability * Math.log2(probability);
      }
      entropyBits[index] = columnEntropy;
      entropyTotal += columnEntropy / entropyMax;
    }
    if (observedCanonicalTypes >= 2) {
      flags[index] |= COLUMN_STATS_FLAGS.variable;
      variableColumns += 1;
    }
    if (tied.length > 1) {
      flags[index] |= COLUMN_STATS_FLAGS.majorityTie;
    }
    if (totalRows > 0 && gapCount / totalRows >= 0.5) {
      highGapColumns += 1;
    }
  }

  const canonicalBaseCount =
    baseCounts.A + baseCounts.C + baseCounts.G + baseCounts.T + baseCounts.U;
  const alignmentDivisor = alignmentLength > 0 ? alignmentLength : 1;
  const informativeDivisor = informativeColumns > 0 ? informativeColumns : 1;

  return {
    columnStore: {
      version: COLUMN_STATS_STORE_VERSION,
      length: alignmentLength,
      totalRows,
      canonicalCounts,
      nucleotideCounts: protein ? new Uint32Array(0) : residueCounts,
      ...(protein && { aminoAcidCounts: residueCounts }),
      ambiguityCounts,
      unknownCounts,
      gapCounts,
      dominantCounts,
      gcCounts,
      entropyBits,
      flags,
      majorityConsensus: majorityConsensus.join(""),
      iupacConsensus: iupacConsensus.join("")
    },
    overview: {
      baseCounts,
      totalCells: normalizedSequences.length * alignmentLength,
      observedResidues:
        normalizedSequences.length * alignmentLength - baseCounts.gap,
      informativeResidues,
      ambiguityResidues,
      unknownResidues,
      informativeColumns,
      gcFraction:
        !protein && canonicalBaseCount > 0
          ? (baseCounts.G + baseCounts.C) / canonicalBaseCount
          : null,
      averageConservation:
        informativeColumns > 0 ? conservationTotal / informativeDivisor : 0,
      averageCoverage: alignmentLength > 0 ? coverageTotal / alignmentDivisor : 0,
      averageEntropy: informativeColumns > 0 ? entropyTotal / informativeDivisor : 0,
      variableColumns,
      highGapColumns
    }
  };
}

export function calculateMsaAnalysis(
  sequences: Array<{ sequence: string }>,
  alignmentLength: number,
  options: NucleotideAnalysisOptions = {}
): MsaAnalysisResult {
  const result = calculateMsaAnalysisStore(sequences, alignmentLength, options);
  return {
    columns: materializeAllColumnStats(result.columnStore),
    overview: result.overview
  };
}

export function calculateColumnStats(
  sequences: Array<{ sequence: string }>,
  alignmentLength: number,
  options: NucleotideAnalysisOptions = {}
): ColumnStats[] {
  return materializeAllColumnStats(
    calculateMsaAnalysisStore(sequences, alignmentLength, options).columnStore
  );
}

export function* calculateRowQcStatsCooperative(
  sequences: MSASequence[],
  alignmentLength?: number,
  options: NucleotideAnalysisOptions = {}
): CooperativeTask<RowQcStats[]> {
  const resolvedAlignmentLength = alignmentLength ?? sequences.reduce(
    (maximum, sequence) => Math.max(maximum, sequence.sequence.length),
    0
  );
  const result: RowQcStats[] = [];
  let checkpoint = 0;
  for (const [index, sequence] of sequences.entries()) {
    let canonicalCount = 0;
    let ambiguityCount = 0;
    let unknownCount = 0;
    let gapCount = 0;
    let nonGapLength = 0;
    let gcCount = 0;
    const normalized = normalizeAlignmentSequence(sequence.sequence);
    for (let position = 0; position < resolvedAlignmentLength; position += 1) {
      if ((++checkpoint & 16383) === 0) yield;
      const symbol = classifyColumnSymbol(normalized[position] ?? "", options.alphabet);
      if (symbol.kind === "canonical") {
        canonicalCount += 1;
        nonGapLength += 1;
        if (symbol.base === "G" || symbol.base === "C") {
          gcCount += 1;
        }
      } else if (symbol.kind === "ambiguity") {
        ambiguityCount += 1;
        nonGapLength += 1;
      } else if (symbol.kind === "unknown") {
        unknownCount += 1;
        nonGapLength += 1;
      } else {
        gapCount += 1;
      }
    }
    const divisor = resolvedAlignmentLength > 0 ? resolvedAlignmentLength : 1;
    result.push({
      rowKey: rowKeyForSequence(sequence, index),
      sequenceId: sequence.id,
      originalIndex: sequence.originalIndex ?? index,
      sequenceLength: normalized.length,
      rawLength: sequence.sequence.length,
      ungappedLength: nonGapLength,
      nonGapLength,
      alignmentLength: resolvedAlignmentLength,
      canonicalCount,
      ambiguityCount,
      unknownCount,
      gapCount,
      gapFraction: resolvedAlignmentLength > 0 ? gapCount / divisor : 0,
      coverage: resolvedAlignmentLength > 0
        ? (canonicalCount + ambiguityCount + unknownCount) / divisor
        : 0,
      informativeCoverage: resolvedAlignmentLength > 0 ? canonicalCount / divisor : 0,
      ambiguityFraction: resolvedAlignmentLength > 0 ? ambiguityCount / divisor : 0,
      unknownFraction: resolvedAlignmentLength > 0 ? unknownCount / divisor : 0,
      gcFraction: options.alphabet !== "protein" && canonicalCount > 0 ? gcCount / canonicalCount : null
    });
  }
  return result;
}

export function buildReferenceCoordinateMap(
  referenceSequence: string
): ReferenceCoordinateMap {
  const normalizedReference = normalizeAlignmentSequence(referenceSequence);
  const alignmentToReference: Array<number | null> = [];
  const alignmentToReferenceCoordinate: ReferenceCoordinateMap["alignmentToReferenceCoordinate"] = [];
  const alignmentToReferenceLabel: Array<string | null> = [];
  const referenceToAlignment: number[] = [];
  let referencePosition = 0;
  let insertionOffset = 0;

  for (let index = 0; index < normalizedReference.length; index += 1) {
    const base = normalizedReference[index] ?? "";
    if (!isGap(base)) {
      referencePosition += 1;
      insertionOffset = 0;
      const label = String(referencePosition);
      alignmentToReference.push(referencePosition);
      alignmentToReferenceCoordinate.push({
        kind: "base",
        position: referencePosition,
        label
      });
      alignmentToReferenceLabel.push(label);
      referenceToAlignment[referencePosition - 1] = index + 1;
    } else {
      insertionOffset += 1;
      const label = `${referencePosition}+${insertionOffset}`;
      alignmentToReference.push(null);
      alignmentToReferenceCoordinate.push({
        kind: "insertion",
        after: referencePosition,
        offset: insertionOffset,
        label
      });
      alignmentToReferenceLabel.push(label);
    }
  }

  return {
    alignmentToReference,
    alignmentToReferenceCoordinate,
    alignmentToReferenceLabel,
    referenceToAlignment,
    referenceLength: referencePosition
  };
}

function nucleotidePossibilities(base: string) {
  const normalized = normalizedNucleotide(base);
  const possibilities = IUPAC_BASES[normalized];
  return possibilities ? new Set(possibilities.split("")) : null;
}

function isCanonicalPossibilitySet(value: Set<string> | null): value is Set<string> {
  return value !== null && value.size === 1;
}

export function classifyDifference(base: string, referenceBase: string, alphabet?: SequenceAlphabet): DifferenceKind {
  if (alphabet === "protein") return proteinDifference(base, referenceBase);
  const baseGap = isGap(base);
  const referenceGap = isGap(referenceBase);
  if (baseGap && referenceGap) {
    return "empty";
  }
  if (referenceGap) {
    return "insertion";
  }
  if (baseGap) {
    return "deletion";
  }

  const baseSet = nucleotidePossibilities(base);
  const referenceSet = nucleotidePossibilities(referenceBase);
  if (!baseSet || !referenceSet) {
    return "unknown";
  }
  if (
    isCanonicalPossibilitySet(baseSet) &&
    isCanonicalPossibilitySet(referenceSet) &&
    Array.from(baseSet)[0] === Array.from(referenceSet)[0]
  ) {
    return "match";
  }
  if (Array.from(baseSet).some((value) => referenceSet.has(value))) {
    return "compatibleAmbiguity";
  }
  return "substitution";
}

export function normalizedIupacMotif(value: string) {
  return value.replace(/\s+/g, "").toUpperCase().replace(/U/g, "T");
}

export function validateIupacMotif(value: string, alphabet?: SequenceAlphabet) {
  const protein = alphabet === "protein";
  const query = protein ? value.replace(/\s+/g, "").toUpperCase() : normalizedIupacMotif(value);
  const alphabetCodes = protein ? proteinPossibilities : IUPAC_BASES;
  const invalidCharacters = Array.from(
    new Set(query.split("").filter((base) => !alphabetCodes[base]))
  );
  return {
    valid: invalidCharacters.length === 0,
    query,
    invalidCharacters,
    error: invalidCharacters.length
      ? `Invalid ${protein ? "protein" : "IUPAC"} motif character${invalidCharacters.length > 1 ? "s" : ""}: ${invalidCharacters.join(", ")}`
      : null
  };
}

function motifMatchesAt(
  sequence: string,
  query: string,
  start: number,
  matchMode: NonNullable<MotifSearchOptions["matchMode"]>,
  protein: boolean
) {
  for (let offset = 0; offset < query.length; offset += 1) {
    if (protein) {
      const allowed = proteinPossibilities[query[offset]], observed = proteinPossibilities[sequence[start + offset]];
      if (!observed || !allowed) return false;
      const matches = matchMode === "strict"
        ? [...observed].every(letter => allowed.includes(letter))
        : [...observed].some(letter => allowed.includes(letter));
      if (!matches) return false;
      continue;
    }
    const allowed = nucleotidePossibilities(query[offset] ?? "");
    const observed = nucleotidePossibilities(sequence[start + offset] ?? "");
    if (!allowed || !observed) {
      return false;
    }
    if (matchMode === "strict") {
      if (Array.from(observed).some((base) => !allowed.has(base))) {
        return false;
      }
    } else if (!Array.from(observed).some((base) => allowed.has(base))) {
      return false;
    }
  }
  return true;
}

function reverseComplementIupac(query: string) {
  return query
    .split("")
    .reverse()
    .map((base) => IUPAC_COMPLEMENT[base] ?? "")
    .join("");
}

function resolveMotifOptions(
  maxMatchesOrOptions: number | MotifSearchOptions
): Required<Omit<MotifSearchOptions, "onMatch" | "alphabet">> & Pick<MotifSearchOptions, "onMatch"> {
  if (typeof maxMatchesOrOptions === "number") {
    return {
      maxMatches: Math.max(0, maxMatchesOrOptions),
      matchMode: "strict",
      strandMode: "forward"
    };
  }
  return {
    maxMatches: Math.max(0, maxMatchesOrOptions.maxMatches ?? Number.POSITIVE_INFINITY),
    matchMode: maxMatchesOrOptions.matchMode ?? "strict",
    strandMode: maxMatchesOrOptions.strandMode ?? "forward",
    onMatch: maxMatchesOrOptions.onMatch
  };
}

export function* searchIupacMotifMatchesCooperative(
  sequences: MSASequence[],
  motif: string,
  maxMatchesOrOptions: number | MotifSearchOptions = Number.POSITIVE_INFINITY
): CooperativeTask<MotifSearchResult> {
  const alphabet = typeof maxMatchesOrOptions === "number" ? undefined : maxMatchesOrOptions.alphabet;
  const protein = alphabet === "protein";
  const validation = validateIupacMotif(motif, alphabet);
  if (!validation.valid) {
    throw new Error(validation.error ?? "Invalid IUPAC motif.");
  }
  const query = validation.query;
  if (!query) {
    return { matches: [], totalCount: 0, truncated: false };
  }
  const options = resolveMotifOptions(maxMatchesOrOptions);
  const reverseQuery = protein ? query : reverseComplementIupac(query);
  const strandQueries: Array<{ query: string; strand: "+" | "-" }> = [
    { query, strand: "+" }
  ];
  if (options.strandMode === "both" && reverseQuery !== query) {
    strandQueries.push({ query: reverseQuery, strand: "-" });
  }

  const matches: MotifMatch[] = [];
  let totalCount = 0;
  let checkpoint = 0;
  for (const [sequenceIndex, sequence] of sequences.entries()) {
    const ungapped: Array<{
      base: string;
      alignmentPosition: number;
      sequencePosition: number;
    }> = [];
    let sequencePosition = 0;
    const normalized = normalizeAlignmentSequence(sequence.sequence);
    for (let index = 0; index < normalized.length; index++) {
      if ((++checkpoint & 8191) === 0) yield;
      const base = normalized[index];
      if (!isGap(base)) {
        sequencePosition += 1;
        ungapped.push({
          base: protein ? base : normalizedNucleotide(base),
          alignmentPosition: index + 1,
          sequencePosition
        });
      }
    }
    const searchable = ungapped.map((item) => item.base).join("");

    for (const strandQuery of strandQueries) {
      for (let start = 0; start <= searchable.length - strandQuery.query.length; start += 1) {
        if ((++checkpoint & 4095) === 0) yield;
        if (!motifMatchesAt(searchable, strandQuery.query, start, options.matchMode, protein)) {
          continue;
        }
        totalCount += 1;
        options.onMatch?.(ungapped[start].alignmentPosition);
        if (matches.length >= options.maxMatches) {
          continue;
        }
        const items = ungapped.slice(start, start + strandQuery.query.length);
        const positions = items.map((item) => item.alignmentPosition);
        matches.push({
          sequenceId: sequence.id,
          rowKey: rowKeyForSequence(sequence, sequenceIndex),
          start: positions[0] ?? 1,
          positions,
          alignmentStart: positions[0] ?? 1,
          alignmentEnd: positions[positions.length - 1] ?? 1,
          sequenceStart: items[0]?.sequencePosition ?? 1,
          sequenceEnd: items[items.length - 1]?.sequencePosition ?? 1,
          strand: strandQuery.strand
        });
      }
    }
  }
  return {
    matches,
    totalCount,
    truncated: totalCount > matches.length
  };
}

export function findIupacMotifMatches(
  sequences: MSASequence[],
  motif: string,
  options: MotifSearchOptions = {}
): MotifMatch[] {
  return searchIupacMotifMatches(sequences, motif, options).matches;
}

function isTransition(left: string, right: string) {
  const pair = [normalizedNucleotide(left), normalizedNucleotide(right)]
    .sort()
    .join("");
  return pair === "AG" || pair === "CT";
}

export function* calculateRangeStatsCooperative({
  sequences,
  columns: _columns,
  range,
  consensus,
  consensusMode,
  reference,
  alphabet
}: {
  sequences: MSASequence[];
  columns: ColumnStats[];
  range: ColumnRange;
  consensus?: string;
  consensusMode?: ConsensusMode;
  reference?: MSASequence | null;
  alphabet?: SequenceAlphabet;
}): CooperativeTask<RangeStats | null> {
  const normalizedSequences = [];
  for (const sequence of sequences) {
    normalizedSequences.push({ ...sequence, sequence: normalizeAlignmentSequence(sequence.sequence) });
    if ((normalizedSequences.length & 127) === 0) yield;
  }
  const alignmentLength = normalizedSequences.reduce(
    (maximum, sequence) => Math.max(maximum, sequence.sequence.length),
    0
  );
  if (alignmentLength === 0) {
    return null;
  }
  const start = Math.min(alignmentLength, Math.max(1, Math.trunc(range.start)));
  const end = Math.min(
    alignmentLength,
    Math.max(start, Math.trunc(range.end))
  );
  const rangeLength = end - start + 1;
  const rangeStore = (yield* calculateMsaAnalysisStoreCooperative(
    normalizedSequences.map((sequence) => ({
      sequence: sequence.sequence.slice(start - 1, end)
    })),
    rangeLength,
    { alphabet }
  )).columnStore;
  const rangeColumns = materializeAllColumnStats(rangeStore);
  if (!rangeColumns.length) {
    return null;
  }

  const baseCounts: Record<string, number> = {};
  let canonicalBases = 0;
  let gcBases = 0;
  let substitutionCount = 0;
  let compatibleAmbiguityCount = 0;
  let unknownComparisonCount = 0;
  let unclassifiedSubstitutionCount = 0;
  let comparableCanonicalCount = 0;
  let insertionCount = 0;
  let deletionCount = 0;
  let transitionCount = 0;
  let transversionCount = 0;

  const normalizedReference = reference
    ? normalizeAlignmentSequence(reference.sequence)
    : null;
  const referenceIndex = reference
    ? sequences.findIndex((sequence) =>
        sequence === reference ||
        Boolean(
          sequence.rowKey &&
          reference.rowKey &&
          sequence.rowKey === reference.rowKey
        )
      )
    : -1;
  let checkpoint = 0;
  for (const [sequenceIndex, sequence] of normalizedSequences.entries()) {
    for (let position = start; position <= end; position += 1) {
      if ((++checkpoint & 16383) === 0) yield;
      const base = (sequence.sequence[position - 1] ?? "").toUpperCase();
      if (!isGap(base)) {
        baseCounts[base] = (baseCounts[base] ?? 0) + 1;
        const canonical = canonicalMetricBase(base, alphabet);
        if (canonical) {
          canonicalBases += 1;
          if (canonical === "G" || canonical === "C") {
            gcBases += 1;
          }
        }
      }

      if (!reference || sequenceIndex === referenceIndex) {
        continue;
      }
      const referenceBase = normalizedReference?.[position - 1] ?? "";
      const difference = classifyDifference(base, referenceBase, alphabet);
      if (difference === "insertion") {
        insertionCount += 1;
      } else if (difference === "deletion") {
        deletionCount += 1;
      } else if (difference === "compatibleAmbiguity") {
        compatibleAmbiguityCount += 1;
      } else if (difference === "unknown") {
        unknownComparisonCount += 1;
      } else if (difference === "substitution") {
        substitutionCount += 1;
        if (alphabet === "protein") {
          if (canonicalMetricBase(base, alphabet) && canonicalMetricBase(referenceBase, alphabet)) comparableCanonicalCount++;
          else unclassifiedSubstitutionCount++;
          continue;
        }
        const baseSet = nucleotidePossibilities(base);
        const referenceSet = nucleotidePossibilities(referenceBase);
        if (isCanonicalPossibilitySet(baseSet) && isCanonicalPossibilitySet(referenceSet)) {
          comparableCanonicalCount += 1;
          if (isTransition(base, referenceBase)) {
            transitionCount += 1;
          } else {
            transversionCount += 1;
          }
        } else {
          unclassifiedSubstitutionCount += 1;
        }
      } else if (difference === "match") {
        comparableCanonicalCount += 1;
      }
    }
  }

  const informativeColumns = rangeColumns.filter((column) =>
    column.hasInformativeBases
  );
  const averageAll = (value: (column: ColumnStats) => number) =>
    rangeColumns.reduce((sum, column) => sum + value(column), 0) /
    rangeColumns.length;
  const averageInformative = (value: (column: ColumnStats) => number) =>
    informativeColumns.length
      ? informativeColumns.reduce((sum, column) => sum + value(column), 0) /
        informativeColumns.length
      : 0;
  const scopedConsensus = consensusMode || consensus === undefined
    ? rangeColumns
        .map((column) =>
          consensusMode === "iupac" ? column.ambiguityConsensus : column.consensusBase
        )
        .join("")
    : consensus.slice(start - 1, end);

  return {
    length: rangeColumns.length,
    sequenceCount: sequences.length,
    informativeColumns: informativeColumns.length,
    averageConservation: averageInformative((column) => column.conservation ?? 0),
    averageGapFraction: averageAll((column) => column.gapFraction),
    averageCoverage: averageAll((column) => column.coverage),
    averageEntropy: averageInformative((column) => column.normalizedEntropy ?? 0),
    variableColumns: rangeColumns.filter((column) => column.variation > 0).length,
    gcFraction: alphabet !== "protein" && canonicalBases > 0 ? gcBases / canonicalBases : null,
    baseCounts,
    consensusSegment: scopedConsensus,
    substitutionCount,
    mismatchCount: substitutionCount,
    compatibleAmbiguityCount,
    unknownComparisonCount,
    unclassifiedSubstitutionCount,
    comparableCanonicalCount,
    insertionCount,
    deletionCount,
    transitionCount,
    transversionCount
  };
}

export function calculateMsaAnalysisStore(...args: Parameters<typeof calculateMsaAnalysisStoreCooperative>) { return drainTask(calculateMsaAnalysisStoreCooperative(...args)); }

export function calculateRowQcStats(...args: Parameters<typeof calculateRowQcStatsCooperative>) { return drainTask(calculateRowQcStatsCooperative(...args)); }

export function searchIupacMotifMatches(...args: Parameters<typeof searchIupacMotifMatchesCooperative>) { return drainTask(searchIupacMotifMatchesCooperative(...args)); }

export function calculateRangeStats(...args: Parameters<typeof calculateRangeStatsCooperative>) { return drainTask(calculateRangeStatsCooperative(...args)); }

const referenceMaps = new WeakMap<MSASequence, ReferenceCoordinateMap>();
export function cachedReferenceCoordinateMap(reference: MSASequence) {
  let map = referenceMaps.get(reference);
  if (!map) { map = buildReferenceCoordinateMap(reference.sequence); referenceMaps.set(reference, map); }
  return map;
}
