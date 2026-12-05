// Canvas editor type definitions (data-model.md §2-5)

/** All elements share these base fields */
export interface ElementBase {
  id: string // crypto.randomUUID()
  x: number // absolute position within canvas (px)
  y: number
  width: number // absolute pixel value (>= ELEMENT_MIN_SIZE). For text: text box width
  height: number // absolute pixel value (>= ELEMENT_MIN_SIZE). For text: auto-calculated by Konva
  rotation: number // default 0 (rotation feature is out of scope)
  zIndex: number // lower = further back
}

/** Text element */
export interface TextElement extends ElementBase {
  type: 'text'
  content: string
  fontSize: number // px
  color: string // CSS hex color (e.g. "#000000")
}

/** Image element */
export interface ImageElement extends ElementBase {
  type: 'image'
  imageId: string // key into imageStore. Snapshots store ID only
  aspectRatio: number // originalWidth / originalHeight (for ratio lock)
}

/** Rectangle element */
export interface RectElement extends ElementBase {
  type: 'rect'
  color: string // CSS hex color (e.g. "#4A90E2")
}

export type CanvasElement = TextElement | ImageElement | RectElement

/** Canvas snapshot — unit of history (data-model.md §3) */
export interface CanvasSnapshot {
  elements: CanvasElement[]
  canvasHeight: number
}

/** Export pipeline stage (data-model.md §4) */
export type ExportStage =
  | 'generating' // PNG generation (stage.toBlob)
  | 'uploading' // Supabase Storage PUT
  | 'processing' // S4 split/convert processing
  | 'done' // complete
  | 'failed' // failed

export type ExportFailureType =
  | 'png_generation' // stage.toBlob failed (FR-028)
  | 'transfer' // PUT failed (FR-029)
  | 'processing' // process API failed (FR-030)
  | 'file_problem' // height_exceeded / file_problem (FR-031)

export interface ExportSession {
  stage: ExportStage
  pngBlob: Blob | null // kept after generation (null if edit changed after failure)
  uploadId: string | null // kept for retry
  failureType: ExportFailureType | null
  errorHint: string | null // hint message for user
}
