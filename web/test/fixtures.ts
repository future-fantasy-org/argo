import {
  bot,
  channels,
  direct,
  latest,
  makeMessage,
  padded,
  people,
  roomId,
  translator,
} from '../src/model.ts'
import type { Data, FileRef, Lang, Message, Work } from '../src/model.ts'
import { composeReport, makeRun, newStudio, occurrences, readEvidence, recipes } from '../src/studio.ts'
import type { Schedule } from '../src/studio.ts'

export const demoPeople = [
  { id: 'lin', name: '林澄', role: '项目经理', title: 'Project manager', team: '项目组', dept: 'Projects' },
  { id: 'zhou', name: '周宁', role: '交付负责人', title: 'Delivery lead', team: '项目组', dept: 'Projects' },
  { id: 'chen', name: '陈嘉', role: '产品经理', title: 'Product manager', team: '产品部', dept: 'Product' },
  { id: 'su', name: '苏晴', role: '产品设计师', title: 'Product designer', team: '设计部', dept: 'Design' },
  {
    id: 'xu',
    name: '许安',
    role: '技术负责人',
    title: 'Engineering lead',
    team: '研发部',
    dept: 'Engineering',
  },
  {
    id: 'li',
    name: '李禾',
    role: '运营经理',
    title: 'Operations manager',
    team: '运营部',
    dept: 'Operations',
  },
  { id: 'wu', name: '吴航', role: '客户经理', title: 'Account manager', team: '商务部', dept: 'Sales' },
  { id: 'song', name: '宋月', role: '品牌设计师', title: 'Brand designer', team: '设计部', dept: 'Design' },
  { id: 'yang', name: '杨帆', role: '研发工程师', title: 'Developer', team: '研发部', dept: 'Engineering' },
]

export const demoChannels = [
  { id: 'island', name: '测试项目组', color: 'teal', detail: '项目进展、交付计划和客户反馈。' },
  { id: 'product', name: '产品与设计', color: 'violet', detail: '产品需求、设计评审和版本计划。' },
  { id: 'weekly', name: '团队周报', color: 'orange', detail: '分享每周完成的工作和下周的安排。' },
]

export function registerTestRoster() {
  for (const p of demoPeople) {
    if (!people.some((existing) => existing.id === p.id)) people.push(p)
  }
  for (const c of demoChannels) {
    if (!channels.some((existing) => existing.id === c.id)) channels.push(c)
  }
}

export const initialDocs: FileRef[] = [
  {
    id: 'contract',
    name: '项目合同节选.pdf',
    v: 3,
    type: 'pdf',
    size: '1.2 MB',
    owner: 'lin',
    body: '项目服务合同（节选）\n\n第四条　交付与验收\n\n4.1  乙方应按双方确认的项目排期完成交付。原定交付日期为 6 月 12 日。\n\n4.2  如因项目范围调整需变更交付日期，应提前告知对方并明确变更原因。交付时间变更需双方书面确认。\n\n4.3  在双方达成一致前，仍以原约定为准。',
  },
  {
    id: 'plan',
    name: '项目排期表.xlsx',
    v: 5,
    type: 'sheet',
    size: '428 KB',
    owner: 'lin',
    body: '交付排期\n里程碑\t原定日期\t拟定日期\t状态\n方案评审\t5 月 22 日\t5 月 22 日\t已完成\n联合测试\t6 月 5 日\t6 月 12 日\t待确认\n正式交付\t6 月 12 日\t6 月 19 日\t待确认\n\n备注：时间调整须由双方书面确认。',
  },
  {
    id: 'meeting',
    name: '项目周会纪要.docx',
    v: 2,
    type: 'doc',
    size: '86 KB',
    owner: 'lin',
    body: '项目周会纪要\n\n本周进展\n方案评审已结束，联合测试的参与范围有所调整。\n\n后续安排\n林澄核实延期条款并起草说明，周宁复核客户口径。未确认前请勿对外发送。',
  },
  {
    id: 'check',
    name: '交付检查清单.pdf',
    v: 1,
    type: 'pdf',
    size: '316 KB',
    owner: 'lin',
    body: '交付检查清单\n\n1. 文件名和版本号正确。\n2. 项目排期与合同条款一致。\n3. 客户用语已通过交付负责人复核。\n4. 内部验收完成后再准备客户沟通。',
  },
]

export const firstText = '交付时间将调整至 6 月 19 日。'
export const secondText = '交付时间拟由 6 月 12 日调整至 6 月 19 日，待双方书面确认。'
export const reviewNote = '请补充原交付日期，并说明新日期仍需双方书面确认。'

export function seedTestStudio(d: Data) {
  const t = translator('zh')
  const presets = recipes(t)
  const at = Date.now()
  for (const [i, age] of [
    [0, 18],
    [1, 80],
    [3, 250],
    [2, 1450],
  ]) {
    const when = at - age * 60000
    const recipe = presets[i]
    const r = makeRun(
      { who: 'lin', prompt: recipe.prompt, tools: recipe.tools, recipe: i, lang: 'zh' },
      when - 8300,
    )
    r.id = 'test-run-' + i
    r.status = 'done'
    r.at = when
    r.evidence = readEvidence(d, r)
    r.output = composeReport(r)
    r.trace.push({ time: when - 7200, event: 'running' }, { time: when, event: 'done' })
    d.studio.runs.push(r)
  }
  const s: Schedule = {
    id: 's-weekly',
    owner: 'lin',
    title: presets[0].title,
    prompt: presets[0].prompt,
    tools: presets[0].tools,
    lang: 'zh',
    kind: 'weekly',
    time: '17:00',
    day: 5,
    enabled: false,
    next: 0,
  }
  s.next = occurrences(s)[0]
  d.studio.schedules.push(s)
}

export function ensureTestSpaces(d: Data) {
  const s = d.studio
  s.active ??= 'test-space'
  if (!s.extraSpaces) {
    s.extraSpaces = true
    s.spaces.push(
      { id: 'studio', name: '产品与设计', admin: 'lin', members: ['lin', 'zhou', 'su'] },
      { id: 'growth', name: '增长研究', admin: 'chen', members: ['chen', 'li'] },
    )
  }
}

export function createSeededTestData(): Data {
  registerTestRoster()
  const base = new Date()
  const at = (h: number, m: number, ago = 0) =>
    new Date(base.getFullYear(), base.getMonth(), base.getDate() - ago, h, m).getTime()
  const offset = Math.max(0, at(10, 32) - Date.now() + 1000)
  const ts = (h: number, m: number, ago = 0) => at(h, m, ago) - offset
  const due = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 18)
  const files = ['contract', 'plan']
  const requirement = '帮我核对项目的延期条款，拟一份客户说明，交给周宁验收。'
  const common = {
    by: 'lin',
    reviewer: 'zhou',
    files,
    due: due.getFullYear() + '-' + padded(due.getMonth() + 1) + '-' + padded(due.getDate()) + 'T18:00',
    language: 'zh' as Lang,
  }
  const w: Work = {
    id: 'M-07',
    title: '项目延期说明',
    owner: 'lin',
    created: ts(10, 18),
    requirement,
    tasks: [
      {
        ...common,
        id: 'T-1',
        title: '合同条款核对',
        stage: 'approved',
        session: 'S-01',
        versions: [
          {
            v: 1,
            text: '合同第 4.2 条规定，交付日期变更需双方书面确认。\n\n项目排期表显示，原定交付日期为 6 月 12 日，拟调整至 6 月 19 日。双方确认前，仍以原约定为准。',
            created: ts(10, 21),
            approved: ts(10, 26),
            session: 'S-01',
          },
        ],
        history: [
          { type: 'assigned', who: 'lin', time: ts(10, 18) },
          { type: 'delivered', who: 'argo', time: ts(10, 21), v: 1 },
          { type: 'approved', who: 'zhou', time: ts(10, 26), v: 1 },
        ],
      },
      {
        ...common,
        id: 'T-2',
        title: '客户延期说明',
        stage: 'revise',
        reference: 'T-1',
        session: 'S-02',
        versions: [{ v: 1, text: firstText, created: ts(10, 23), note: reviewNote, session: 'S-02' }],
        history: [
          { type: 'assigned', who: 'lin', time: ts(10, 18) },
          { type: 'delivered', who: 'argo', time: ts(10, 23), v: 1 },
          { type: 'returned', who: 'zhou', time: ts(10, 32), note: reviewNote, v: 1 },
        ],
      },
    ],
  }
  const messages: Message[] = []
  const old = (room: string, author: string, body: string, time: number, meta: Partial<Message> = {}) =>
    messages.push(makeMessage(room, author, body, time, { read: ['lin', 'zhou', author], ...meta }))
  old(bot('lin'), 'lin', requirement, ts(10, 17), { files })
  old(bot('lin'), 'argo', '已拆分为 2 个任务，以下是当前进度。', ts(10, 18), {
    kind: 'card',
    work: 'M-07',
    alt: 'Here’s the progress on both tasks.',
  })
  old(bot('lin'), 'argo', '周宁对「客户延期说明」提出了修改意见。', ts(10, 32), {
    kind: 'returned',
    work: w.id,
    task: 'T-2',
    version: 1,
    alt: '周宁 requested changes to “客户延期说明”.',
  })
  old(bot('zhou'), 'argo', '林澄邀请你验收「项目延期说明」中的 2 个任务。', ts(10, 18), {
    kind: 'assign',
    work: w.id,
    alt: '林澄 asked you to review 2 tasks.',
  })
  for (const a of w.tasks) {
    old(bot('zhou'), 'argo', '已收到「' + a.title + '」v1，请核对。', latest(a)!.created, {
      kind: 'delivery',
      task: a.id,
      work: w.id,
      version: 1,
      alt: '“' + a.title + '” v1 is ready for review.',
    })
  }
  old(direct('lin', 'zhou'), 'lin', '这次调整交付时间，合同里有没有约定需要哪种确认？', ts(9, 32))
  old(direct('lin', 'zhou'), 'zhou', '我把最新排期和合同节选放到资料库了，注意第 4.2 条。', ts(9, 41), {
    files,
  })
  old('island', 'xu', '新一轮联调安排已经同步，请大家确认时间。', ts(9, 30))

  const studio = newStudio()
  studio.defaultDisconnected = false
  studio.active = 'test-space'
  studio.admins = ['lin']
  studio.spaces = [
    {
      id: 'test-space',
      name: '测试空间',
      admin: 'lin',
      members: ['lin', 'zhou', 'chen', 'su', 'li', 'xu', 'wu', 'yang', 'song'],
    },
  ]

  const db: Data = {
    schema: 1,
    studio,
    works: [w],
    messages,
    docs: initialDocs.map((a) => ({ ...a })),
    drafts: {},
    unsent: {},
    mute: { ['lin:' + roomId('lin', 'weekly')]: true },
    pins: {},
    personal: [],
  }
  for (const task of w.tasks) {
    task.sources = { contract: 3, plan: 5 }
    task.trace = 'TR-TEST-' + task.id
    task.versions.forEach((version) => {
      version.sources = { ...task.sources }
      version.author = task.by
      version.trace = task.trace
    })
  }
  seedTestStudio(db)
  return db
}
