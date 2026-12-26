import { useState } from 'react'
import {
  Archive,
  ArrowRight,
  CalendarClock,
  ChevronRight,
  Clock3,
  History,
  LayoutTemplate,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Zap,
} from 'lucide-react'
import type { Dialog } from './app'
import { useApp } from './app'
import { day, stamp, uid, canReadDoc } from './model'
import {
  event,
  occurrences,
  trigger,
  scheduleIssues,
  scheduleFiles,
  openScheduleRun,
  scheduleSuggestion,
} from './studio'
import type { Platform, Schedule } from './studio'
import { Blank, Modal, Section, Tabs, Toggle } from './ui'
import { PageView } from './Work'
import { SourcePicker, FormatFields } from './Execution'
import { Marks, RunPill } from './Marks'
const dateLabel = (d: number, lang: string) =>
  new Date(d).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
const labels = (lang: string) =>
  lang === 'en'
    ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    : ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
function Pattern({ s }: { s: Schedule }) {
  const { t, lang } = useApp()
  return (
    <span>
      {s.kind === 'daily'
        ? t('每天', 'Daily')
        : s.kind === 'weekdays'
          ? t('工作日', 'Weekdays')
          : t('每', 'Every ') + labels(lang)[s.day]}{' '}
      {s.time}
    </span>
  )
}
function ScheduleSources({ schedule: s }: { schedule: Schedule }) {
  const { t, db, who, show } = useApp()
  return (
    <div className="schedule-sources">
      {s.tools.length > 0 && <Marks ids={s.tools} size={20} />}
      {(s.files ?? []).map((id) => {
        const f = db.docs.find((x) => x.id === id && canReadDoc(db, x, who))
        return (
          <button
            key={id}
            type="button"
            className="btn"
            disabled={!f}
            onClick={() => show({ type: 'file', id, v: s.versions?.[id] })}
          >
            {f ? f.name + ' · v' + (s.versions?.[id] || f.v) : t('资料已失效', 'Unavailable file')}
            {f && s.versions?.[id] && s.versions[id] !== f.v ? ' → v' + f.v : ''}
          </button>
        )
      })}
      {!s.tools.length && !s.files?.length && <small>{t('仅使用工作要求', 'Brief only')}</small>}
    </div>
  )
}
export function Automations() {
  const { t, lang, go, workId, who, db, show, runs, update, say } = useApp()
  const [tab, setTab] = useState(0)
  const [confirm, setConfirm] = useState<'archive' | 'run' | undefined>()
  const records = db.studio.schedules.filter((s) => s.owner === who)
  const s = records.find((x) => x.id === workId)
  const history = runs.filter((r) => r.schedule === s?.id && r.schedule)
  const List = records.filter((s) =>
    tab === 3 ? s.archived : !s.archived && (tab === 0 || (tab === 1 ? s.enabled : !s.enabled)),
  )
  const tools = (
    <>
      <button className="btn" onClick={() => show({ type: 'templates' })}>
        <LayoutTemplate size={16} />
        {t('模板', 'Templates')}
      </button>
      <button className="btn primary" onClick={() => show({ type: 'schedule' })}>
        <Plus size={16} />
        {t('新建计划', 'New schedule')}
      </button>
    </>
  )
  const note = (
    <div className="notice subtle">
      <Timer size={17} />
      {t(
        '定时运行使用本机时区，仅在网页打开时触发。错过的计划不会自动补跑。',
        'Schedules use local time and run only while this page is open. Missed runs are not replayed.',
      )}{' '}
      {Intl.DateTimeFormat().resolvedOptions().timeZone}
    </div>
  )
  if (!s)
    return (
      <PageView title={t('自动化', 'Automations')} tools={tools}>
        <div className="filters">
          <Tabs
            active={tab}
            onChange={setTab}
            labels={[
              t('全部', 'All'),
              t('已启用', 'Enabled'),
              t('已暂停', 'Paused'),
              t('已归档', 'Archived'),
            ]}
          />
        </div>
        <div className="dense-list">
          {List.map((s) => (
            <div className="run-row-item" key={s.id}>
              <button className="run-group" onClick={() => go('automations', s.id)}>
                <span className="run-glyph color-1">
                  <CalendarClock size={18} />
                </span>
                <span className="work-label">
                  <b className="cut">{s.title}</b>
                  <small className="cut">
                    <Pattern s={s} />
                    {s.enabled ? ' · ' + dateLabel(s.next, lang) : ''}
                  </small>
                </span>
                <Marks ids={s.tools} size={17} />
                <span className="subtle-tag">
                  {s.archived
                    ? t('已归档', 'Archived')
                    : s.enabled
                      ? t('已启用', 'Enabled')
                      : t('已暂停', 'Paused')}
                </span>
                <ChevronRight size={16} />
              </button>
            </div>
          ))}
        </div>
        {!List.length && (
          <Blank title={t('没有符合条件的计划', 'No matching schedules')} icon={<Zap size={26} />}>
            <button className="btn" onClick={() => show({ type: 'templates' })}>
              {t('从模板开始', 'Use a template')}
            </button>
          </Blank>
        )}
        {note}
      </PageView>
    )
  const issues = scheduleIssues(db, s, t)
  const unready = !!issues.length
  const active = openScheduleRun(db, s)
  const run = () => {
    let id = ''
    const ok = update((d) => {
      const schedule = d.studio.schedules.find((x) => x.id === s.id && x.owner === who)
      if (!schedule || JSON.stringify(schedule) !== JSON.stringify(s)) return false
      id = trigger(d, schedule) || ''
      return !!id
    })
    if (ok) go('run', id)
    else say(t('存在未结束的执行，请先核对。', 'Check the existing run first.'))
  }
  const modify = (archive: boolean) => {
    update((d) => {
      const item = d.studio.schedules.find((x) => x.id === s.id && x.owner === who)
      if (!item || (archive && openScheduleRun(d, item)) || JSON.stringify(item) !== JSON.stringify(s))
        return false
      if (archive) item.archived = !s.archived
      item.enabled = false
      event(
        d,
        who,
        archive ? (s.archived ? '恢复计划' : '归档计划') : '暂停计划',
        archive ? (s.archived ? 'Schedule restored' : 'Schedule archived') : 'Schedule paused',
        s.id,
      )
    })
  }
  return (
    <PageView
      back={() => go('automations')}
      title={s.title}
      tools={
        !s.archived && (
          <button className="btn" onClick={() => show({ type: 'schedule', id: s.id })}>
            <Pencil size={15} />
            {t('编辑计划', 'Edit schedule')}
          </button>
        )
      }
    >
      <div className="inspector-box padbox">
        <div className="line-between wrap">
          <span className="flex">
            <CalendarClock size={17} />
            <Pattern s={s} />
            <span className="subtle-tag">
              {s.archived
                ? t('已归档', 'Archived')
                : s.enabled
                  ? t('已启用', 'Enabled')
                  : t('已暂停', 'Paused')}
            </span>
          </span>
        </div>
        <h2>{s.title}</h2>
        <p>{s.prompt}</p>
        <ScheduleSources schedule={s} />
        {unready && (
          <div className="notice warn">
            <div>
              {issues.map((x) => (
                <p key={x}>{x}</p>
              ))}
              {s.tools.length > 0 && (
                <button className="link" onClick={() => go('platforms')}>
                  {t('检查平台', 'Check platforms')}
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </div>
        )}
        {s.enabled && (
          <small>
            {t('下次执行', 'Next run')} · {dateLabel(s.next, lang)}
          </small>
        )}
        <div className="control-bank">
          {!s.archived && (
            <>
              <button
                className="btn primary"
                disabled={unready || !!active}
                onClick={() => setConfirm('run')}
              >
                <Play size={14} />
                {t('立即运行', 'Run now')}
              </button>
              <button
                className="btn"
                disabled={!s.enabled && unready}
                onClick={() =>
                  s.enabled ? modify(false) : show({ type: 'schedule', id: s.id, mode: 'preview' })
                }
              >
                {s.enabled ? <Pause size={15} /> : <Zap size={15} />}
                {s.enabled ? t('暂停计划', 'Pause') : t('启用计划', 'Enable')}
              </button>
            </>
          )}
          <button
            className="btn"
            disabled={!!active}
            onClick={() => (s.archived ? modify(true) : setConfirm('archive'))}
          >
            {s.archived ? <RotateCcw size={14} /> : <Archive size={14} />}
            {s.archived ? t('取消归档', 'Restore') : t('归档', 'Archive')}
          </button>
          {active && (
            <button className="link" onClick={() => go('run', active.id)}>
              {t('查看未结束的执行', 'View active run')}
            </button>
          )}
        </div>
      </div>
      {note}
      {confirm && (
        <Modal
          mini
          title={
            confirm === 'archive'
              ? t('归档计划？', 'Archive schedule?')
              : t('立即运行一次？', 'Run once now?')
          }
          onClose={() => setConfirm(undefined)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirm(undefined)}>
                {t('取消', 'Cancel')}
              </button>
              <button
                className="btn primary"
                disabled={!!active || (confirm === 'run' && unready)}
                onClick={() => {
                  if (confirm === 'archive') modify(true)
                  else run()
                  setConfirm(undefined)
                }}
              >
                {confirm === 'archive' ? t('确认归档', 'Archive schedule') : t('确认运行', 'Run once')}
              </button>
            </>
          }
        >
          <h3>{s.title}</h3>
          <ScheduleSources schedule={s} />
          <p>
            {confirm === 'archive'
              ? t(
                  '将停止定时触发并保留历史记录。恢复后需要重新启用。',
                  'Stop future triggers and keep the history. Enable again after restoring.',
                )
              : t(
                  '只运行一次，定时时间和启用状态保持不变。',
                  'Run once without changing the schedule or its current status.',
                )}
          </p>
        </Modal>
      )}
      <div className="block-title">
        <h2 className="flex">
          <History size={17} />
          {t('运行历史', 'History')}
        </h2>
      </div>
      <div className="dense-list">
        {history.map((r) => (
          <button key={r.id} className="menu-line padded" onClick={() => go('run', r.id)}>
            <Clock3 size={15} />
            {day(r.created, t)} {stamp(r.created)}
            <span className="cut">{r.title}</span>
            <span className="gap-fill" />
            <RunPill s={r.status} />
            <ChevronRight size={16} />
          </button>
        ))}
        {!history.length && <Blank title={t('尚未执行', 'No runs yet')} />}
      </div>
    </PageView>
  )
}
export function ScheduleEditor({ d }: { d: Dialog }) {
  const { t, lang, who, db, update, go, pop } = useApp()
  const orig = db.studio.schedules.find((x) => x.id === d.id && x.owner === who)
  const example = d.source ? JSON.parse(d.source) : undefined
  const [initialSchedule] = useState(() => JSON.stringify(orig))
  const [v, set] = useState<Schedule>(
    () =>
      orig || {
        id: uid(),
        owner: who,
        approvalId: example?.approvalId,
        title: example?.title ?? '',
        prompt: example?.prompt ?? '',
        tools: example?.tools ?? [],
        files: example?.files ?? [],
        format: example?.format,
        focus: example?.focus,
        lang: example?.lang || lang,
        kind: 'weekdays',
        day: 1,
        time: '09:00',
        ...scheduleSuggestion(example?.prompt ?? ''),
        enabled: false,
        next: 0,
      },
  )
  const [preview, setPreview] = useState(d.mode === 'preview')
  const [ok, setOK] = useState(false),
    [error, setError] = useState('')
  const patch = (p: Partial<Schedule>) => {
    set({ ...v, ...p })
    setOK(false)
  }
  const times = occurrences(v)
  const selected = scheduleFiles(db, v)
  const [confirmed, setConfirmed] = useState<Record<string, number>>(() =>
    d.mode === 'preview' ? (orig?.versions ?? {}) : {},
  )
  const versions = preview ? confirmed : selected
  const issues = scheduleIssues(db, { ...v, versions }, t)
  const invalid = !!issues.length
  const valid = v.title.trim() && v.prompt.trim() && times.length
  const save = (enabled: boolean) => {
    const result = update((data) => {
      const s = data.studio.schedules.find((a) => a.id === v.id)
      if (JSON.stringify(s) !== initialSchedule || (s && s.owner !== who) || s?.archived) return false
      const item = { ...v, versions, enabled, next: occurrences(v)[0] }
      if (enabled && (!ok || scheduleIssues(data, item, t).length)) return false
      if (s) Object.assign(s, item)
      else data.studio.schedules.unshift(item)
      event(
        data,
        who,
        enabled ? '启用计划' : '保存计划',
        enabled ? 'Schedule enabled' : 'Schedule saved',
        v.id,
      )
    })
    if (result) go('automations', v.id)
    else setError(t('计划或连接已变化，请重新核对。', 'Schedule or connection changed. Review again.'))
  }
  return (
    <Modal
      title={
        preview
          ? t('执行时间预览', 'Upcoming runs')
          : orig
            ? t('编辑计划', 'Edit schedule')
            : t('新建计划', 'New schedule')
      }
      onBack={preview ? () => setPreview(false) : undefined}
      footer={
        <>
          <button className="btn" onClick={preview ? () => setPreview(false) : pop}>
            {preview ? t('返回编辑', 'Back') : t('取消', 'Cancel')}
          </button>
          <button className="btn" disabled={!valid} onClick={() => save(false)}>
            {t('保存并暂停', 'Save paused')}
          </button>
          <button
            className="btn primary"
            disabled={!valid || invalid || (preview && !ok)}
            onClick={() =>
              preview
                ? save(true)
                : (() => {
                    setConfirmed(selected)
                    setOK(false)
                    setPreview(true)
                  })()
            }
          >
            {preview ? t('确认启用', 'Enable schedule') : t('预览时间', 'Preview times')}
          </button>
        </>
      }
    >
      {preview ? (
        <>
          <h2>{v.title}</h2>
          <p>{v.prompt}</p>
          {v.focus && (
            <p>
              {t('关键词', 'Keywords')} · {v.focus}
            </p>
          )}
          <ScheduleSources schedule={{ ...v, versions }} />
          <p className="hint">
            {t(
              '每次读取所选平台的当前快照。资料库文件换版后，计划会暂停并等待你核对。',
              'Each run uses the latest platform snapshots. File updates pause the schedule for review.',
            )}
          </p>
          <div className="time-list">
            {times.map((x) => (
              <div key={x}>
                <CalendarClock size={16} />
                {dateLabel(x, lang)}
              </div>
            ))}
          </div>
          <p className="hint">{Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
          <Toggle value={ok} onClick={() => setOK(!ok)}>
            {t(
              '允许按此计划读取所选本地快照，结果只给我看。',
              'Read selected local snapshots on this schedule and keep the result private.',
            )}
          </Toggle>
        </>
      ) : (
        <>
          <label className="form-group">
            {t('名称', 'Name')}
            <input
              data-first
              maxLength={72}
              value={v.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <label className="form-group">
            {t('工作要求', 'Brief')}
            <textarea
              readOnly={!!v.approvalId}
              rows={3}
              maxLength={4000}
              value={v.prompt}
              onChange={(e) => patch({ prompt: e.target.value })}
            />
          </label>
          <div className="control-bank">
            <select
              aria-label={t('频率', 'Frequency')}
              value={v.kind}
              onChange={(e) => patch({ kind: e.target.value as Schedule['kind'] })}
            >
              <option value="daily">{t('每天', 'Daily')}</option>
              <option value="weekdays">{t('星期一至五', 'Weekdays')}</option>
              <option value="weekly">{t('每周', 'Weekly')}</option>
            </select>
            {v.kind === 'weekly' && (
              <select
                aria-label={t('星期', 'Day')}
                value={v.day}
                onChange={(e) => patch({ day: Number(e.target.value) })}
              >
                {labels(lang).map((a, i) => (
                  <option key={i} value={i}>
                    {a}
                  </option>
                ))}
              </select>
            )}
            <input
              type="time"
              aria-label={t('时间', 'Time')}
              value={v.time}
              onChange={(e) => patch({ time: e.target.value })}
            />
            <select
              aria-label={t('交付语言', 'Output language')}
              value={v.lang}
              onChange={(e) => patch({ lang: e.target.value as Schedule['lang'] })}
            >
              <option value="zh">简体中文</option>
              <option value="en">English</option>
            </select>
          </div>
          <FormatFields options={v} patch={patch} />
          {v.approvalId && (
            <div className="notice">
              {t(
                '使用已批准的模板。工作要求和平台固定，资料与时间由你选择。',
                'Approved brief and platforms are fixed. Choose your own files and schedule.',
              )}
            </div>
          )}
          <Section title={t('只读来源', 'Read-only sources')}>
            <ScheduleSources schedule={{ ...v, versions: selected }} />
            {Object.values(selected).includes(0) && (
              <button
                className="link"
                onClick={() => patch({ files: v.files?.filter((id) => selected[id]) })}
              >
                {t('移除失效资料', 'Remove unavailable files')}
              </button>
            )}
            <SourcePicker
              tools={v.tools}
              onTools={(tools: Platform[]) => {
                if (!v.approvalId) patch({ tools })
              }}
              fixedTools={!!v.approvalId}
              files={v.files}
              onFiles={(files) => patch({ files })}
            />
          </Section>
        </>
      )}
      {invalid && (
        <div className="error">
          {issues.join(' · ')}　{t('可先保存为暂停。', 'You may save it paused.')}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </Modal>
  )
}
