import { useMemo, type ReactNode } from "react";
import { LanguageContext } from "./LanguageProvider";
import { useLanguage } from "./useLanguage";
import { proteinText } from "./protein";
import type { Dictionary, Locale } from "./dictionary";

// The matrix, its panels and the export renderers share the same labels.
function proteinDictionary(d: Dictionary, locale: Locale): Dictionary {
  const p = proteinText[locale];
  const viewer = d.results.viewer;
  const stage = viewer.stageTwo;
  return {
    ...d,
    viewerWorkflow: {
      ...d.viewerWorkflow, referenceHint: p.referenceHint, highlight: p.highlight, entropyMax: p.entropyFilter
    },
    results: {
      ...d.results,
      metrics: { ...d.results.metrics, averageEntropy: p.averageEntropy },
      viewer: {
        ...viewer,
        noSelection: p.noSelection,
        sort: { ...viewer.sort, ambiguity: p.ambiguityFraction },
        legendLabels: { ...viewer.legendLabels, dominant: p.dominantResidue, variant: p.variant },
        stageTwo: {
          ...stage,
          tracks: { ...stage.tracks, entropy: p.entropy },
          stats: { ...stage.stats, averageEntropy: p.averageEntropy },
          qcPanel: { ...stage.qcPanel, ambiguity: p.ambiguityFraction }
        },
        scienceV2: {
          ...viewer.scienceV2,
          metrics: { ...viewer.scienceV2.metrics, informativeCoverage: p.informativeCoverage }
        }
      }
    }
  };
}

export function ProteinViewerLanguage({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const language = useLanguage();
  const value = useMemo(() => enabled
    ? { ...language, dictionary: proteinDictionary(language.dictionary, language.locale) }
    : language, [enabled, language]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
