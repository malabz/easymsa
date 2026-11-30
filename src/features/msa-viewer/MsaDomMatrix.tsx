import { conservationScaleRange } from "./conservationDisplay";
import { useVirtualizer, type VirtualItem } from "@tanstack/react-virtual";
import {
  EyeOff,
  Flag,
  Pin,
  PinOff,
  Square,
  SquareCheckBig
} from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject
} from "react";
import { useLanguage } from "../../lib/i18n/useLanguage";
import { refinementText } from "../../lib/i18n/refinements";
import { proteinText } from "../../lib/i18n/protein";
import type { MSASequence, SequenceAlphabet } from "../../lib/types/msa";
import { cn } from "../../lib/utils/cn";
import {
  msaCellColorClass,
  type MSAColorScheme
} from "../../components/results/MSAColorLegend";
import { cachedReferenceCoordinateMap, classifyDifference } from "./analysis";
import { rowKeyForSequence } from "./alignmentModel";
import { differenceColorClass } from "./differenceColors";
import { MsaRowMenu } from "./MsaRowMenu";
import { MsaCanvasMatrix } from "./MsaCanvasMatrix";
import { MsaColumnGuide } from "./MsaColumnGuide";
import { MsaFrequencyLogo } from "./MsaFrequencyLogo";
import { AXIS_HEIGHT, TRACK_HEIGHT, LOGO_HEIGHT, CONSENSUS_HEIGHT, frozenHeight } from "./viewerGeometry";
import { MsaStatisticTrack } from "./MsaStatisticTrack";
import {
  columnStatsAtPosition,
  filteredColumnPositionView,
  positionAt,
  visibleIndexAtOrAfter,
  visibleIndexOfPosition
} from "./columnStatsStore";
import type {
  CellSelection,
  ColumnPositionView,
  ColumnRange,
  ColumnStats,
  ColumnStatsStoreV2,
  MsaTrackId,
  MsaViewSettings
} from "./types";
import { markMsaPerformance, MSA_PERFORMANCE_MARKS } from "./performanceMarks";

const CONSENSUS_ROW_KEY = "easymsa:consensus";
const MemoStatisticTrack = memo(MsaStatisticTrack);
const MemoFrequencyLogo = memo(MsaFrequencyLogo);

/** Rendering strategy, not an input limit. Keep the keyboard grid for both. */
export function shouldUseCanvasMatrix(rows: number, columns: number, showCharacters: boolean) {
  // Scrolling cost follows the cells a screen can hold, not the alignment
  // size: one DOM node per base cannot keep up with fast scrolling once a
  // screen holds about a thousand cells, so only small alignments stay in DOM.
  const cellsOnScreen = Math.min(rows, 40) * Math.min(columns, 120);
  return !showCharacters || cellsOnScreen >= 1_000;
}

/**
 * Resolve a row's internal identity without treating its display header as a
 * unique key. originalIndex keeps the legacy fallback stable after sorting or
 * filtering while adapters migrate to explicit rowKey values.
 */
export function matrixSequenceRowKey(sequence: MSASequence, index: number) {
  return rowKeyForSequence(sequence, sequence.originalIndex ?? index);
}

function selectionRowKey(selection: CellSelection | null) {
  return selection?.rowKey ?? null;
}

function rowSelection(rowKey: string, position: number): CellSelection {
  return { rowKey, position };
}

export function matrixNavigationDelta({
  key,
  pageRows,
  visibleColumnCount
}: {
  key: string;
  pageRows: number;
  visibleColumnCount: number;
}) {
  if (key === "ArrowLeft") return { row: 0, column: -1 };
  if (key === "ArrowRight") return { row: 0, column: 1 };
  if (key === "ArrowUp") return { row: -1, column: 0 };
  if (key === "ArrowDown") return { row: 1, column: 0 };
  if (key === "Home") return { row: 0, column: -visibleColumnCount };
  if (key === "End") return { row: 0, column: visibleColumnCount };
  if (key === "PageUp") return { row: -Math.max(1, pageRows), column: 0 };
  if (key === "PageDown") return { row: Math.max(1, pageRows), column: 0 };
  return null;
}

export function domPointerColumnPosition({
  clientX,
  containerLeft,
  pitch,
  visiblePositions
}: {
  clientX: number;
  containerLeft: number;
  pitch: number;
  visiblePositions: number[];
}) {
  if (!visiblePositions.length || pitch <= 0) {
    return null;
  }
  const index = Math.min(
    visiblePositions.length - 1,
    Math.max(0, Math.floor((clientX - containerLeft) / pitch))
  );
  return visiblePositions[index] ?? null;
}

function pointerColumnPositionFromView({
  clientX,
  containerLeft,
  pitch,
  positionView
}: {
  clientX: number;
  containerLeft: number;
  pitch: number;
  positionView: ColumnPositionView;
}) {
  if (positionView.length === 0 || pitch <= 0) return null;
  const index = Math.min(
    positionView.length - 1,
    Math.max(0, Math.floor((clientX - containerLeft) / pitch))
  );
  return positionAt(positionView, index) ?? null;
}

type RenderColumn = {
  virtualColumn: Pick<VirtualItem, "index" | "start">;
  position: number;
  stats: ColumnStats | null;
};

/**
 * Columns render in fixed blocks that keep their identity while in view, so a
 * scroll step only mounts the block entering the viewport instead of
 * re-rendering every visible cell of every row.
 */
const COLUMN_BLOCK = 32;

type SelectionBand = { left: number; width: number };


function useCoarsePointer() {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(any-pointer: coarse)").matches
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia("(any-pointer: coarse)");
    const update = () => setMatches(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  return matches;
}

/** Exact lookup for sorted alignment positions without a linear indexOf scan. */
export function sortedPositionIndex(values: number[], target: number) {
  let low = 0;
  let high = values.length - 1;
  while (low <= high) {
    const middle = low + Math.floor((high - low) / 2);
    const value = values[middle];
    if (value === target) {
      return middle;
    }
    if (value < target) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return -1;
}

const SequenceCellBlock = memo(function SequenceCellBlock({
  colorScheme,
  alphabet,
  differenceMode,
  dragAnchorRef,
  dragMovedRef,
  focusGrid,
  motifPositions,
  onRangeSelect,
  onSelect,
  positionView,
  columns,
  rangeEnd,
  rangeSelectionMode,
  rangeStart,
  reference,
  rowSelected,
  selectedPosition,
  sequence,
  sequenceRowKey,
  settings
}: {
  colorScheme: MSAColorScheme;
  alphabet?: SequenceAlphabet;
  differenceMode: boolean;
  dragAnchorRef: { current: { rowKey: string; position: number } | null };
  dragMovedRef: { current: boolean };
  focusGrid: () => void;
  motifPositions?: Set<number>;
  onRangeSelect: (rowKey: string, start: number, end: number) => void;
  onSelect: (selection: CellSelection, extendRange?: boolean) => void;
  positionView: ColumnPositionView;
  columns: RenderColumn[];
  rangeEnd: number | null;
  rangeSelectionMode: boolean;
  rangeStart: number | null;
  reference: MSASequence | null;
  rowSelected: boolean;
  selectedPosition: number | null;
  sequence: MSASequence;
  sequenceRowKey: string;
  settings: MsaViewSettings;
}) {
  const { dictionary: d, locale } = useLanguage();
  return (
    <>
      {columns.map(({ virtualColumn, position, stats }) => {
        const missingTail = position > sequence.sequence.length;
        const base = sequence.sequence[position - 1] ?? "";
        const referenceBase = reference?.sequence[position - 1] ?? "";
        const selectedCell = rowSelected && selectedPosition === position;
        const inSelectedRange = rangeStart !== null && rangeEnd !== null &&
          position >= rangeStart && position <= rangeEnd;
        const motifHit = motifPositions?.has(position) ?? false;
        const consensusTie = sequenceRowKey === CONSENSUS_ROW_KEY &&
          stats?.majorityTie === true;
        const colorClass = differenceMode && reference
          ? differenceColorClass(classifyDifference(base, referenceBase, alphabet))
          : msaCellColorClass(base, colorScheme, stats ?? undefined);

        return (
          <button
            aria-colindex={virtualColumn.index + 2}
            aria-label={`${sequence.id}; ${d.results.viewer.position} ${position}; ${missingTail ? d.results.viewer.scienceV2.neutralReasons.rawUnequal : base || d.results.viewer.emptyCell}${consensusTie ? `; ${alphabet === "protein" ? proteinText[locale].consensusTie : d.results.viewer.stageTwo.consensusTie}` : ""}`}
            aria-selected={selectedCell || inSelectedRange}
            className={cn(
              "absolute left-0 top-0 inline-flex items-center justify-center font-mono font-semibold outline-none",
              settings.showCharacters ? "rounded-none border-0" : "border-0",
              consensusTie ? "border-dashed border-slate-700" : "",
              missingTail ? "border-slate-200 bg-slate-50 text-transparent" : colorClass,
              settings.showCharacters ? "" : "text-transparent",
              // Row, column and range highlights are drawn as continuous bands
              // over the row; cells only mark themselves.
              selectedCell
                ? "ring-2 ring-inset ring-teal-700"
                : motifHit
                  ? "ring-2 ring-inset ring-amber-500"
                  : "hover:ring-1 hover:ring-inset hover:ring-slate-500"
            )}
            data-msa-cell="true"
            data-msa-position={position}
            data-msa-row-key={sequenceRowKey}
            data-msa-sequence-cell="true"
            key={`${sequenceRowKey}:${position}`}
            onClick={(event) => {
              if (dragMovedRef.current) {
                dragMovedRef.current = false;
                return;
              }
              focusGrid();
              onSelect(rowSelection(sequenceRowKey, position), event.shiftKey);
            }}
            onPointerDown={(event) => {
              dragMovedRef.current = false;
              if (event.pointerType === "touch" && !rangeSelectionMode) {
                dragAnchorRef.current = null;
                return;
              }
              dragAnchorRef.current = { rowKey: sequenceRowKey, position };
              if (event.pointerType !== "touch") {
                event.preventDefault();
                focusGrid();
              }
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event: ReactPointerEvent<HTMLButtonElement>) => {
              const anchor = dragAnchorRef.current;
              if (
                !anchor ||
                (event.pointerType === "touch" && !rangeSelectionMode) ||
                event.buttons !== 1 ||
                !event.currentTarget.hasPointerCapture(event.pointerId)
              ) {
                return;
              }
              const container = event.currentTarget.parentElement;
              if (!container) {
                return;
              }
              const currentPosition = pointerColumnPositionFromView({
                clientX: event.clientX,
                containerLeft: container.getBoundingClientRect().left,
                pitch: settings.cellWidth + settings.cellGap,
                positionView
              });
              if (currentPosition === null || anchor.position === currentPosition) {
                return;
              }
              if (anchor.position !== currentPosition) {
                dragMovedRef.current = true;
              }
              onRangeSelect(
                anchor.rowKey,
                Math.min(anchor.position, currentPosition),
                Math.max(anchor.position, currentPosition)
              );
            }}
            onPointerUp={(event) => {
              dragAnchorRef.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }}
            onPointerCancel={() => {
              dragAnchorRef.current = null;
              dragMovedRef.current = false;
            }}
            role="gridcell"
            style={{
              backgroundImage: missingTail
                ? "repeating-linear-gradient(135deg, transparent 0 3px, rgba(148,163,184,.22) 3px 4px)"
                : undefined,
              fontSize: settings.fontSize,
              height: settings.cellHeight,
              transform: `translateX(${virtualColumn.start}px)`,
              width: settings.cellWidth
            }}
            type="button"
            tabIndex={-1}
          >
            {settings.showCharacters ? base : ""}
          </button>
        );
      })}
    </>
  );
});

const SequenceCells = memo(function SequenceCells({
  bandHeight,
  columnBand,
  columnBlocks,
  rangeBand,
  selectedRange,
  selection,
  sequenceRowKey,
  settings,
  totalWidth,
  ...blockProps
}: Omit<
  Parameters<typeof SequenceCellBlock>[0],
  "columns" | "rangeEnd" | "rangeStart" | "rowSelected" | "selectedPosition"
> & {
  bandHeight: number;
  columnBand: SelectionBand | null;
  columnBlocks: RenderColumn[][];
  rangeBand: SelectionBand | null;
  selectedRange: ColumnRange | null;
  selection: CellSelection | null;
  totalWidth: number;
}) {
  const rowSelected = selectionRowKey(selection) === sequenceRowKey;
  // Bands span the full row pitch so neighbouring rows join into one stripe.
  const bandTop = (settings.cellHeight - bandHeight) / 2;
  return (
    <div className="relative shrink-0" style={{ height: settings.cellHeight, width: totalWidth }}>
      {columnBlocks.map((columns) => {
        // Each block only sees the part of the selection that falls inside it,
        // so selecting or dragging a range leaves the other blocks untouched.
        const first = columns[0].position;
        const last = columns[columns.length - 1].position;
        const overlapsRange = selectedRange !== null &&
          selectedRange.start <= last && selectedRange.end >= first;
        const position = selection?.position;
        return (
          <SequenceCellBlock
            {...blockProps}
            columns={columns}
            key={columns[0].virtualColumn.index}
            rangeEnd={overlapsRange ? Math.min(last, selectedRange.end) : null}
            rangeStart={overlapsRange ? Math.max(first, selectedRange.start) : null}
            rowSelected={rowSelected}
            selectedPosition={position !== undefined && position >= first && position <= last ? position : null}
            sequenceRowKey={sequenceRowKey}
            settings={settings}
          />
        );
      })}
      {rangeBand ? (
        <span aria-hidden="true" className="msa-band msa-band-range"
          style={{ height: bandHeight, left: rangeBand.left, top: bandTop, width: rangeBand.width }} />
      ) : null}
      {columnBand ? (
        <span aria-hidden="true" className="msa-band msa-band-column"
          style={{ height: bandHeight, left: columnBand.left, top: bandTop, width: columnBand.width }} />
      ) : null}
      {rowSelected ? (
        <span aria-hidden="true" className="msa-band msa-band-row"
          style={{ height: bandHeight, left: 0, top: bandTop, width: totalWidth }} />
      ) : null}
    </div>
  );
});

const CoordinateRuler = memo(function CoordinateRuler({
  alignmentLength,
  coordinateMode,
  renderColumns,
  reference,
  selectedRange,
  settings,
  totalWidth,
}: {
  alignmentLength: number;
  coordinateMode: "alignment" | "reference";
  renderColumns: RenderColumn[];
  reference: MSASequence | null;
  selectedRange: ColumnRange | null;
  settings: MsaViewSettings;
  totalWidth: number;
}) {
  const referenceMap = useMemo(
    () => (reference ? cachedReferenceCoordinateMap(reference) : null),
    [reference]
  );
  return (
    <div className="relative shrink-0" style={{ height: settings.cellHeight, width: totalWidth }}>
      {renderColumns.map(({ virtualColumn, position }) => {
        const referenceCoordinate = coordinateMode === "reference" && referenceMap
          ? referenceMap.alignmentToReferenceCoordinate[position - 1] ?? null
          : null;
        const coordinate = referenceCoordinate?.kind === "base"
          ? referenceCoordinate.position
          : coordinateMode === "alignment"
            ? position
            : null;
        const coordinateLabel = referenceCoordinate?.label ?? String(position);
        const lastCoordinate = coordinateMode === "reference" && referenceMap
          ? referenceMap.referenceLength
          : alignmentLength;
        const showMarker = referenceCoordinate?.kind === "insertion" || (
          coordinate !== null && (
            coordinate === 1 ||
            coordinate === lastCoordinate ||
            coordinate % settings.markerEvery === 0
          )
        );
        const inRange = selectedRange
          ? position >= selectedRange.start && position <= selectedRange.end
          : false;
        return (
          <span
            className={cn(
              "absolute left-0 top-0 inline-flex items-center justify-center border-b border-slate-200 font-mono text-[10px]",
              inRange ? "bg-teal-50" : "",
              showMarker ? "text-slate-700" : "text-transparent"
            )}
            key={position}
            style={{
              fontSize: Math.max(9, settings.fontSize - 2),
              height: settings.cellHeight,
              transform: `translateX(${virtualColumn.start}px)`,
              width: settings.cellWidth
            }}
          >
            {showMarker ? coordinateLabel : "."}
          </span>
        );
      })}
    </div>
  );
});

const LABEL_WIDTH_MIN = 104;
const LABEL_WIDTH_MAX = 360;

function clampLabelWidth(width: number) {
  return Math.round(Math.min(LABEL_WIDTH_MAX, Math.max(LABEL_WIDTH_MIN, width)));
}

/** Drag handle on the name column: drag to resize, double-click to fit the longest name. */
function LabelResizer({
  labelWidth,
  locale,
  onChange,
  scrollRef,
  sequences
}: {
  labelWidth: number;
  locale: string;
  onChange: (labelWidth: number) => void;
  scrollRef: RefObject<HTMLDivElement>;
  sequences: MSASequence[];
}) {
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  const frame = useRef(0);
  const pending = useRef(labelWidth);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const schedule = (width: number) => {
    pending.current = clampLabelWidth(width);
    if (!frame.current) {
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        onChange(pending.current);
      });
    }
  };
  const fitNames = () => {
    // Everything in a row header except the name keeps its size, so the fitted
    // width is that fixed part plus the widest name in the header font.
    const name = scrollRef.current?.querySelector<HTMLElement>("[data-msa-row-name]");
    const header = name?.parentElement;
    const context = document.createElement("canvas").getContext("2d");
    if (!name || !header || !context) return;
    context.font = getComputedStyle(name).font;
    let widest = 0;
    for (const sequence of sequences) widest = Math.max(widest, context.measureText(sequence.id).width);
    const fixed = header.getBoundingClientRect().width - name.getBoundingClientRect().width;
    onChange(clampLabelWidth(fixed + Math.ceil(widest) + 6));
  };
  const zh = locale === "zh";
  return (
    // Pointer-only shortcut; the settings panel has the accessible width slider.
    <span
      aria-hidden="true"
      className="msa-label-resizer"
      onDoubleClick={fitNames}
      onLostPointerCapture={() => { drag.current = null; }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        drag.current = { pointerId: event.pointerId, x: event.clientX, width: labelWidth };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const active = drag.current;
        if (active?.pointerId === event.pointerId) schedule(active.width + event.clientX - active.x);
      }}
      onPointerUp={() => { drag.current = null; }}
      title={zh ? "拖动调整名称列宽度，双击按最长名称自适应" : "Drag to resize the name column; double-click to fit the longest name"}
    />
  );
}

export type MsaDomMatrixMetrics = {
  columnContentWidth: number;
  matrixWidth: number;
};

export function MsaDomMatrix({
  activeTracks,
  alignmentLength,
  analysisRowKeys,
  colorScheme,
  alphabet,
  consensus,
  coordinateMode,
  differenceMode,
  motifPositionMap,
  onHideSequence,
  onLabelWidthChange,
  onNavigate,
  onPinSequence,
  onRangeSelect,
  onSelect,
  onSelectSequence,
  onSetReference,
  onZoomGesture,
  pinnedSequenceIds,
  rangeSelectionMode = false,
  reference,
  referenceActionsEnabled = true,
  scrollRef,
  selectedRange,
  selectedSequenceIds,
  selection,
  sequences,
  showConsensus = true,
  showLogo = false,
  rna = false,
  motifColumnHitCounts = null,
  onMotifColumnSelect,
  settings,
  stats,
  visiblePositions
}: {
  activeTracks: MsaTrackId[];
  alignmentLength: number;
  analysisRowKeys?: ReadonlySet<string>;
  colorScheme: MSAColorScheme;
  alphabet?: SequenceAlphabet;
  consensus: string;
  coordinateMode: "alignment" | "reference";
  differenceMode: boolean;
  motifPositionMap: Map<string, Set<number>>;
  onHideSequence: (rowKey: string) => void;
  onNavigate: (deltaRow: number, deltaColumn: number, extendRange: boolean) => void;
  onPinSequence: (rowKey: string) => void;
  onRangeSelect: (rowKey: string, start: number, end: number) => void;
  onSelect: (selection: CellSelection, extendRange?: boolean) => void;
  onSelectSequence: (rowKey: string) => void;
  onSetReference: (rowKey: string) => void;
  onLabelWidthChange?: (labelWidth: number) => void;
  onZoomGesture?: (scaleFactor: number) => void;
  pinnedSequenceIds: Set<string>;
  rangeSelectionMode?: boolean;
  reference: MSASequence | null;
  referenceActionsEnabled?: boolean;
  scrollRef: RefObject<HTMLDivElement>;
  selectedRange: ColumnRange | null;
  selectedSequenceIds: Set<string>;
  selection: CellSelection | null;
  sequences: MSASequence[];
  showConsensus?: boolean;
  showLogo?: boolean;
  rna?: boolean;
  motifColumnHitCounts?: Uint32Array | null;
  onMotifColumnSelect?: (position:number)=>void;
  settings: MsaViewSettings;
  stats: ColumnStatsStoreV2 | ColumnStats[] | null;
  visiblePositions: ColumnPositionView | number[];
}) {
  const { dictionary: d, locale } = useLanguage();
  const coarsePointer = useCoarsePointer();
  const canvasMatrix = shouldUseCanvasMatrix(sequences.length, alignmentLength, settings.showCharacters);
  const maxMotifCount = useMemo(()=>motifColumnHitCounts?.reduce((m,n)=>Math.max(m,n),1)??1,[motifColumnHitCounts]);
  const [globalRowMenuPosition, setGlobalRowMenuPosition] = useState<{ left: number; top: number } | null>(null);
  const reactGridId = useId();
  const gridId = `msa-grid-${reactGridId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useEffect(() => {
    markMsaPerformance(MSA_PERFORMANCE_MARKS.matrixMounted);
    let firstFrame = 0;
    let secondFrame = 0;
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (cancelled) return;
      firstFrame = window.requestAnimationFrame(() => {
        secondFrame = window.requestAnimationFrame(() => {
          if (!cancelled && scrollRef.current?.tabIndex === 0) {
            markMsaPerformance(MSA_PERFORMANCE_MARKS.viewerInteractive);
          }
        });
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [gridId, scrollRef]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragAnchorRef = useRef<{ rowKey: string; position: number } | null>(null);
  const dragMovedRef = useRef(false);
  const touchPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistanceRef = useRef<number | null>(null);
  const positionView = useMemo(
    () => Array.isArray(visiblePositions)
      ? filteredColumnPositionView(visiblePositions)
      : visiblePositions,
    [visiblePositions]
  );
  const pitch = settings.cellWidth + settings.cellGap;
  const columnVirtualizer = useVirtualizer({
    count: positionView.length,
    estimateSize: () => pitch,
    getScrollElement: () => scrollRef.current,
    horizontal: true,
    // Both axes observe the same scroll event. Let React batch their updates;
    // flushing one axis immediately forces layout before the other reads it.
    useFlushSync: false,
    overscan: 4
  });
  const rowVirtualizer = useVirtualizer({
    count: sequences.length,
    // All rows have this fixed height; observing every virtual row adds layout
    // work on scroll and cannot provide a more accurate measurement.
    estimateSize: () => settings.rowHeight,
    useFlushSync: false,
    getScrollElement: () => scrollRef.current,
    overscan: 4
  });
  useEffect(() => {
    // Coarse-pointer and zoom changes must invalidate cached column sizes.
    columnVirtualizer.measure();
  }, [columnVirtualizer, pitch]);
  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowVirtualizer, settings.rowHeight]);
  const virtualColumns = columnVirtualizer.getVirtualItems();
  const virtualRows = rowVirtualizer.getVirtualItems();
  const columnContentWidth = columnVirtualizer.getTotalSize();
  const matrixWidth = settings.labelWidth + 24 + columnContentWidth;
  const firstBlock = Math.floor((virtualColumns[0]?.index ?? 0) / COLUMN_BLOCK);
  const lastBlock = Math.floor((virtualColumns[virtualColumns.length - 1]?.index ?? -1) / COLUMN_BLOCK);
  const blockCache = useMemo(
    () => new Map<number, RenderColumn[]>(),
    [pitch, positionView, stats]
  );
  const columnBlocks = useMemo(() => {
    const blocks: RenderColumn[][] = [];
    for (let block = firstBlock; block <= lastBlock; block += 1) {
      let columns = blockCache.get(block);
      if (!columns) {
        columns = [];
        const end = Math.min(positionView.length, (block + 1) * COLUMN_BLOCK);
        for (let index = block * COLUMN_BLOCK; index < end; index += 1) {
          const position = positionAt(positionView, index);
          if (position === undefined) continue;
          const column = Array.isArray(stats)
            ? stats[position - 1] ?? null
            : stats
              ? columnStatsAtPosition(stats, position)
              : null;
          columns.push({ virtualColumn: { index, start: index * pitch }, position, stats: column });
        }
        blockCache.set(block, columns);
        // Retain nearby blocks, not every column ever visited in a long MSA.
        while (blockCache.size > 64) blockCache.delete(blockCache.keys().next().value!);
      }
      if (columns.length > 0) blocks.push(columns);
    }
    return blocks;
  }, [blockCache, firstBlock, lastBlock, pitch, positionView, stats]);
  const renderColumns = useMemo(() => columnBlocks.flat(), [columnBlocks]);
  const rangeBand = useMemo<SelectionBand | null>(() => {
    if (!selectedRange) return null;
    const first = visibleIndexAtOrAfter(positionView, selectedRange.start);
    const last = visibleIndexAtOrAfter(positionView, selectedRange.end + 1) - 1;
    return first <= last
      ? { left: first * pitch - 1, width: (last - first) * pitch + settings.cellWidth + 2 }
      : null;
  }, [pitch, positionView, selectedRange, settings.cellWidth]);
  const selectedColumnIndex = selection ? visibleIndexOfPosition(positionView, selection.position) : -1;
  const columnBand = useMemo<SelectionBand | null>(
    () => selectedColumnIndex >= 0
      ? { left: selectedColumnIndex * pitch - 1, width: settings.cellWidth + 2 }
      : null,
    [pitch, selectedColumnIndex, settings.cellWidth]
  );
  // Stable props let the memoized header rows skip renders between block changes.
  const axisSettings = useMemo(() => ({ ...settings, cellHeight: AXIS_HEIGHT }), [settings]);
  const trackSettings = useMemo(() => ({ ...settings, cellHeight: 22 }), [settings]);
  const consensusSettings = useMemo(() => ({ ...settings, cellHeight: CONSENSUS_HEIGHT }), [settings]);
  const headerHeight = frozenHeight(activeTracks.length, showLogo, showConsensus, Boolean(motifColumnHitCounts));
  const sequenceRows = useMemo(
    () =>
      sequences.map((sequence, index) => ({
        sequence,
        rowKey: matrixSequenceRowKey(sequence, index)
      })),
    [sequences]
  );
  const consensusSequence = useMemo(() => ({
    id: d.results.viewer.consensus,
    originalIndex: sequenceRows.length,
    rowKey: CONSENSUS_ROW_KEY,
    sequence: consensus
  }), [consensus, d.results.viewer.consensus, sequenceRows.length]);
  const sequenceRowIndexByKey = useMemo(
    () => new Map(sequenceRows.map((row, index) => [row.rowKey, index])),
    [sequenceRows]
  );
  const sequenceRowKeyByObject = useMemo(
    () => new Map(sequenceRows.map((row) => [row.sequence, row.rowKey])),
    [sequenceRows]
  );
  const referenceRowKey = reference
    ? sequenceRowKeyByObject.get(reference) ??
      matrixSequenceRowKey(reference, reference.originalIndex ?? 0)
    : null;
  const selectedRowKey = selectionRowKey(selection);
  const activeSequenceRowIndex = selection
    ? sequenceRowIndexByKey.get(selectedRowKey ?? "") ?? -1
    : -1;
  const activeSequenceRow = activeSequenceRowIndex >= 0
    ? sequenceRows[activeSequenceRowIndex]
    : null;

  useLayoutEffect(() => {
    const viewport = scrollRef.current;
    if ((settings.showCharacters && !coarsePointer) || activeSequenceRowIndex < 0 || !viewport) {
      setGlobalRowMenuPosition(null);
      return;
    }

    const positionMenu = () => {
      const rowTop = headerHeight + activeSequenceRowIndex * settings.rowHeight - viewport.scrollTop;
      const visibleBottom = viewport.clientHeight - 16;
      if (
        rowTop + settings.rowHeight <= headerHeight ||
        rowTop >= visibleBottom ||
        visibleBottom - headerHeight < 48
      ) {
        setGlobalRowMenuPosition(null);
        return;
      }
      setGlobalRowMenuPosition({
        left: Math.max(8, Math.min(settings.labelWidth - 48, viewport.clientWidth - 52)),
        top: Math.max(headerHeight + 4, Math.min(rowTop, visibleBottom - 44))
      });
    };

    positionMenu();
    viewport.addEventListener("scroll", positionMenu, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(positionMenu);
    observer?.observe(viewport);
    window.addEventListener("resize", positionMenu);
    return () => {
      viewport.removeEventListener("scroll", positionMenu);
      observer?.disconnect();
      window.removeEventListener("resize", positionMenu);
    };
  }, [activeSequenceRowIndex, coarsePointer, headerHeight, scrollRef, settings.labelWidth, settings.rowHeight, settings.showCharacters]);

  const activeBase = selection && activeSequenceRow
    ? activeSequenceRow.sequence.sequence[selection.position - 1] ?? ""
    : selection && selectedRowKey === CONSENSUS_ROW_KEY
      ? consensus[selection.position - 1] ?? ""
      : "";
  const activeLabel = selection
    ? activeSequenceRow
      ? `${activeSequenceRow.sequence.id}; ${d.results.viewer.position} ${selection.position}; ${activeBase || d.results.viewer.emptyCell}`
      : `${selectedRowKey ?? "row"}; ${d.results.viewer.position} ${selection.position}`
    : "";
  const activeTrackIndexById = useMemo(
    () => new Map(activeTracks.map((track, index) => [track, index])),
    [activeTracks]
  );
  const activeTrackIndex = selectedRowKey?.startsWith("track:")
    ? activeTrackIndexById.get(
        selectedRowKey.slice("track:".length) as MsaTrackId
      ) ?? -1
    : -1;
  const activeRowIndex = activeSequenceRowIndex >= 0
    ? activeTracks.length + (showLogo?1:0)+(motifColumnHitCounts?1:0)+(showConsensus?1:0)+activeSequenceRowIndex + 1
    : activeTrackIndex >= 0
      ? activeTrackIndex + 1
      : selectedRowKey === CONSENSUS_ROW_KEY
        ? activeTracks.length + (showLogo?1:0)+(motifColumnHitCounts?1:0)+1
        : undefined;
  const activeColumnOffset = selection
    ? visibleIndexOfPosition(positionView, selection.position)
    : -1;
  const activeColumnIndex = activeColumnOffset >= 0
    ? activeColumnOffset + 2
    : undefined;
  const activeDescendantId = selection && activeRowIndex !== undefined && activeColumnIndex !== undefined
    ? `${gridId}-active-${selection.position}-${activeSequenceRowIndex}`
    : undefined;

  useEffect(() => {
    const clearDrag = () => {
      dragAnchorRef.current = null;
    };
    window.addEventListener("pointerup", clearDrag);
    return () => window.removeEventListener("pointerup", clearDrag);
  }, []);

  const callbacks = useRef({ onSelect, onRangeSelect });
  useLayoutEffect(() => { callbacks.current = { onSelect, onRangeSelect }; }, [onSelect, onRangeSelect]);
  const selectCell = useCallback((...args: Parameters<typeof onSelect>) => callbacks.current.onSelect(...args), []);
  const selectRange = useCallback((...args: Parameters<typeof onRangeSelect>) => callbacks.current.onRangeSelect(...args), []);
  const focusGrid = useCallback(() => {
    scrollRef.current?.focus({ preventScroll: true });
  }, [scrollRef]);

  function handleMatrixKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target !== event.currentTarget && target.dataset.msaCell !== "true") {
      return;
    }
    const pageRows = Math.max(
      1,
      Math.floor(
        Math.max(settings.rowHeight, event.currentTarget.clientHeight - headerHeight) /
          settings.rowHeight
      )
    );
    const delta = matrixNavigationDelta({
      key: event.key,
      pageRows,
      visibleColumnCount: positionView.length
    });
    if (delta) {
      event.preventDefault();
      onNavigate(delta.row, delta.column, event.shiftKey);
      return;
    }
    const activeRowKey = activeSequenceRow?.rowKey;
    if (!activeRowKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const shortcut = event.key.toLocaleLowerCase();
    if (shortcut === " ") {
      event.preventDefault();
      onSelectSequence(activeRowKey);
    } else if (shortcut === "p" && activeRowKey !== referenceRowKey) {
      event.preventDefault();
      onPinSequence(activeRowKey);
    } else if (shortcut === "r" && referenceActionsEnabled) {
      event.preventDefault();
      onSetReference(activeRowKey);
    } else if (shortcut === "h" && activeRowKey !== referenceRowKey) {
      event.preventDefault();
      onHideSequence(activeRowKey);
    }
  }

  function updatePinch(pointerId: number, x: number, y: number) {
    touchPointsRef.current.set(pointerId, { x, y });
    const points = Array.from(touchPointsRef.current.values());
    if (points.length !== 2) return;
    const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    const previous = pinchDistanceRef.current;
    if (previous && distance > 0) {
      const factor = distance / previous;
      if (factor >= 1.08 || factor <= 0.92) {
        onZoomGesture?.(factor);
        pinchDistanceRef.current = distance;
      }
    } else {
      pinchDistanceRef.current = distance;
    }
  }

  function releaseTouch(pointerId: number) {
    touchPointsRef.current.delete(pointerId);
    if (touchPointsRef.current.size < 2) pinchDistanceRef.current = null;
  }

  return (
    <div
      className="relative h-full min-h-0 overflow-hidden"
      ref={viewportRef}
        onPointerCancelCapture={(event) => releaseTouch(event.pointerId)}
        onPointerDownCapture={(event) => {
          if (event.pointerType === "touch") updatePinch(event.pointerId, event.clientX, event.clientY);
        }}
        onPointerMoveCapture={(event) => {
          if (event.pointerType === "touch" && touchPointsRef.current.has(event.pointerId)) {
            updatePinch(event.pointerId, event.clientX, event.clientY);
          }
        }}
        onPointerUpCapture={(event) => releaseTouch(event.pointerId)}
    >
      <p className="sr-only" id={`${gridId}-shortcut-help`}>
        {coarsePointer ? (alphabet === "protein" ? proteinText[locale].touchHint : refinementText[locale].touchHint) : d.results.viewer.stageTwo.shortcutHint}
      </p>
      <div
        aria-activedescendant={activeDescendantId}
        aria-colcount={positionView.length + 1}
        aria-describedby={`${gridId}-shortcut-help`}
        aria-keyshortcuts="Space P R H"
        aria-label={d.results.viewer.matrixNavigation}
        aria-rowcount={sequenceRows.length + activeTracks.length + (showConsensus ? 1 : 0)+(showLogo?1:0)+(motifColumnHitCounts?1:0)}
        className="h-full min-h-0 overflow-auto outline-none focus:ring-2 focus:ring-inset focus:ring-teal-100"
        data-msa-scroll-viewport="true"
        id={gridId}
        onKeyDown={handleMatrixKeyDown}
        ref={scrollRef}
        role="grid"
        style={{ touchAction: rangeSelectionMode ? "none" : "pan-x pan-y" }}
        tabIndex={0}
      >
        {activeDescendantId ? (
          <span
            aria-rowindex={activeRowIndex}
            className="sr-only"
            role="row"
          >
            <span
              aria-colindex={activeColumnIndex}
              id={activeDescendantId}
              role="gridcell"
            >
              {activeLabel}
            </span>
          </span>
        ) : null}
        <div style={{ minWidth: "100%", width: matrixWidth }}>
          <div className="sticky top-0 z-30 bg-white" data-msa-frozen-tracks="true">
          <div
            className="sticky top-0 z-30 grid border-b border-slate-200 bg-slate-50/95"
            style={{ gridTemplateColumns: `${settings.labelWidth}px 1fr`,height:AXIS_HEIGHT }}
          >
            <div
              className="sticky left-0 z-20 flex items-center border-r border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-500"
              style={{ height: AXIS_HEIGHT }}
            >
              {coordinateMode === "reference" && reference
                ? d.results.viewer.stageTwo.referencePosition
                : d.results.viewer.position}
              {onLabelWidthChange ? (
                <LabelResizer
                  labelWidth={settings.labelWidth}
                  locale={locale}
                  onChange={onLabelWidthChange}
                  scrollRef={scrollRef}
                  sequences={sequences}
                />
              ) : null}
            </div>
            <div className="flex items-center px-3">
              <CoordinateRuler
                alignmentLength={alignmentLength}
                coordinateMode={coordinateMode}
                renderColumns={renderColumns}
                reference={reference}
                selectedRange={selectedRange}
                settings={axisSettings}
                totalWidth={columnContentWidth}
              />
            </div>
          </div>

          {activeTracks.map((track, trackIndex) => (
            <div
              aria-rowindex={trackIndex + 1}
              className="sticky z-20 grid border-b border-slate-200 bg-white"
              key={track}
              role="row"
              style={{
                gridTemplateColumns: `${settings.labelWidth}px 1fr`,
                top: 0, height: TRACK_HEIGHT
              }}
            >
              <div
                className="sticky left-0 z-10 flex items-center border-r border-slate-200 bg-white px-3 text-xs font-medium text-slate-500"
                role="rowheader"
                style={{ height: TRACK_HEIGHT }}
              >
                <span className="min-w-0 flex-1 truncate">{d.results.viewer.stageTwo.tracks[track]}</span>
                {track === "conservation" && <span
                  className="ml-1 shrink-0 text-right text-[9px] leading-[11px] tabular-nums text-slate-500"
                  data-msa-conservation-axis
                  title={locale === "zh" ? `显示刻度 ${conservationScaleRange(settings.conservationScale ?? "high").label}` : `Display scale ${conservationScaleRange(settings.conservationScale ?? "high").label}`}
                >100%<br/>{settings.conservationScale === "full" ? "0%" : "80%"}</span>}
              </div>
              <div
                aria-colindex={2}
                className="flex items-center px-3"
                role="gridcell"
                style={{ height: TRACK_HEIGHT }}
              >
                <MemoStatisticTrack
                  renderColumns={renderColumns}
                  onSelect={selectCell}
                  selectedRange={selectedRange}
                  selection={selection}
                  settings={trackSettings}
                  totalWidth={columnContentWidth}
                  track={track}
                />
              </div>
            </div>
          ))}

          {showLogo && <div role="row" aria-rowindex={activeTracks.length+1} className="grid border-b border-slate-200 bg-white" style={{gridTemplateColumns:`${settings.labelWidth}px 1fr`,height:LOGO_HEIGHT}}>
            <div role="rowheader" className="sticky left-0 z-20 flex items-center justify-between border-r border-slate-200 bg-white px-3 text-xs text-slate-500"><span>{alphabet === "protein" ? proteinText[locale].composition : d.viewerWorkflow.logo}</span><span className="text-[9px]">100%<br/>0%</span></div>
            <div role="gridcell" aria-colindex={2} className="px-3"><MemoFrequencyLogo columns={renderColumns} store={stats && !Array.isArray(stats) ? stats : null} width={columnContentWidth} cellWidth={settings.cellWidth} rna={rna}/></div>
          </div>}
          {motifColumnHitCounts && <div role="row" aria-rowindex={activeTracks.length+(showLogo?1:0)+1} className="grid border-b border-slate-200 bg-white" style={{gridTemplateColumns:`${settings.labelWidth}px 1fr`,height:20}}>
            <div role="rowheader" className="sticky left-0 z-20 border-r border-slate-200 bg-white px-3 text-xs text-teal-700">{locale === "zh" ? "搜索命中" : "Search hits"}</div>
            <div role="gridcell" aria-colindex={2} className="relative mx-3" style={{width:columnContentWidth}}>{renderColumns.map(({position,virtualColumn})=>{
              const count=motifColumnHitCounts[position-1]; if(!count)return null;
              return <button type="button" key={position} title={`${position}: ${count}`} aria-label={`${locale==='zh'?'搜索命中':'Search hits'} ${position}: ${count}`}
                className="absolute bottom-0 bg-teal-600" style={{left:virtualColumn.start,width:settings.cellWidth,height:Math.max(3,18*count/maxMotifCount)}}
                tabIndex={-1} onClick={()=>onMotifColumnSelect?.(position)}/>;
            })}</div>
          </div>}
          {showConsensus ? <div
            aria-rowindex={activeTracks.length+(showLogo?1:0)+(motifColumnHitCounts?1:0)+1}
            className="grid border-t border-slate-300 bg-teal-50/70"
            role="row"
            style={{ gridTemplateColumns: `${settings.labelWidth}px 1fr`,height:CONSENSUS_HEIGHT }}
          >
            <div
              className="sticky left-0 z-20 flex items-center border-r border-slate-200 bg-teal-50 px-3 font-mono text-xs font-semibold text-teal-900"
              role="rowheader"
              style={{ height: CONSENSUS_HEIGHT }}
            >
              {locale === "zh" ? "共识" : "Consensus"}
            </div>
            <div className="flex items-center px-3" style={{ height: CONSENSUS_HEIGHT }}>
              {settings.showCharacters ? (
                <SequenceCells
                  alphabet={alphabet} colorScheme={colorScheme}
                  differenceMode={false}
                  dragAnchorRef={dragAnchorRef}
                  dragMovedRef={dragMovedRef}
                  focusGrid={focusGrid}
                  onRangeSelect={selectRange}
                  onSelect={selectCell}
                  positionView={positionView}
                  bandHeight={CONSENSUS_HEIGHT}
                  columnBand={columnBand}
                  columnBlocks={columnBlocks}
                  rangeBand={rangeBand}
                  rangeSelectionMode={rangeSelectionMode}
                  reference={null}
                  selectedRange={selectedRange}
                  selection={selection}
                  sequence={consensusSequence}
                  sequenceRowKey={CONSENSUS_ROW_KEY}
                  settings={consensusSettings}
                  totalWidth={columnContentWidth}
                />
              ) : null}
            </div>
          </div> : null}
          </div>
          <div className="relative" style={{ height: rowVirtualizer.getTotalSize(), width: matrixWidth }}>
            {canvasMatrix ? (
              <MsaCanvasMatrix
                alphabet={alphabet} colorScheme={colorScheme}
                columns={stats}
                differenceMode={differenceMode}
                differenceRowKeys={analysisRowKeys}
                headerHeight={headerHeight}
                motifPositionMap={motifPositionMap}
                onNavigate={onNavigate}
                onRangeSelect={selectRange}
                onSelect={selectCell}
                rangeSelectionMode={rangeSelectionMode}
                reference={reference}
                scrollRef={scrollRef}
                selectedRange={selectedRange}
                selection={selection}
                sequences={sequences}
                settings={settings}
                viewportRef={viewportRef}
                visiblePositions={positionView}
              />
            ) : null}

            {virtualRows.map((virtualRow) => {
              const sequenceRow = sequenceRows[virtualRow.index];
              if (!sequenceRow) {
                return null;
              }
              const { rowKey, sequence } = sequenceRow;
              const isReference = referenceRowKey === rowKey;
              const isPinned = pinnedSequenceIds.has(rowKey);
              const isSelected = selectedSequenceIds.has(rowKey);
              return (
                <div
                  aria-rowindex={activeTracks.length+(showLogo?1:0)+(motifColumnHitCounts?1:0)+(showConsensus?1:0)+virtualRow.index+1}
                  className="absolute left-0 top-0 grid"
                  data-index={virtualRow.index}
                  data-msa-row-key={rowKey}
                  key={rowKey}
                  role="row"
                  style={{
                    gridTemplateColumns: `${settings.labelWidth}px 1fr`,
                    height: settings.rowHeight,
                    transform: `translateY(${virtualRow.start}px)`,
                    width: matrixWidth
                  }}
                >
                  <div
                    className={cn(
                      "sticky left-0 z-20 flex items-center gap-1 border-r border-slate-200 px-2 font-mono text-xs font-medium text-slate-700",
                      isReference
                        ? "bg-amber-50 text-amber-950"
                        : selectedRowKey === rowKey
                          ? "bg-teal-50 text-teal-950"
                          : "bg-white"
                    )}
                    role="rowheader"
                    onClick={coarsePointer ? () => onSelect({ rowKey, position: positionAt(positionView, 0) ?? 1 }) : undefined}
                    style={{ height: settings.rowHeight }}
                  >
                    {settings.showCharacters && !coarsePointer ? (
                      <button
                        aria-label={`${d.results.viewer.stageTwo.selectSequence} ${sequence.id}`}
                        aria-pressed={isSelected}
                        className="hidden h-11 w-11 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-900 sm:inline-flex sm:h-5 sm:w-5"
                        onClick={() => onSelectSequence(rowKey)}
                        tabIndex={-1}
                        type="button"
                      >
                        {isSelected ? <SquareCheckBig className="h-3.5 w-3.5 text-teal-700" /> : <Square className="h-3.5 w-3.5" />}
                      </button>
                    ) : null}
                    <span aria-hidden="true" className="hidden w-6 shrink-0 text-right text-[10px] text-slate-500 sm:block">{virtualRow.index+1}</span>
                    <span className="min-w-0 flex-1 truncate" data-msa-row-name="true" title={sequence.id}>{sequence.id}</span>
                    {isPinned && <Pin size={12} className="shrink-0 text-teal-700" aria-label={d.results.viewer.stageTwo.pinSequence}/>}
                    {isReference && <Flag size={12} className="shrink-0 text-amber-700" aria-label={d.results.viewer.stageTwo.setReference}/>}
                    {settings.showCharacters && !coarsePointer && <MsaRowMenu label={d.results.viewer.stageTwo.rowActions.replace("{name}", sequence.id)}
                      actions={[
                        {label:d.results.viewer.stageTwo.selectSequence,active:isSelected,run:() => onSelectSequence(rowKey)},
                        {label:isPinned ? d.results.viewer.stageTwo.unpinSequence : d.results.viewer.stageTwo.pinSequence,active:isPinned,disabled:isReference,run:() => onPinSequence(rowKey)},
                        ...(referenceActionsEnabled ? [{label:d.results.viewer.stageTwo.setReference,active:isReference,run:() => onSetReference(rowKey)}] : []),
                        {label:d.results.viewer.hideSequence,disabled:isReference,run:() => onHideSequence(rowKey)}
                      ]}/>}
         </div>
                  <div className="flex items-center px-3" style={{ height: settings.rowHeight }}>
                    {!canvasMatrix ? (
                      <SequenceCells
                        alphabet={alphabet} colorScheme={colorScheme}
                        differenceMode={differenceMode && (!analysisRowKeys || analysisRowKeys.has(rowKey))}
                        dragAnchorRef={dragAnchorRef}
                        dragMovedRef={dragMovedRef}
                        focusGrid={focusGrid}
                        motifPositions={motifPositionMap.get(rowKey)}
                        onRangeSelect={selectRange}
                        onSelect={selectCell}
                        positionView={positionView}
                        bandHeight={settings.rowHeight}
                        columnBand={columnBand}
                        columnBlocks={columnBlocks}
                        rangeBand={rangeBand}
                        rangeSelectionMode={rangeSelectionMode}
                        reference={reference}
                        selectedRange={selectedRange}
                        selection={selection}
                        sequence={sequence}
                        sequenceRowKey={rowKey}
                        settings={settings}
                        totalWidth={columnContentWidth}
                      />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

        </div>
      </div>

      <MsaColumnGuide viewportRef={viewportRef} scrollRef={scrollRef} positions={positionView}
        position={selection?.position} labelWidth={settings.labelWidth} pitch={pitch} cellWidth={settings.cellWidth}/>
      {(!settings.showCharacters || coarsePointer) && activeSequenceRow && globalRowMenuPosition ? (
        <div className="absolute z-[55]" style={globalRowMenuPosition}>
          <MsaRowMenu
            key={activeSequenceRow.rowKey}
            label={d.results.viewer.stageTwo.rowActions.replace("{name}", activeSequenceRow.sequence.id)}
            triggerClassName="msa-global-row-menu-trigger"
            actions={[
              { label: d.results.viewer.stageTwo.selectSequence, active: selectedSequenceIds.has(activeSequenceRow.rowKey), run: () => onSelectSequence(activeSequenceRow.rowKey) },
              { label: pinnedSequenceIds.has(activeSequenceRow.rowKey) ? d.results.viewer.stageTwo.unpinSequence : d.results.viewer.stageTwo.pinSequence, active: pinnedSequenceIds.has(activeSequenceRow.rowKey), disabled: activeSequenceRow.rowKey === referenceRowKey, run: () => onPinSequence(activeSequenceRow.rowKey) },
              ...(referenceActionsEnabled ? [{ label: d.results.viewer.stageTwo.setReference, active: activeSequenceRow.rowKey === referenceRowKey, run: () => onSetReference(activeSequenceRow.rowKey) }] : []),
              { label: d.results.viewer.hideSequence, disabled: activeSequenceRow.rowKey === referenceRowKey, run: () => onHideSequence(activeSequenceRow.rowKey) }
            ]}
          />
        </div>
      ) : null}

    </div>
  );
}
