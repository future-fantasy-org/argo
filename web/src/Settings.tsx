import { scanPreviews } from './previews'
import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Bell,
  Building2,
  Check,
  ChevronRight,
  CircleHelp,
  Database,
  Gauge,
  Globe2,
  KeyRound,
  Keyboard,
  Languages,
  Laptop,
  LockKeyhole,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserRound,
  WifiOff,
} from 'lucide-react'
import { useApp } from './app'
import { people, person } from './model'
import { event, used } from './studio'
import type { Pref } from './studio'
import { Avatar, Blank, Modal, Toggle, User } from './ui'
import { SearchBox } from './Panels'
import { download } from './Execution'
import { RuntimeSettingsPane } from './RuntimeSettingsPane'
export function Theme() {
  const { prefs } = useApp()
  useEffect(() => {
    const sys = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const root = document.documentElement
      root.dataset.theme = prefs.theme === 'auto' ? (sys.matches ? 'night' : 'day') : prefs.theme || 'day'
      root.dataset.scale = String(prefs.scale || 1)
      root.dataset.motion = prefs.motion ? 'reduce' : 'standard'
      root.dataset.compact = prefs.compact ? 'yes' : 'no'
    }
    apply()
    sys.addEventListener('change', apply)
    return () => sys.removeEventListener('change', apply)
  }, [prefs.theme, prefs.scale, prefs.motion, prefs.compact])
  return null
}
export function LockScreen() {
  const { lang, t, who, changeLang, lock, db, update, switchTo, go, org } = useApp()
  const [user, set] = useState(who)
  const [check, setCheck] = useState(false)
  const [address, type] = useState<string>(org.domain)
  const [error, setError] = useState('')
  const disabled = db.studio.disabled.includes(user)
  const revoked = db.studio.devices.includes(user)
  const submit = () => {
    if (!check) {
      if (address.trim().toLowerCase() !== org.domain) {
        setError(t('仅可使用演示地址 ' + org.domain + '。', 'Use the demo address ' + org.domain + '.'))
        return
      }
      setCheck(true)
      setError('')
      return
    }
    update((data) => {
      data.studio.devices = data.studio.devices.filter((a) => a !== user)
      event(data, user, '确认演示身份', 'Demo profile confirmed', user)
    })
    lock(false)
    switchTo(user)
    go('home')
  }
  return (
    <main className="lock-screen scroll">
      <button className="btn" onClick={() => changeLang(lang === 'zh' ? 'en' : 'zh')}>
        <Languages size={17} />
        {lang === 'zh' ? 'English' : '简体中文'}
      </button>
      <div className="login-card">
        <div className="logo-type">
          <img src="./argo.svg" alt="" />
          <strong>Argo</strong>
        </div>
        <h1>{check ? t('确认企业身份', 'Confirm profile') : t('企业登录', 'Organization sign-in')}</h1>
        <small>{t('本地身份演示 · 请勿输入真实凭据', 'Local demo only · no credentials required')}</small>
        {check ? (
          <>
            <div className="line-between">
              <User id={user} size={36} />
              <b>{org.name}</b>
            </div>
            <button className="link" onClick={() => setCheck(false)}>
              {t('更换账号', 'Change account')}
            </button>
          </>
        ) : (
          <>
            <label className="form-group">
              {t('演示企业地址', 'Demo domain')}
              <input value={address} onChange={(e) => type(e.target.value)} />
            </label>
            <label className="form-group">
              {t('演示账号', 'Profile')}
              <select value={user} onChange={(e) => set(e.target.value)}>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {t(p.role, p.title)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {(disabled || revoked || error) && (
          <p className="error">
            {error ||
              (disabled
                ? t('此账号已停用。请切换账号。', 'Profile disabled. Choose another.')
                : t('此设备登录已撤销，请重新确认身份。', 'Session revoked. Verify the demo profile again.'))}
          </p>
        )}
        <button className="btn primary" disabled={disabled || !address.trim()} onClick={submit}>
          {check ? t('确认登录', 'Confirm') : t('用企业账号登录', 'Continue with organization')}
          <ArrowRight size={16} />
        </button>
      </div>
    </main>
  )
}
export function Preferences({ start }: { start?: string }) {
  const {
    db,
    who,
    lang,
    t,
    space,
    go,
    show,
    prefs,
    setPrefs,
    pop,
    changeLang,
    lock,
    close,
    online,
    temporary,
    admin,
  } = useApp()
  const [section, choose] = useState(start || 'general')
  const [q, set] = useState('')
  const [data, edit] = useState<Pref>({
    ...prefs,
    lang: (() => {
      try {
        return ['zh', 'en'].includes(localStorage.getItem('argo.language') || '') ? lang : 'system'
      } catch {
        return lang
      }
    })(),
  })
  const [result, setResult] = useState('')
  const [reloading, reload] = useState(false)
  const items = [
    ['general', t('通用与语言', 'General'), Globe2],
    ['runtime', t('DSH 运行时与模型', 'DSH Runtime & Model'), KeyRound],
    ['start', t('启动与快捷键', 'Shortcuts'), Keyboard],
    ['look', t('外观与阅读', 'Appearance'), Palette],
    ['notify', t('通知提醒', 'Notifications'), Bell],
    ['login', t('账号与设备', 'Devices'), Laptop],
    ['privacy', t('隐私与存储', 'Privacy'), Database],
    ['status', t('连接与诊断', 'Diagnostics'), RefreshCw],
    ['usage', t('个人用量', 'Usage'), Gauge],
    ['about', t('关于与版本', 'About'), CircleHelp],
  ] as const
  const patch = (p: Pref) => edit({ ...data, ...p })
  const apply = () => {
    setPrefs(data)
    if (data.lang)
      changeLang(
        data.lang === 'system' ? (navigator.language.startsWith('zh') ? 'zh' : 'en') : data.lang,
        data.lang === 'system',
      )
    pop()
  }
  const keywords: Record<string, string> = {
    general: '语言 地区 企业 空间 english system language workspace organization',
    runtime: 'dsh runtime model api key base url byok worker pool 模型 密钥 接口 运行时',
    start: '发送 热键 启动 默认 快捷键 enter shortcuts startup',
    look: '深色 浅色 黑暗 模式 紧凑 放大 动画 dark light theme zoom motion',
    notify: '静音 静默 隐藏 消息 sound quiet alert',
    login: '设备 锁定 登录 退出 身份 登录 lock account sign out',
    privacy: '存储 清除 重置 空间 授权 storage reset',
    status: '网络 连接 诊断 服务 版本 connection network dsh',
    usage: '排队 预算 费用 队列 quota budget queue',
    about: '更新 版本 重启 重新加载 version update restart',
  }
  const matches = items.filter(([k, v]) =>
    (k + v + keywords[k]).toLowerCase().includes(q.trim().toLowerCase()),
  )
  const page = matches.find(([k]) => k === section) ?? matches[0]
  const bytes = new TextEncoder().encode(JSON.stringify(db)).length
  const diagnostics = {
    version: '0.2.0',
    storage: temporary ? 'memory' : 'local',
    network: online ? 'online' : 'offline',
    dsh: 'not connected',
    time: new Date().toISOString(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }
  return (
    <Modal
      title={t('个人设置', 'Settings')}
      wide
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button className="btn primary" onClick={apply}>
            {t('应用', 'Apply')}
          </button>
        </>
      }
    >
      <div className="preference-grid">
        <aside>
          <SearchBox placeholder={t('搜索设置', 'Search settings')} value={q} set={set} />
          <div className="preference-nav">
            {matches.map(([k, v, I]) => (
              <button
                key={k}
                className={'menu-line ' + (page?.[0] === k ? 'active' : '')}
                onClick={() => choose(k)}
              >
                <I size={16} />
                {v}
              </button>
            ))}
          </div>
        </aside>
        <div className="pref-page">
          {!page && <Blank title={t('没有匹配设置', 'No settings found')} />}
          <h3>{page?.[1]}</h3>
          {page?.[0] === 'runtime' && <RuntimeSettingsPane t={t} spaceId={space.id} />}
          {page?.[0] === 'general' && (
            <>
              <button className="team-row" onClick={() => show({ type: 'roles' })}>
                <Avatar id={who} size={38} />
                <span className="work-label">
                  <b>{person(who).name}</b>
                  <small>{space.name}</small>
                </span>
                <span className="gap-fill" />
                <ChevronRight size={15} />
              </button>
              <div className="form-group">
                <span className="flex">
                  <Languages size={17} />
                  {t('语言与地区', 'Language & region')}
                </span>
                <div className="language-list">
                  {(['system', 'zh', 'en'] as const).map((k) => (
                    <button key={k} aria-pressed={data.lang === k} onClick={() => patch({ lang: k })}>
                      {k === 'system' ? t('跟随系统', 'System') : k === 'zh' ? '简体中文' : 'English'}
                      {data.lang === k && <Check size={14} />}
                    </button>
                  ))}
                </div>
                <small>
                  {t(
                    '界面语言只影响本机，消息、交付和引用保留原文。',
                    'Only the interface changes. Messages, deliverables and citations retain their original language.',
                  )}
                </small>
              </div>
              <p className="hint">
                {diagnostics.timeZone} ·{' '}
                {new Date().toLocaleDateString(
                  data.lang === 'en' ? 'en-US' : data.lang === 'zh' ? 'zh-CN' : undefined,
                )}
              </p>
              <button className="menu-line" onClick={() => go('enterprise')}>
                <Building2 size={16} />
                {t('切换工作空间', 'Switch workspace')}
              </button>
              {admin && (
                <button className="menu-line" onClick={() => go('admin')}>
                  <ShieldCheck size={16} />
                  {t('管理后台', 'Admin')}
                </button>
              )}
              <button className="menu-line" onClick={() => show({ type: 'reset' })}>
                <RotateCcw size={16} />
                {t('重置演示数据', 'Reset demo data')}
              </button>
            </>
          )}
          {page?.[0] === 'start' && (
            <>
              <label className="form-group">
                {t('新窗口默认打开', 'Default page')}
                <select value={data.home || 'home'} onChange={(e) => patch({ home: e.target.value })}>
                  <option value="home">{t('工作台', 'Home')}</option>
                  <option value="today">{t('今天', 'Today')}</option>
                </select>
              </label>
              <Toggle value={data.quick !== false} onClick={() => patch({ quick: data.quick === false })}>
                {t('快捷面板', 'Quick panel')} · Alt + Shift + A
              </Toggle>
              <Toggle value={!!data.enter} onClick={() => patch({ enter: !data.enter })}>
                {t('用 ⌘ / Ctrl + Enter 发送', 'Send with ⌘ / Ctrl + Enter')}
              </Toggle>
              <p className="hint">
                {t(
                  '⌘ / Ctrl + K 全局搜索，Shift + Enter 换行。中文输入选词时不会发送。',
                  '⌘ / Ctrl + K searches. Shift + Enter adds a line. Selecting IME text never sends.',
                )}
              </p>
              <p className="hint">
                {t(
                  '快捷键仅在当前网页内生效。关页后不常驻，也不会主动唤醒设备。',
                  'Shortcuts work inside this page only. Closing it stops local scheduling.',
                )}
              </p>
            </>
          )}
          {page?.[0] === 'look' && (
            <>
              <label className="form-group">
                {t('外观', 'Theme')}
                <select
                  value={data.theme || 'day'}
                  onChange={(e) => patch({ theme: e.target.value as Pref['theme'] })}
                >
                  <option value="day">{t('浅色', 'Light')}</option>
                  <option value="night">{t('深色', 'Dark')}</option>
                  <option value="auto">{t('跟随系统', 'System')}</option>
                </select>
              </label>
              <Toggle
                value={data.scale === 1.15}
                onClick={() => patch({ scale: data.scale === 1.15 ? 1 : 1.15 })}
              >
                {t('放大正文', 'Larger reading text')}
              </Toggle>
              <Toggle value={!!data.compact} onClick={() => patch({ compact: !data.compact })}>
                {t('紧凑列表', 'Compact lists')}
              </Toggle>
              <Toggle value={!!data.motion} onClick={() => patch({ motion: !data.motion })}>
                {t('减少动态效果', 'Reduce motion')}
              </Toggle>
            </>
          )}
          {page?.[0] === 'notify' && (
            <>
              <Toggle value={data.notify !== false} onClick={() => patch({ notify: data.notify === false })}>
                {t('网页内运行完成提醒', 'In-app completion notices')}
              </Toggle>
              <Toggle value={!!data.quiet} onClick={() => patch({ quiet: !data.quiet })}>
                {t('静默提醒', 'Do not disturb')}
              </Toggle>
              <Toggle
                value={data.privacy !== false}
                onClick={() => patch({ privacy: data.privacy === false })}
              >
                {t('隐藏提醒中的标题', 'Hide titles in alerts')}
              </Toggle>
              <p className="hint">
                {t(
                  '静默不影响收件箱、未读和待办。不开启系统推送。',
                  'Silence notices without changing unread counts or requests. No system pushes.',
                )}
              </p>
            </>
          )}
          {page?.[0] === 'login' && (
            <>
              <User id={who} size={36} />
              <button className="menu-line" onClick={() => show({ type: 'device', id: who })}>
                <Laptop size={17} />
                WEB-{who.toUpperCase()}
                <ChevronRight size={14} />
              </button>
              <button className="menu-line" onClick={() => show({ type: 'organization' })}>
                <Building2 size={16} />
                {t('切换企业', 'Switch organization')}
              </button>
              <button className="menu-line" onClick={() => show({ type: 'roles' })}>
                <UserRound size={16} />
                {t('更换演示身份', 'Switch profile')}
              </button>
              <button
                className="menu-line"
                onClick={() => {
                  close()
                  lock(true)
                }}
              >
                <LockKeyhole size={16} />
                {t('锁定工作台', 'Lock workspace')}
              </button>
              <button
                className="menu-line"
                onClick={() => {
                  close()
                  go('home')
                  lock(true)
                }}
              >
                <KeyRound size={16} />
                {t('退出演示账号', 'Sign out')}
              </button>
            </>
          )}
          {page?.[0] === 'privacy' && (
            <>
              <div className="notice">
                <Database size={16} />
                {(bytes / 1024).toFixed(1)} KB ·{' '}
                {temporary ? t('仅内存', 'Memory only') : t('本地数据', 'Local data')}
              </div>
              <p>
                {t(
                  '同一浏览器下的演示身份共用存储。资料只导入文本快照，不持续读取文件。请勿输入敏感内容。',
                  'Profiles share this browser’s storage. Files are text snapshots with no ongoing access. Avoid sensitive data.',
                )}
              </p>
              <LocalPreviews />
              <button className="menu-line" onClick={() => go('platforms')}>
                {t('管理平台授权', 'Manage connections')}
                <ChevronRight size={15} />
              </button>
              <button className="menu-line" onClick={() => show({ type: 'reset' })}>
                <RotateCcw size={16} />
                {t('重置演示数据', 'Reset demo data')}
              </button>
            </>
          )}
          {page?.[0] === 'status' && (
            <>
              <p className="flex">
                {online ? <Check size={16} /> : <WifiOff size={16} />}
                {online ? t('浏览器在线', 'Browser online') : t('浏览器离线', 'Offline')}
              </p>
              <p>DSH · {t('未连接', 'Not connected')}</p>
              <p className="hint">
                {t(
                  '诊断只包含版本、存储类型、连接、时间和时区。',
                  'Only version, storage type, network, timestamp and timezone are included.',
                )}
              </p>
              <button className="btn" onClick={() => setResult(JSON.stringify(diagnostics, null, 2))}>
                {t('检查连接', 'Check connection')}
              </button>
              {result && (
                <>
                  <pre className="snapshot">{result}</pre>
                  <button className="link" onClick={() => download('argo-diagnostics.json', result)}>
                    {t('下载诊断', 'Download diagnostics')}
                  </button>
                </>
              )}
            </>
          )}
          {page?.[0] === 'usage' && (
            <>
              <h2>
                {used(db, who)} / {db.studio.limit || '∞'}
              </h2>
              <p>{t('今日已完成的平台调度次数 · 当前空间', 'Today’s completed runs in this workspace')}</p>
              <p>
                {t('排队中', 'Queued')} ·{' '}
                {db.studio.runs.filter((x) => x.who === who && x.status === 'queue').length}
              </p>
              <p className="hint">
                {t('模型费用与 DSH 用量暂无计量。', 'Model costs and DSH usage are unavailable.')}
              </p>
              <button className="link" onClick={() => go('panorama')}>
                {t('查看执行', 'View runs')}
              </button>
            </>
          )}
          {page?.[0] === 'about' && (
            <>
              <h2>Argo Web · {diagnostics.version}</h2>
              <p>
                {t(
                  '使用此浏览器的本地演示版。重新加载会保留已保存的工作，定时计划仅在网页打开时触发。',
                  'Local demo. Reloading preserves saved work. Schedules run only while open.',
                )}
              </p>
              <button className="menu-line" onClick={() => show({ type: 'onboard' })}>
                <CircleHelp size={16} />
                {t('开始使用', 'Get started')}
              </button>
              {reloading ? (
                <button className="btn primary" onClick={() => window.location.reload()}>
                  {t('确认重新加载', 'Confirm reload')}
                </button>
              ) : (
                <button className="btn" onClick={() => reload(true)}>
                  <RefreshCw size={15} />
                  {t('重新加载当前版本', 'Reload build')}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

function LocalPreviews() {
  const { org, who, db, t } = useApp()
  const [confirm, ask] = useState(false)
  const [result, done] = useState<ReturnType<typeof scanPreviews>>()
  const scan = scanPreviews(org.id, who)
  const size = (bytes: number) => (bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB')
  return (
    <div className="local-previews">
      <details>
        <summary>{t('交给助手的内容', 'What Argo receives')}</summary>
        <p>
          {t(
            '仅使用确认过的指令、所选文本与平台快照，在此网页内整理。不会持续读取文件或上传诊断。',
            'Only confirmed instructions, selected text and snapshots are processed here. No continuous file access or diagnostic uploads.',
          )}
        </p>
        <p>
          {t('企业策略', 'Policy')} ·{' '}
          {db.studio.paused ? t('已暂停执行', 'Runs paused') : t('允许本机处理', 'Local processing allowed')}{' '}
          ·{' '}
          {db.studio.rules.writes
            ? t('写回需单独审批', 'Writes require approval')
            : t('写回已关闭', 'Writes disabled')}
        </p>
      </details>
      <div className="line-between wrap">
        <strong>{t('本机预览', 'Local previews')}</strong>
        <small>
          {scan.free} · {size(scan.bytes)}
        </small>
      </div>
      <p className="hint">
        {t(
          '仅统计此标签页中本人在当前企业的临时行索引。再次打开资料会重新生成。',
          'Temporary line indexes for your profile and organization in this tab. They rebuild when files reopen.',
        )}
      </p>
      {confirm ? (
        <>
          <p>
            {t('可清理', 'Can clear')} {scan.free} · {size(scan.bytes)}　
            {t('使用中，跳过', 'In use, skipped')} {scan.busy}
          </p>
          <p>
            {t(
              '保留原文件、草稿、企业交付、执行记录及已下载内容。',
              'Files, drafts, deliveries, run history and downloads will stay intact.',
            )}
          </p>
          <div className="control-bank">
            <button className="btn" onClick={() => ask(false)}>
              {t('取消', 'Cancel')}
            </button>
            <button
              className="btn primary"
              disabled={!scan.free}
              onClick={() => {
                done(scanPreviews(org.id, who, true))
                ask(false)
              }}
            >
              {t('确认清理', 'Clear previews')}
            </button>
          </div>
        </>
      ) : (
        <>
          <button
            className="btn"
            disabled={!scan.free}
            onClick={() => {
              ask(true)
              done(undefined)
            }}
          >
            {t('清理本机预览', 'Clear local previews')}
          </button>
          {result && (
            <p role="status">
              {t('已清理', 'Cleared')} {result.free} · {size(result.bytes)}　{t('跳过', 'Skipped')}{' '}
              {result.busy}
            </p>
          )}
        </>
      )}
    </div>
  )
}
