import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (p) => readFile(new URL(p, import.meta.url), 'utf8')
const root = '../../产品设计/双端详设/'
const audit = await read('../功能核对.md')
test('every indexed design surface is mapped once with its original priority, anchor and a Web scope', async () => {
  const index = await read(root + 'README.md')
  const rows = (s) =>
    Array.from(
      s.matchAll(
        /^\| \[([A-Z]\d{2}) ([^\]]+)\]\(([^)]+)\) \| (P[012]) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|/gm,
      ),
    )
  const source = rows(index)
  assert.equal(source.length, 143)
  const mapped = rows(audit)
  assert.equal(mapped.length, source.length)
  const targets = new Map()
  for (const [, id, name, href, priority] of source) {
    const matches = mapped.filter(([, ref]) => ref === id)
    assert.equal(matches.length, 1, id)
    const [, , title, path, p, scope, entry, details] = matches[0]
    assert.deepEqual([title, path, p], [name, '../产品设计/双端详设/' + href, priority])
    assert(['交互', '演示', '替代', '局部'].includes(scope), id)
    assert(entry.trim() && details.length >= 10, id)
    const [file, anchor] = href.split('#')
    if (!targets.has(file)) targets.set(file, await read(root + file))
    assert(targets.get(file).includes('id="' + anchor + '"'), href)
  }
  assert.deepEqual(
    ['P0', 'P1', 'P2'].map((p) => mapped.filter((r) => r[4] === p).length),
    [121, 16, 6],
  )
})
test('each of the 28 pilot scenarios has a local check and an explicit validation boundary', async () => {
  const pilot = await read('../../产品设计/12-试点与场景验收.md')
  const ids = (s) => Array.from(s.matchAll(/^\| (AT\d{2}) \| [^|]+ \| [^|]+ \|/gm), (m) => m[1])
  assert.equal(ids(pilot).length, 28)
  assert.deepEqual(ids(audit), ids(pilot))
})

test('the published summary reflects the actual rows and lists the remaining gaps', () => {
  const entries = [...audit.matchAll(/^\| \[([A-Z]\d{2}) .*? \| P\d \| (交互|演示|替代|局部) \|/gm)]
  const counts = ['交互', '演示', '替代', '局部'].map((scope) => entries.filter((x) => x[2] === scope).length)
  assert(audit.includes('| ' + counts.join(' | ') + ' | ' + entries.length + ' |'))
  const summary = audit.slice(0, audit.indexOf('## A　'))
  for (const [, id, scope] of entries) if (scope === '局部') assert(summary.includes(id), id)
})
