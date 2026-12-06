// Image store: imageId → objectURL map (data-model.md §6)
// Kept outside Zustand so snapshots stay lightweight (store imageId only)
// Must call clearImages() on editor unmount to revoke object URLs

const imageMap = new Map<string, string>()

export function addImage(imageId: string, objectUrl: string): void {
  imageMap.set(imageId, objectUrl)
}

export function getImageUrl(imageId: string): string | undefined {
  return imageMap.get(imageId)
}

export function removeImage(imageId: string): void {
  const url = imageMap.get(imageId)
  if (url) URL.revokeObjectURL(url)
  imageMap.delete(imageId)
}

export function replaceImage(imageId: string, newObjectUrl: string): void {
  const oldUrl = imageMap.get(imageId)
  if (oldUrl) URL.revokeObjectURL(oldUrl)
  imageMap.set(imageId, newObjectUrl)
}

export function clearImages(): void {
  for (const url of imageMap.values()) URL.revokeObjectURL(url)
  imageMap.clear()
}
