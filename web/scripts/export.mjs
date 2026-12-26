import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist', 'standalone')
const read = (file) => readFile(join(dist, file), 'utf8')
const inline = async (file, type) =>
  'data:' + type + ';base64,' + (await readFile(join(dist, file))).toString('base64')
let html = await read('index.html')
if (html.includes('modulepreload') || html.match(/<script\b/g)?.length !== 1)
  throw new Error('Standalone preview needs a single script')
const [script, jsFile] = html.match(/<script type="module"[^>]*src="([^"]+)"><\/script>/)
const [style, cssFile] = html.match(/<link rel="stylesheet"[^>]*href="([^"]+)">/)
const icon = await inline('argo.svg', 'image/svg+xml')
let css = await read(cssFile)
for (const name of ['assistant.svg', 'voyage.svg', 'team.webp']) {
  const uri = await inline(name, name.endsWith('.svg') ? 'image/svg+xml' : 'image/webp')
  if (!css.includes('../' + name)) throw new Error('Missing asset ' + name)
  css = css.replaceAll('../' + name, uri)
}
let js = (await read(jsFile)).replaceAll('./argo.svg', icon).replace(/<\/script/gi, '<\\/script')
html = html
  .replace('./argo.svg', icon)
  .replace(script, '')
  .replace(style, () => '<style>' + css + '</style>')
  .replace('</body>', () => '<script type="module">' + js + '</script></body>')
const folder = resolve(root, '../output')
await mkdir(folder, { recursive: true })
const out = join(folder, 'Argo-Web.html')
await writeFile(out, html)
console.log(out, Math.round(Buffer.byteLength(html) / 1024) + ' KB')
