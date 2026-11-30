import { AMINO_ACIDS } from "./aminoAcids";
import { msaCellColorStyle } from "../msa-export/exportColors";
import type { ColumnStatsStoreV2 } from './types';
export const LOGO_COLORS = ['#19877d', '#438cc0', '#bb9038', '#ca7384'];
export const LOGO_DEFINITION = 'Canonical base count / total rows in analysis scope; gaps and ambiguous symbols retain denominator weight.';
export function frequencyLetters(store: ColumnStatsStoreV2, position: number, rna = false) {
  const index = position - 1;
  if (index < 0 || index >= store.length || !store.totalRows) return [];
  const symbols = store.aminoAcidCounts ? AMINO_ACIDS : rna ? "ACGU" : "ACGT";
  const counts = store.aminoAcidCounts ?? store.nucleotideCounts;
  return [...symbols].map((base, i) => ({
    base, count: counts[index * symbols.length + i], color: store.aminoAcidCounts ? msaCellColorStyle(base, "protein").text : LOGO_COLORS[i],
    frequency: counts[index * symbols.length + i] / store.totalRows
  })).filter(letter => letter.count > 0).sort((a, b) => a.count - b.count || a.base.localeCompare(b.base));
}
