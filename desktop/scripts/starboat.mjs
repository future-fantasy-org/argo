// Use the same transparent Starboat pixels as the native apps. The ICO stores
// PNG entries, including 1x and 2x tray sizes. No rasterizer is needed in CI.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const ico = readFileSync(join(root, 'windows/src/Argo.Windows/Assets/AppIcon.ico'))
const dist = join(root, 'desktop/dist/icons')
mkdirSync(dist, { recursive: true })
const sizes = new Map([[16, 'tray'], [32, 'tray@2x'], [256, 'starboat']])
for (let offset = 6; offset < 6 + 16 * ico.readUInt16LE(4); offset += 16) {
  const size = ico[offset] || 256
  const name = sizes.get(size)
  if (!name) continue
  const start = ico.readUInt32LE(offset + 12)
  const png = ico.subarray(start, start + ico.readUInt32LE(offset + 8))
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(png.readUInt32BE(16), size)
  writeFileSync(join(dist, name + '.png'), png)
  sizes.delete(size)
}
assert.equal(sizes.size, 0, 'Incomplete Starboat icon set')
