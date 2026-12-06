// Zustand editor store (data-model.md §5)
import { create } from 'zustand'
import {
  CANVAS_INITIAL_HEIGHT,
  ELEMENT_MIN_SIZE,
  HISTORY_MAX_STEPS,
} from './constants'
import { pushHistory, undo, redo } from './history'
import { addImage, removeImage } from './imageStore'
import type {
  CanvasElement,
  CanvasSnapshot,
  ExportSession,
  ExportStage,
  ExportFailureType,
} from './types'

interface HistoryState {
  past: CanvasSnapshot[]
  future: CanvasSnapshot[]
}

export interface EditorState {
  // Current canvas
  elements: CanvasElement[]
  canvasHeight: number

  // Selection (array for multi-select support)
  selectedIds: string[]

  // Dirty flag (leave warning)
  isDirty: boolean

  // History
  history: HistoryState

  // Export
  exportSession: ExportSession | null
}

interface EditorActions {
  // History helpers
  _pushHistory: () => void

  // Element actions
  addElement: (element: CanvasElement) => void
  addElements: (elements: CanvasElement[]) => void
  updateElement: (id: string, updates: Partial<CanvasElement>) => void
  deleteElement: (id: string) => void
  deleteElements: (ids: string[]) => void

  // Selection
  setSelectedIds: (ids: string[]) => void

  // Canvas height
  setCanvasHeight: (height: number) => void

  // Z-order
  bringForward: (id: string) => void
  sendBackward: (id: string) => void
  bringToFront: (id: string) => void
  sendToBack: (id: string) => void

  // Undo/redo
  undo: () => void
  redo: () => void
  canUndo: () => boolean
  canRedo: () => boolean

  // Export session
  setExportSession: (session: ExportSession | null) => void
  updateExportStage: (
    stage: ExportStage,
    extras?: {
      pngBlob?: Blob | null
      uploadId?: string | null
      failureType?: ExportFailureType | null
      errorHint?: string | null
    },
  ) => void

  // Image replacement
  replaceElementImage: (
    id: string,
    newObjectUrl: string,
    dimensions?: { height?: number; aspectRatio?: number },
  ) => void

  // Dirty
  clearDirty: () => void

  // Reset store
  reset: () => void
}

const initialHistory: HistoryState = { past: [], future: [] }

function currentSnapshot(state: Pick<EditorState, 'elements' | 'canvasHeight'>): CanvasSnapshot {
  return {
    elements: state.elements.map((e) => ({ ...e })),
    canvasHeight: state.canvasHeight,
  }
}

export const useEditorStore = create<EditorState & EditorActions>((set, get) => ({
  elements: [],
  canvasHeight: CANVAS_INITIAL_HEIGHT,
  selectedIds: [],
  isDirty: false,
  history: initialHistory,
  exportSession: null,

  _pushHistory() {
    // Called BEFORE applying changes: captures current state into past
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    set({ history: newHistory })
  },

  addElement(element) {
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    set({
      elements: [...state.elements, element],
      history: newHistory,
      isDirty: true,
      selectedIds: [element.id],
    })
  },

  addElements(elements) {
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    set({
      elements: [...state.elements, ...elements],
      history: newHistory,
      isDirty: true,
      selectedIds: elements.map((e) => e.id),
    })
  },

  updateElement(id, updates) {
    set((state) => ({
      elements: state.elements.map((el) =>
        el.id === id ? ({ ...el, ...updates } as CanvasElement) : el,
      ),
    }))
  },

  deleteElement(id) {
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    const element = state.elements.find((e) => e.id === id)
    if (element?.type === 'image') {
      removeImage(element.imageId)
    }
    set({
      elements: state.elements.filter((e) => e.id !== id),
      selectedIds: state.selectedIds.filter((i) => i !== id),
      history: newHistory,
      isDirty: true,
    })
  },

  deleteElements(ids) {
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    const idSet = new Set(ids)
    for (const element of state.elements) {
      if (idSet.has(element.id) && element.type === 'image') {
        removeImage(element.imageId)
      }
    }
    set({
      elements: state.elements.filter((e) => !idSet.has(e.id)),
      selectedIds: state.selectedIds.filter((i) => !idSet.has(i)),
      history: newHistory,
      isDirty: true,
    })
  },

  setSelectedIds(ids) {
    set({ selectedIds: ids })
  },

  setCanvasHeight(height) {
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    set({ canvasHeight: height, history: newHistory, isDirty: true })
  },

  bringForward(id) {
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    const sorted = [...state.elements].sort((a, b) => a.zIndex - b.zIndex)
    const idx = sorted.findIndex((e) => e.id === id)
    if (idx === -1 || idx === sorted.length - 1) return
    const above = sorted[idx + 1]
    const updated = state.elements.map((e) => {
      if (e.id === id) return { ...e, zIndex: above.zIndex }
      if (e.id === above.id) return { ...e, zIndex: sorted[idx].zIndex }
      return e
    })
    set({ elements: updated as CanvasElement[], history: newHistory, isDirty: true })
  },

  sendBackward(id) {
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    const sorted = [...state.elements].sort((a, b) => a.zIndex - b.zIndex)
    const idx = sorted.findIndex((e) => e.id === id)
    if (idx === -1 || idx === 0) return
    const below = sorted[idx - 1]
    const updated = state.elements.map((e) => {
      if (e.id === id) return { ...e, zIndex: below.zIndex }
      if (e.id === below.id) return { ...e, zIndex: sorted[idx].zIndex }
      return e
    })
    set({ elements: updated as CanvasElement[], history: newHistory, isDirty: true })
  },

  bringToFront(id) {
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    const maxZ = Math.max(...state.elements.map((e) => e.zIndex), 0)
    const updated = state.elements.map((e) =>
      e.id === id ? { ...e, zIndex: maxZ + 1 } : e,
    )
    set({ elements: updated as CanvasElement[], history: newHistory, isDirty: true })
  },

  sendToBack(id) {
    const state = get()
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    const minZ = Math.min(...state.elements.map((e) => e.zIndex), 0)
    const updated = state.elements.map((e) =>
      e.id === id ? { ...e, zIndex: minZ - 1 } : e,
    )
    set({ elements: updated as CanvasElement[], history: newHistory, isDirty: true })
  },

  undo() {
    const state = get()
    const snap = currentSnapshot(state)
    const result = undo(state.history, snap)
    if (!result) return
    set({
      elements: result.snapshot.elements,
      canvasHeight: result.snapshot.canvasHeight,
      history: result.history,
    })
  },

  redo() {
    const state = get()
    const snap = currentSnapshot(state)
    const result = redo(state.history, snap)
    if (!result) return
    set({
      elements: result.snapshot.elements,
      canvasHeight: result.snapshot.canvasHeight,
      history: result.history,
    })
  },

  canUndo() {
    return get().history.past.length > 0
  },

  canRedo() {
    return get().history.future.length > 0
  },

  setExportSession(session) {
    set({ exportSession: session })
  },

  updateExportStage(stage, extras) {
    set((state) => ({
      exportSession: state.exportSession
        ? { ...state.exportSession, stage, ...extras }
        : null,
    }))
  },

  replaceElementImage(id, newObjectUrl, dimensions) {
    const state = get()
    const element = state.elements.find((e) => e.id === id)
    if (!element || element.type !== 'image') return
    // Revoke old URL and remove from store; add new entry with new ID
    // New imageId causes useImage hook to re-fetch the new URL
    const newImageId = crypto.randomUUID()
    removeImage(element.imageId)
    addImage(newImageId, newObjectUrl)
    const snap = currentSnapshot(state)
    const newHistory = pushHistory(state.history, snap, snap)
    set({
      elements: state.elements.map((el) =>
        el.id === id
          ? { ...el, imageId: newImageId, ...dimensions } as CanvasElement
          : el,
      ),
      history: newHistory,
      isDirty: true,
    })
  },

  clearDirty() {
    set({ isDirty: false })
  },

  reset() {
    set({
      elements: [],
      canvasHeight: CANVAS_INITIAL_HEIGHT,
      selectedIds: [],
      isDirty: false,
      history: initialHistory,
      exportSession: null,
    })
  },
}))

/** Derived: is editor locked (export in progress) */
export function isEditorLocked(exportSession: ExportSession | null): boolean {
  if (!exportSession) return false
  return exportSession.stage !== 'done' && exportSession.stage !== 'failed'
}
