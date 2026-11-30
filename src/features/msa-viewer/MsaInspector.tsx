import { proteinText } from "../../lib/i18n/protein";
import { refinementText } from "../../lib/i18n/refinements";
import { BarChart3, Dna, MousePointer2 } from "lucide-react";
import { useLanguage } from "../../lib/i18n/useLanguage";
import type { MSASequence } from "../../lib/types/msa";
import { OverlayDialog } from "../../components/common/OverlayDialog";
import type {
  AnalysisScope,
  CellSelection,
  ColumnRange,
  ColumnStats,
  RangeStats
} from "./types";

function percent(value: number | null | undefined) {
  return value == null ? "—" : `${Math.round(value * 100)}%`;
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="border-b border-slate-100 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className="mt-1 break-words font-mono text-sm font-semibold text-slate-900">
        {value}
      </p>
    </div>
  );
}

export function MsaInspectorContent({
  alignmentPosition,
  base,
  columnStats,
  columnSummary,
  range,
  rangeError,
  rangeStats,
  reference,
  referencePosition,
  selection,
  selectionLabel,
  showReferenceContext = true,
  protein = false,
  analysisScope = "all",
  scopeRowCount, touchLayout = false, rangeSelectionMode = false, onToggleRangeSelection
}: {
  alignmentPosition: number | null;
  base: string;
  columnStats: ColumnStats | null;
  columnSummary: string;
  range: ColumnRange | null;
  rangeError?: string | null;
  rangeStats: RangeStats | null;
  reference: MSASequence | null;
  referencePosition: string | number | null;
  selection: CellSelection | null;
  selectionLabel?: string;
  showReferenceContext?: boolean;
  protein?: boolean;
  analysisScope?: AnalysisScope;
  scopeRowCount?: number;
  touchLayout?: boolean; rangeSelectionMode?: boolean; onToggleRangeSelection?: () => void;
}) {
  const { dictionary: d, locale } = useLanguage();
  const t = d.results.viewer.stageTwo;
  const science = d.results.viewer.scienceV2;
  const w = d.viewerWorkflow;

  return (
    <div className="msa-inspector space-y-3">
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-full bg-teal-50 px-2.5 py-1 font-semibold text-teal-800">
          {showReferenceContext
            ? scopeRowCount === undefined
              ? `${t.analysisScope}: ${t.analysisScopes[analysisScope]}`
              : science.scopeRows
                  .replace("{scope}", t.analysisScopes[analysisScope])
                  .replace("{count}", scopeRowCount.toLocaleString())
            : science.neutralTitle}
        </span>
      </div>
      {showReferenceContext && reference ? (
        <section className="border-b border-slate-200 pb-3">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <Dna className="h-3.5 w-3.5 text-teal-700" />
            {t.reference}
          </p>
          <p className="mt-2 truncate font-mono text-sm text-slate-900" title={reference?.id}>
            {reference?.id || t.noReference}
          </p>
        </section>
      ) : null}

      {selection && alignmentPosition ? (
        <>
          <section>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <MousePointer2 className="h-4 w-4 text-teal-700" />
              {d.results.viewer.selectedCell}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <Stat
                label={selection.rowKey.startsWith("track:") ? (locale === "zh" ? "统计轨道" : "Track") : d.results.viewer.selectedSequence}
                value={selectionLabel ?? selection.sequenceId ?? selection.rowKey}
              />
              <Stat label={t.alignmentPosition} value={alignmentPosition} />
              {showReferenceContext && reference ? (
                <Stat label={t.referencePosition} value={referencePosition ?? "—"} />
              ) : null}
              <Stat
                label={selection.rowKey.startsWith("track:") ? (protein ? proteinText[locale].dominantResidue : locale === "zh" ? "主碱基" : "Dominant base") : protein ? proteinText[locale].residue : d.results.viewer.selectedBase}
                value={base || d.results.viewer.emptyCell}
              />
            </div>
          </section>

          {showReferenceContext && columnStats ? (
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <BarChart3 className="h-4 w-4 text-teal-700" />
                {d.results.viewer.columnSummary}
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <Stat
                  label={d.results.viewer.columnConservation}
                  value={columnStats.hasInformativeBases === false ? "—" : percent(columnStats.conservation)}
                />
                <Stat label={d.results.viewer.columnGap} value={percent(columnStats.gapFraction)} />
                </div><details><summary>{w.moreMetrics}</summary><div className="grid grid-cols-2 gap-2">
                <Stat label={t.tracks.coverage} value={percent(columnStats.coverage)} />
                <Stat
                  label={w.entropyBits}
                  value={columnStats.hasInformativeBases === false ? "—" : `${(columnStats.entropyBits ?? columnStats.normalizedEntropy ?? columnStats.entropy ?? 0).toFixed(3)} bits`}
                />
                <Stat label={science.metrics.informativeCoverage} value={percent(columnStats.informativeCoverage)} />
                <Stat label={protein ? proteinText[locale].ambiguityFraction : science.metrics.ambiguityFraction} value={percent(columnStats.ambiguityFraction)} />
                {!protein && <Stat label={t.stats.gcContent} value={percent(columnStats.gcFraction)} />}
                <div className="col-span-2">
                  <Stat label={protein ? proteinText[locale].composition : t.stats.baseComposition} value={columnSummary || "—"} />
                </div>
              </div></details>
            </section>
          ) : null}
        </>
      ) : (
        <p className="py-3 text-sm leading-6 text-slate-600">
          {touchLayout ? (protein ? proteinText[locale].touchHint : refinementText[locale].touchHint) : d.results.viewer.noSelection}
          {touchLayout && onToggleRangeSelection && <button type="button" className="work-link block mt-2" onClick={onToggleRangeSelection}>{rangeSelectionMode ? refinementText[locale].browseMatrix : refinementText[locale].selectRegion}</button>}
        </p>
      )}

      {showReferenceContext && range && rangeStats ? (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">
            {d.results.viewer.selectedRange.replace(
              "{range}",
              range.start === range.end ? String(range.start) : `${range.start}-${range.end}`
            )}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <Stat label={d.results.viewer.rangeLength} value={rangeStats.length} />

            <Stat label={d.results.viewer.rangeConservation} value={percent(rangeStats.averageConservation)} />
            <Stat label={d.results.viewer.rangeGap} value={percent(rangeStats.averageGapFraction)} />
          </div><details><summary>{w.moreMetrics}</summary><div className="grid grid-cols-2 gap-2">
            {protein ? <Stat label={proteinText[locale].composition} value={Object.entries(rangeStats.baseCounts).sort((a,b) => b[1] - a[1]).map(([aa,n]) => `${aa}:${n}`).join("  ") || "—"} /> : <Stat label={t.stats.gcContent} value={percent(rangeStats.gcFraction)} />}
            <Stat label={t.stats.averageCoverage} value={percent(rangeStats.averageCoverage)} />
            <Stat label={t.stats.averageEntropy} value={rangeStats.averageEntropy.toFixed(3)} />
            {showReferenceContext && reference ? (
              <>
                <Stat label={t.stats.mismatches} value={rangeStats.substitutionCount ?? rangeStats.mismatchCount} />
                <Stat label={t.stats.insertions} value={rangeStats.insertionCount} />
                <Stat label={t.stats.deletions} value={rangeStats.deletionCount} />
                <Stat label={t.differences.compatibleAmbiguity} value={rangeStats.compatibleAmbiguityCount ?? 0} />
                <Stat label={science.metrics.unclassifiedSubstitutions} value={rangeStats.unclassifiedSubstitutionCount ?? 0} />
                <Stat label={science.metrics.unknownComparisons} value={rangeStats.unknownComparisonCount ?? 0} />
                <Stat
                  label={science.metrics.validComparisons}
                  value={
                    (rangeStats.comparableCanonicalCount ?? 0) +
                    (rangeStats.compatibleAmbiguityCount ?? 0) +
                    (rangeStats.unclassifiedSubstitutionCount ?? 0) +
                    rangeStats.insertionCount +
                    rangeStats.deletionCount
                  }
                />
                <Stat
                  label={science.metrics.differenceRate}
                  value={(() => {
                    const denominator =
                      (rangeStats.comparableCanonicalCount ?? 0) +
                      (rangeStats.compatibleAmbiguityCount ?? 0) +
                      (rangeStats.unclassifiedSubstitutionCount ?? 0) +
                      rangeStats.insertionCount +
                      rangeStats.deletionCount;
                    const differences =
                      (rangeStats.substitutionCount ?? rangeStats.mismatchCount) +
                      rangeStats.insertionCount +
                      rangeStats.deletionCount;
                    return denominator ? percent(differences / denominator) : "—";
                  })()}
                />
                {!protein && <Stat label={t.stats.transitions} value={rangeStats.transitionCount} />}
                {!protein && <Stat label={t.stats.transversions} value={rangeStats.transversionCount} />}
              </>
            ) : null}
          </div></details>
        </section>
      ) : null}
      {showReferenceContext && range && !rangeStats && rangeError ? (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
          {rangeError}
        </p>
      ) : null}
    </div>
  );
}

export function MsaInspector({
  docked = false,
  mobileOpen,
  onClose,
  ...contentProps
}: Parameters<typeof MsaInspectorContent>[0] & {
  docked?: boolean;
  mobileOpen: boolean;
  onClose: () => void;
}) {
  const { dictionary: d, locale } = useLanguage();
  const title = d.results.viewer.stageTwo.inspector;
  const content = <MsaInspectorContent {...contentProps} />;

  if (docked) {
    return (
      <div>
        {content}
      </div>
    );
  }

  return (
    <>
      <aside className="hidden xl:block" aria-label={title}>
        <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-auto rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm">
          <h2 className="mb-4 text-base font-semibold text-slate-950">{title}</h2>
          {content}
        </div>
      </aside>

      <OverlayDialog
        closeLabel={d.results.viewer.stageTwo.closeInspector}
        isOpen={mobileOpen}
        onClose={onClose}
        title={title}
        variant="bottom-sheet"
      >
        {content}
      </OverlayDialog>
    </>
  );
}
