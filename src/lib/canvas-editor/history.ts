// Pure history helper functions (data-model.md §4, FR-016)
// Past = oldest first; future = nearest-undone first

import { HISTORY_MAX_STEPS } from './constants'
import type { CanvasSnapshot } from './types'

export interface HistoryState {
  past: CanvasSnapshot[]
  future: CanvasSnapshot[]
}

/**
 * Push a new snapshot onto history.
 * Keeps past.length <= HISTORY_MAX_STEPS - 1 (the current state occupies 1 slot).
 * Clears future (new edit invalidates redo stack).
 */
export function pushHistory(
  history: HistoryState,
  current: CanvasSnapshot,
  next: CanvasSnapshot,
): HistoryState {
  return {
    past: [...history.past.slice(-(HISTORY_MAX_STEPS - 1)), current],
    future: [],
  }
  // Note: caller must apply `next` as the new current state
}

/** Undo: move current → future, pop last past → current */
export function undo(
  history: HistoryState,
  current: CanvasSnapshot,
): { history: HistoryState; snapshot: CanvasSnapshot } | null {
  if (history.past.length === 0) return null
  const previous = history.past[history.past.length - 1]
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [current, ...history.future],
    },
    snapshot: previous,
  }
}

/** Redo: move current → past, pop first future → current */
export function redo(
  history: HistoryState,
  current: CanvasSnapshot,
): { history: HistoryState; snapshot: CanvasSnapshot } | null {
  if (history.future.length === 0) return null
  const next = history.future[0]
  return {
    history: {
      past: [...history.past, current],
      future: history.future.slice(1),
    },
    snapshot: next,
  }
}
