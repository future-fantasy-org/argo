// Cache only line starts for immutable document versions. Neither file bodies nor excerpts leave the viewer.
type Entry = { org: string; who: string; offsets: Uint32Array; active: number }
const indices = new Map<string, Entry>()
export const previewKey = (org: string, who: string, space: string, id: string, v: number) =>
  JSON.stringify([org, who, space, id, v])
export function lineStarts(key: string, body: string) {
  const cached = indices.get(key)
  if (cached) return cached.offsets
  const offsets = [0]
  for (let i = 0; i < body.length; i++) if (body[i] === '\n') offsets.push(i + 1)
  return Uint32Array.from(offsets)
}
export function holdPreview(key: string, org: string, who: string, offsets: Uint32Array) {
  const entry = indices.get(key) ?? { org, who, offsets, active: 0 }
  entry.active++
  indices.delete(key)
  indices.set(key, entry)
  for (const [id, item] of indices) {
    if (indices.size <= 32) break
    if (!item.active) indices.delete(id)
  }
  return () => {
    entry.active--
  }
}
export function scanPreviews(org: string, who: string, clear = false) {
  let free = 0,
    busy = 0,
    bytes = 0
  for (const [id, x] of indices) {
    if (x.org !== org || x.who !== who) continue
    if (x.active) {
      busy++
      continue
    }
    free++
    bytes += x.offsets.byteLength
    if (clear) indices.delete(id)
  }
  return { free, busy, bytes }
}
export function resetPreviews(org: string) {
  for (const [id, x] of indices) if (x.org === org) indices.delete(id)
}
