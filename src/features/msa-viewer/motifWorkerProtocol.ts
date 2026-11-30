import { drainTask, type CooperativeTask } from "./cooperativeTask";
import type { MSASequence, SequenceAlphabet } from "../../lib/types/msa";
import {
  searchIupacMotifMatchesCooperative,
  validateIupacMotif
} from "./analysis";
import { rowKeyForSequence } from "./alignmentModel";
import type {
  MotifMatch,
  MotifMatchMode,
  MotifStrandMode
} from "./types";

export const MOTIF_WORKER_PROTOCOL_VERSION = 3 as const;
export const DEFAULT_MAX_STORED_MOTIF_MATCHES = 20_000;

export type MotifWorkerErrorCode =
  | "MOTIF_CANCELLED"
  | "MOTIF_INVALID"
  | "MOTIF_SEARCH_FAILED"
  | "PROTOCOL_VERSION_MISMATCH";

export type MotifRowTotal = {
  rowKey: string;
  totalCount: number;
};

export type MotifSearchPayloadV3 = {
  sourceFingerprint: string;
  query: string;
  matchMode: MotifMatchMode;
  strandMode: MotifStrandMode;
  matches: MotifMatch[];
  totalCount: number;
  rowTotals: MotifRowTotal[];
  /** Match starts over every hit, including hits omitted from the detail list. */
  columnHitCounts: Uint32Array;
  columnFirstRows: Int32Array;
  truncated: boolean;
};

export type MotifWorkerRequest =
  | {
      protocolVersion: typeof MOTIF_WORKER_PROTOCOL_VERSION;
      type: "search";
      requestId: number;
      sourceFingerprint: string;
      sequences: MSASequence[];
      alphabet?: SequenceAlphabet;
      query: string;
      matchMode: MotifMatchMode;
      strandMode: MotifStrandMode;
      maxMatches: number;
    }
  | {
      protocolVersion: typeof MOTIF_WORKER_PROTOCOL_VERSION;
      type: "cancel";
      requestId: number;
    };

export type MotifWorkerResponse =
  | {
      protocolVersion: typeof MOTIF_WORKER_PROTOCOL_VERSION;
      type: "motifReady";
      requestId: number;
      result: MotifSearchPayloadV3;
    }
  | {
      protocolVersion: typeof MOTIF_WORKER_PROTOCOL_VERSION;
      type: "motifCancelled";
      requestId: number;
    }
  | {
      protocolVersion: typeof MOTIF_WORKER_PROTOCOL_VERSION;
      type: "motifError";
      requestId: number;
      code: MotifWorkerErrorCode;
      message: string;
      invalidCharacters?: string[];
    };

export class MotifWorkerError extends Error {
  readonly code: MotifWorkerErrorCode;
  readonly invalidCharacters?: string[];

  constructor(
    code: MotifWorkerErrorCode,
    message: string,
    invalidCharacters?: string[]
  ) {
    super(message);
    this.name = "MotifWorkerError";
    this.code = code;
    this.invalidCharacters = invalidCharacters;
  }
}

export function motifWorkerError(error: unknown) {
  if (error instanceof MotifWorkerError) {
    return {
      code: error.code,
      message: error.message,
      invalidCharacters: error.invalidCharacters
    };
  }
  return {
    code: "MOTIF_SEARCH_FAILED" as const,
    message: error instanceof Error ? error.message : "Motif search failed",
    invalidCharacters: undefined
  };
}

export function* calculateMotifSearchPayloadCooperative({
  sourceFingerprint,
  sequences,
  query: rawQuery,
  alphabet,
  matchMode,
  strandMode,
  maxMatches
}: Extract<MotifWorkerRequest, { type: "search" }>): CooperativeTask<MotifSearchPayloadV3> {
  if (alphabet === "protein") strandMode = "forward";
  const validation = validateIupacMotif(rawQuery, alphabet);
  if (!validation.valid) {
    throw new MotifWorkerError(
      "MOTIF_INVALID",
      validation.error ?? "Invalid IUPAC motif.",
      validation.invalidCharacters
    );
  }
  const query = validation.query;
  const resolvedLimit = Number.isFinite(maxMatches)
    ? Math.max(0, Math.trunc(maxMatches))
    : DEFAULT_MAX_STORED_MOTIF_MATCHES;
  const matches: MotifMatch[] = [];
  const rowTotals: MotifRowTotal[] = [];
  let totalCount = 0;
  const columnHitCounts = new Uint32Array(sequences.reduce((length, row) => Math.max(length, row.sequence.length), 0));

  const columnFirstRows = new Int32Array(columnHitCounts.length).fill(-1);
  for (const [index, sequence] of sequences.entries()) {
    // A short row never reaches the inner character checkpoint. Yield across
    // rows too, so large collections of short sequences remain cancellable.
    if ((index & 31) === 0) yield;
    const rowKey = rowKeyForSequence(sequence, index);
    const row = { ...sequence, rowKey };
    const remaining = Math.max(0, resolvedLimit - matches.length);
    const result = yield* searchIupacMotifMatchesCooperative([row], query, {
      maxMatches: remaining,
      alphabet,
      matchMode,
      strandMode,
      onMatch: (start) => { columnHitCounts[start - 1] += 1; if (columnFirstRows[start - 1] < 0) columnFirstRows[start - 1] = index; }
    });
    matches.push(...result.matches);
    totalCount += result.totalCount;
    rowTotals.push({ rowKey, totalCount: result.totalCount });
  }

  return {
    sourceFingerprint,
    query,
    matchMode,
    strandMode,
    matches,
    totalCount,
    rowTotals,
    columnHitCounts,
    columnFirstRows,
    truncated: totalCount > matches.length
  };
}

export function calculateMotifSearchPayload(...args: Parameters<typeof calculateMotifSearchPayloadCooperative>) { return drainTask(calculateMotifSearchPayloadCooperative(...args)); }
