import { test } from 'node:test'
import assert from 'node:assert/strict'
import { outputFormat, sourceRecords, suggestedFocus } from '../src/report.ts'
import { composeReport } from '../src/studio.ts'

const run = (prompt, ...bodies) => ({
  prompt,
  lang: 'zh',
  evidence: bodies.map((body, i) => ({ name: 'input-' + i, scope: 'fixture', body })),
})
test('CSV keeps quoted text, line breaks, escaped quotation marks and source columns together', () => {
  const rows = sourceRecords(
    '\ufeffkey,title,status\r\nARGO-4,"文案, ""确认""\n第二行",blocked\r\nARGO-5,发版,done',
    'issues.csv',
  )
  assert.equal(rows.length, 2)
  assert.match(rows[0], /key · ARGO-4.*文案, "确认" 第二行.*status · blocked/)
})
test('JSON nested export is rendered as individual records without executing text', () => {
  const input = JSON.stringify({
    issues: [
      { key: 'OPS-1', fields: { label: '=SUM(1,2)' } },
      { key: 'OPS-2', state: 'open' },
    ],
  })
  const rows = sourceRecords(input)
  assert.equal(rows.length, 2)
  assert.match(rows[0], /OPS-1.*=SUM\(1,2\)/)
  assert.match(rows[1], /OPS-2.*open/)
  assert.deepEqual(sourceRecords('[]'), [])
  assert.deepEqual(sourceRecords('{"incomplete":'), ['{"incomplete":'])
})
test('a keyword selects matched rows across sources, removes duplicates and preserves citations', () => {
  const r = run('跟进 ARGO-44 的最新进展', 'ARGO-44 等待验收\nARGO-42 已发布', 'ARGO-44 等待验收\n另一个版本')
  const body = composeReport(r)
  assert.equal(suggestedFocus(r.prompt), 'ARGO-44')
  assert.match(body, /优先跟进/)
  assert.match(body, /等待验收 \[1\] \[2\]/)
  assert.doesNotMatch(body, /ARGO-42|另一个版本/)
  assert.match(composeReport({ ...r, focus: 'missing' }), /未找到匹配资料/)
  assert.match(composeReport({ ...r, focus: '' }), /ARGO-42/)
})
test('the explicit output format wins over template and prompt inference', () => {
  const r = { ...run('会议纪要', '记录一', '记录二'), recipe: 0 }
  assert.equal(outputFormat(r), 'digest')
  assert.match(composeReport({ ...r, lang: 'en', format: 'mail' }), /Subject/)
  assert.match(composeReport({ ...r, lang: 'en', format: 'compare' }), /Findings|input-0/)
  assert.equal(outputFormat({ prompt: '起草一份会议邮件' }), 'mail')
})
