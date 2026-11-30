import type { DifferenceKind } from "./types";

// U (selenocysteine) and O (pyrrolysine) are individually identifiable residues.
export const AMINO_ACIDS = "ACDEFGHIKLMNPQRSTVWYOU";
export const PROTEIN_ENTROPY_MAX = Math.log2(AMINO_ACIDS.length);
export const PROTEIN_SYMBOLS = AMINO_ACIDS + "BZJX*";
export const PROTEIN_AMBIGUITY: Readonly<Record<string, string>> = { B: "DN", Z: "EQ", J: "IL" };
export const proteinPossibilities: Readonly<Record<string, string>> = {
  ...Object.fromEntries([...AMINO_ACIDS].map(letter => [letter, letter])),
  ...PROTEIN_AMBIGUITY,
  X: AMINO_ACIDS,
  "*": "*"
};

export function proteinTieConsensus(tied: string) {
  if (tied.length === 1) return tied;
  return Object.keys(PROTEIN_AMBIGUITY).find(key => PROTEIN_AMBIGUITY[key] === tied) ?? "X";
}

function compareSymbols(a: string, b: string): DifferenceKind {
  const gapA = !a || a === "-" || a === ".", gapB = !b || b === "-" || b === ".";
  if (a === "X" || b === "X" || a === "*" || b === "*") return "unknown";
  if (gapA || gapB) return gapA && gapB ? "empty" : gapA ? "deletion" : "insertion";
  const observed = proteinPossibilities[a], expected = proteinPossibilities[b];
  if (!observed || !expected) return "unknown";
  if (observed.length === 1 && observed === expected) return "match";
  return [...observed].some(letter => expected.includes(letter)) ? "compatibleAmbiguity" : "substitution";
}

const symbols = [...PROTEIN_SYMBOLS, "-", ".", ""];
const differences: Record<string, Record<string, DifferenceKind>> = Object.fromEntries(
  symbols.map(a => [a, Object.fromEntries(symbols.map(b => [b, compareSymbols(a, b)]))])
);

export function proteinDifference(left: string, right: string): DifferenceKind {
  return differences[left.toUpperCase()]?.[right.toUpperCase()] ?? "unknown";
}
