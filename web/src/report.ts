import type { Translate } from './model.ts'
import type { Run } from './studio.ts'

export const formats = ['auto', 'digest', 'meeting', 'mail', 'actions', 'compare'] as const
export type Format = (typeof formats)[number]
export type OutputOptions = { format?: Format; focus?: string }
export const formatNames = (t: Translate) => ({
  auto: t('由 Argo 判断', 'Automatic'),
  digest: t('进展简报', 'Progress report'),
  meeting: t('会议提纲', 'Meeting brief'),
  mail: t('邮件草稿', 'Email draft'),
  actions: t('跟进清单', 'Action list'),
  compare: t('来源对照', 'Compare sources'),
})
export const reportLayout = (t: Translate) => ({
  digest: [
    t('进展摘要', 'Progress'),
    t('风险与待确认项', 'Risks and open questions'),
    t('下一步', 'Next steps'),
  ],
  meeting: [
    t('时间与参会人', 'Time and participants'),
    t('会议背景', 'Background'),
    t('讨论议程', 'Discussion topics'),
  ],
  mail: [
    t('主题与称呼', 'Subject and greeting'),
    t('进展与待确认事项', 'Progress and requests'),
    t('结语', 'Sign-off'),
  ],
  actions: [
    t('优先跟进', 'Follow up first'),
    t('其他待确认项', 'Other open questions'),
    t('已确认及参考信息', 'Context and confirmed items'),
  ],
  compare: [
    t('各来源要点', 'Findings by source'),
    t('共同提及', 'Also mentioned in other sources'),
    t('需要核实', 'Needs verification'),
  ],
})
export function outputFormat(run: Pick<Run, 'prompt' | 'format' | 'recipe'>): Exclude<Format, 'auto'> {
  if (run.format && run.format !== 'auto') return run.format
  if (run.recipe !== undefined)
    return (['digest', 'meeting', 'mail', 'actions', 'actions', 'actions'] as const)[run.recipe] || 'digest'
  if (
    /起草.{0,8}邮件|拟.{0,4}(一封|回复)|回信|回复邮件|draft.*(?:mail|reply|response)|write.*email/i.test(
      run.prompt,
    )
  )
    return 'mail'
  if (/周报|简报|weekly|report/i.test(run.prompt)) return 'digest'
  if (/对比|差异|对照表|比较|compare|differences/i.test(run.prompt)) return 'compare'
  if (/清单|跟进|待办|优先级|action items?|checklist|prioriti/i.test(run.prompt)) return 'actions'
  if (/会议|例会|议程|meeting|agenda/i.test(run.prompt)) return 'meeting'
  return 'digest'
}

// Preserve each row as an attributable unit. Exports stay inert, including spreadsheet formulas.
function csvRecords(text: string) {
  const rows: string[][] = []
  let row: string[] = [],
    field = '',
    quoted = false
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n'
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (c === ',' || c === '\n' || c === '\r')) {
      row.push(field.trim())
      field = ''
      if (c !== ',') {
        if (row.some(Boolean)) rows.push(row)
        row = []
      }
    } else field += c
  }
  const [header, ...records] = rows
  if (
    quoted ||
    !header ||
    header.length < 2 ||
    !records.length ||
    records.some((row) => row.length !== header.length)
  )
    return
  return records.map((row) =>
    row
      .map((v, i) => (v ? header[i] + ' · ' + v : ''))
      .filter(Boolean)
      .join(' / '),
  )
}
function jsonRecords(text: string) {
  try {
    const data = JSON.parse(text)
    if (!data || typeof data !== 'object') return
    const list = Array.isArray(data)
      ? data
      : (['items', 'issues', 'data', 'results', 'records', 'messages', 'rows', 'events', 'values']
          .map((k) => data[k])
          .find(Array.isArray) ?? [data])
    function flatten(v: unknown, depth: number): string {
      if (v == null || depth > 5) return ''
      if (Array.isArray(v))
        return v
          .map((x) => flatten(x, depth + 1))
          .filter(Boolean)
          .join(', ')
      if (typeof v === 'object')
        return Object.entries(v)
          .map(([key, val]) => {
            const shown = flatten(val, depth + 1)
            return shown ? key + ' · ' + shown : ''
          })
          .filter(Boolean)
          .join(' / ')
      return String(v).trim()
    }
    return list.map((x: unknown) => flatten(x, 0)).filter(Boolean)
  } catch {
    return
  }
}
export function sourceRecords(body: string, name = '') {
  const text = body.replace(/^\uFEFF/, '').trim()
  const pickJson = /^[\[{]/.test(text) || /\.json$/i.test(name)
  const pickCsv = /\.csv$/i.test(name) || /^[^\n]*,[^\n]+\r?\n[^\n]*,/.test(text)
  const structured = pickJson ? jsonRecords(text) : pickCsv ? csvRecords(text) : undefined
  const lines = structured ?? text.split(/\r?\n+/)
  return lines.map((x: string) => x.replace(/\s+/g, ' ').trim()).filter(Boolean) as string[]
}
export function suggestedFocus(brief: string) {
  const quotes = brief.match(/[“「"]([^”」"\n]{1,60})[”」"]/u)
  if (quotes) return quotes[1]
  return brief.match(/\b[A-Z]{2,12}-\d{1,8}\b|#\d{1,8}\b/)?.[0] ?? ''
}
type Point = { body: string; refs: number[]; risk: boolean; open: boolean }
function gather(r: Run) {
  const keywords = (r.focus ?? suggestedFocus(r.prompt))
    .trim()
    .toLowerCase()
    .split(/[,，]/)
    .map((x) => x.trim())
    .filter(Boolean)
  const found = new Map<string, Point>()
  let omitted = false
  r.evidence.forEach((source, index) => {
    const rows = sourceRecords(source.body, source.name)
    const matches = rows.filter(
      (line) => !keywords.length || keywords.some((key) => line.toLowerCase().includes(key)),
    )
    if (matches.length > 12) omitted = true
    matches.slice(0, 12).forEach((row) => {
      const body = row.replace(/^•\s*/, '').replace(/\s+\[\d+\]$/, '')
      const risk =
        /阻塞|风险|延期|超期|未确认|尚未|等待|受阻|失败|逾期|blocked|critical|overdue|risk|await|fail|unconfirmed|not confirmed/i.test(
          body,
        )
      const open =
        risk ||
        /待|需|建议|希望|补充|未完成|尚|请|确认前|须|前更新|讨论|测试中|进行中|review|pending|check|request|open|before|need|should|must|requires?|not |will|in progress|in QA/i.test(
          body,
        )
      const key = body.toLowerCase()
      const prior = found.get(key)
      if (prior) {
        if (!prior.refs.includes(index + 1)) prior.refs.push(index + 1)
        return
      }
      if (body.length > 480) omitted = true
      found.set(key, {
        body: body.length > 480 ? body.slice(0, 478) + '…' : body,
        refs: [index + 1],
        open,
        risk,
      })
    })
  })
  return { keywords, points: [...found.values()], omitted }
}
export function buildReport(r: Run, t: Translate) {
  if (r.evidence[0]?.id === 'brief') {
    const pieces = r.prompt
      .split(/[,，。\n；;]|然后|\band\b/i)
      .map((x) => x.trim())
      .filter(Boolean)
    return [
      t('工作清单', 'Working checklist'),
      ...pieces.map((a, i) => i + 1 + '. ' + a),
      '',
      t(
        '未选择资料或平台。此清单仅依据你的输入整理，可补充来源后继续。',
        'No sources selected. This outline uses your brief only. Add context to continue.',
      ),
    ].join('\n')
  }
  const { points, omitted, keywords } = gather(r)
  if (!points.length)
    return (
      t('未找到匹配资料', 'No matching records') +
      '\n\n' +
      (keywords.length
        ? t('来源中没有包含「', 'No records include “') + keywords.join(', ') + t('」的记录。', '”. ')
        : '') +
      t(
        '请核对来源，或复制为新计划并调整关键词。',
        'Check sources or duplicate this plan and change the filter.',
      )
    )
  const type = outputFormat(r),
    layout = reportLayout(t)[type]
  const entries: string[] = []
  const line = (p: Point) => '• ' + p.body + ' ' + p.refs.map((x) => '[' + x + ']').join(' ')
  const section = (heading: string, list: Point[], fallback = '') => {
    if (list.length || fallback)
      entries.push(heading + '\n' + (list.length ? list.map(line).join('\n') : fallback))
  }
  const todo = points.filter((x) => x.open),
    facts = points.filter((x) => !x.open)
  const none = t('未在选定资料中找到相关记录。', 'No matching records in these sources.')
  if (type === 'mail') {
    entries.push(
      t(
        '主题　项目进度与待确认事项\n\n您好，\n\n感谢您的来信。我们整理了以下进展，供您核对。',
        'Subject   Project update and next steps\n\nHello,\n\nThank you for your message. Here are the latest points for review.',
      ),
    )
    entries.push(points.map(line).join('\n'))
    entries.push(
      t('后续如有变动，我们会及时与您核实。感谢配合。', 'We’ll confirm any changes with you. Thank you.'),
    )
  } else if (type === 'actions') {
    section(
      layout[0],
      todo.filter((x) => x.risk),
      none,
    )
    section(
      layout[1],
      todo.filter((x) => !x.risk),
    )
    section(layout[2], facts)
  } else if (type === 'meeting') {
    const isTime = (p: Point) =>
      p.refs.some((n) => r.evidence[n - 1].id === 'calendar') || /\d{1,2}:\d{2}/.test(p.body)
    section(layout[0], points.filter(isTime), none)
    section(
      layout[1],
      facts.filter((p) => !isTime(p)),
    )
    section(
      layout[2],
      todo.filter((p) => !isTime(p)),
      t('会上请确认议题、负责人和下一步安排。', 'Confirm topics, owners and next steps at the meeting.'),
    )
  } else if (type === 'compare') {
    r.evidence.forEach((e, i) =>
      section(
        e.name + ' · ' + e.scope,
        points.filter((p) => p.refs.length === 1 && p.refs[0] === i + 1),
        none,
      ),
    )
    section(
      layout[1],
      points.filter((p) => p.refs.length > 1),
      t('没有完全一致的记录。', 'No identical entries.'),
    )
    section(layout[2], todo, none)
  } else {
    section(layout[0], facts)
    section(layout[1], todo)
    if (todo.length)
      entries.push(
        layout[2] +
          '\n' +
          t(
            '请各负责人核对未决事项，补充处理时间后更新项目进度。',
            'Ask owners to confirm open items and dates before updating the project.',
          ),
      )
  }
  if (omitted)
    entries.push(
      t(
        '已摘录部分内容，请在来源中核对完整快照。',
        'Some entries were shortened or left out. Review the captured sources.',
      ),
    )
  return entries.join('\n\n')
}
