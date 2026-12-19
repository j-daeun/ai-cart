/**
 * Canvas state persistence helpers.
 *
 * Images in the canvas are in-memory objectURLs. To persist across sessions
 * we convert each objectURL to a base64 data URL and store it in the same
 * JSONB row alongside the elements/canvasHeight.
 *
 * imageSrcs: { [imageId]: "data:image/...;base64,..." }
 */

import { addImage, getImageUrl } from './imageStore'
import type { CanvasElement } from './types'

export interface PersistedCanvasState {
  elements: CanvasElement[]
  canvasHeight: number
  /** base64 data URLs keyed by imageId */
  imageSrcs: Record<string, string>
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('FileReader error'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Serializes the canvas state for persistence.
 * Converts each ImageElement's in-memory objectURL to a base64 data URL.
 */
export async function serializeCanvasState(
  elements: CanvasElement[],
  canvasHeight: number,
): Promise<PersistedCanvasState> {
  const imageSrcs: Record<string, string> = {}

  for (const el of elements) {
    if (el.type === 'image') {
      const url = getImageUrl(el.imageId)
      if (!url) continue
      try {
        const response = await fetch(url)
        const blob = await response.blob()
        imageSrcs[el.imageId] = await blobToDataUrl(blob)
      } catch {
        // skip — image will be missing after restore, which is acceptable
      }
    }
  }

  return { elements, canvasHeight, imageSrcs }
}

/**
 * Restores image data URLs into imageStore and returns elements + canvasHeight
 * ready to be set into the editor store.
 */
export function deserializeCanvasState(state: PersistedCanvasState): {
  elements: CanvasElement[]
  canvasHeight: number
} {
  for (const [imageId, dataUrl] of Object.entries(state.imageSrcs)) {
    addImage(imageId, dataUrl)
  }
  return { elements: state.elements, canvasHeight: state.canvasHeight }
}
