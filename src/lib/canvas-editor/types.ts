// Canvas editor type definitions (data-model.md §2-5)

/** All elements share these base fields */
export interface ElementBase {
  id: string // crypto.randomUUID()
  x: number // absolute position within canvas (px)
  y: number
  width: number // absolute pixel value (>= ELEMENT_MIN_SIZE). For text: text box width
  height: number // absolute pixel value (>= ELEMENT_MIN_SIZE). For text: auto-calculated from rich text layout
  rotation: number // default 0 (rotation feature is out of scope)
  zIndex: number // lower = further back
}

/** Rich text run — a contiguous span with the same inline style */
export interface TextSpan {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  color?: string // per-span color (CSS hex); if undefined, inherits element.color
}

/** Text element */
export interface TextElement extends ElementBase {
  type: 'text'
  spans: TextSpan[] // rich text content
  fontSize: number // px, applies to all spans
  fontWeight: '300' | '400' | '700' // whole-element weight (300=light, 400=normal, 700=bold)
  align?: 'left' | 'center' | 'right' // text alignment, defaults to 'left'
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

/** Circle / Ellipse element */
export interface CircleElement extends ElementBase {
  type: 'circle'
  color: string // CSS hex color
}

/** Star element */
export interface StarElement extends ElementBase {
  type: 'star'
  numPoints: number // number of star points, default 5
  innerRadiusRatio: number // innerRadius = outerRadius × ratio, default 0.4
  color: string // CSS hex color
}

export type CanvasElement =
  | TextElement
  | ImageElement
  | RectElement
  | CircleElement
  | StarElement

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
