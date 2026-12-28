import { DesktopNodePane, ModelKeyNotice } from './DesktopNodePane'
import { useEffect, useState } from 'react'
import {
  fetchPoolOverview,
  getDshBaseUrl,
  getProviderConfig,
  isDesktopHost,
  probeDshHealth,
  saveProviderConfig,
  setDshBaseUrl,
  testProviderConfig,
  type ArgoPoolSnapshot,
  type DshHealth,
} from './dshRuntime'

interface RuntimeSettingsPaneProps {
  t: (zh: string, en: string) => string
  spaceId: string
}

/**
 * Unified DSH runtime + BYOK (`Base URL` + `API Key` + `Model`) settings pane,
 * mounted inside bottom-left Settings (`Preferences`), matching macOS Settings.
 */
export function RuntimeSettingsPane({ t, spaceId }: RuntimeSettingsPaneProps) {
  const [endpoint, setEndpoint] = useState(getDshBaseUrl())
  const [health, setHealth] = useState<DshHealth | null>(null)
  const [pool, setPool] = useState<ArgoPoolSnapshot | null>(null)
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com/anthropic')
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState('deepseek-chat')
  const [statusMsg, setStatusMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const loadRuntimeState = async () => {
    const h = await probeDshHealth()
    setHealth(h)
    if (!h?.ok) {
      setPool(null)
      return
    }
    const [cfg, snap] = await Promise.all([
      getProviderConfig().catch(() => null),
      fetchPoolOverview(spaceId).catch(() => null),
    ])
    if (cfg) {
      setBaseUrl(cfg.baseUrl)
      setModel(cfg.model)
      setStatusMsg(
        cfg.configured
          ? t(`已配置（${cfg.protocol} · ${cfg.apiKeyMasked}）`, `Configured (${cfg.protocol} · ${cfg.apiKeyMasked})`)
          : t('待配置 API Key', 'API Key needed'),
      )
    }
    if (snap) setPool(snap)
  }

  useEffect(() => {
    void loadRuntimeState()
  }, [spaceId])

  const handleReconnect = () => {
    setDshBaseUrl(endpoint)
    void loadRuntimeState()
  }

  const handleSaveAndTest = async () => {
    setBusy(true)
    try {
      const saved = await saveProviderConfig({
        baseUrl,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        model,
      })
      setApiKey('')
      const check = await testProviderConfig()
      setStatusMsg(
        check.ok
          ? t(
              `已连通（${check.resolvedProtocol} · ${check.latencyMs}ms · ${saved.apiKeyMasked}）`,
              `Connected (${check.resolvedProtocol} · ${check.latencyMs}ms · ${saved.apiKeyMasked})`,
            )
          : (check.error || t('连接失败', 'Connection test failed')),
      )
      await loadRuntimeState()
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const desktopMode = isDesktopHost()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {desktopMode && <DesktopNodePane t={t} />}
      <div className="form-group">
        <span>
          {desktopMode
            ? t('当前节点 DSH 运行时', 'Selected DSH runtime')
            : t('本地 DSH 运行时地址', 'Local DSH Runtime Endpoint')}
        </span>
        {!desktopMode && (
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              placeholder="http://127.0.0.1:4310"
              style={{ flex: 1 }}
            />
            <button type="button" className="btn" onClick={handleReconnect}>
              {t('重新连接', 'Reconnect')}
            </button>
          </div>
        )}
        <small data-testid="runtime-host-status">
          {health?.ok
            ? t(
                `已连接 DSH ${health.dshVersion ?? ''} · 单宿主（1 Supervisor + ${pool ? `${pool.activeCount}/${pool.maxWorkers}` : 'N'} Worker 池）`,
                `Connected DSH ${health.dshVersion ?? ''} · Single host (Supervisor + ${pool ? `${pool.activeCount}/${pool.maxWorkers}` : 'N'} Worker Pool)`,
              )
            : desktopMode
              ? t('当前节点 DSH 运行时正在启动或重连中…', 'Selected DSH runtime starting or reconnecting…')
              : t('未检测到本地 DSH 运行时（运行 cd runtime && npm start）', 'Local DSH runtime offline')}
        </small>
      </div>

      <div style={{ height: 1, background: 'var(--line)' }} />

      <div className="form-group">
        <span>{t('模型接入（Base URL + API Key）', 'Model Configuration (Base URL + API Key)')}</span>
        <input
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="https://api.deepseek.com/anthropic"
        />
        <ModelKeyNotice t={t} />
        <input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={t('输入新的 API Key（留空保留已存密钥）', 'API Key (leave blank to keep existing)')}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={t('默认模型（如 deepseek-chat）', 'Default model')}
            style={{ flex: 1 }}
          />
          <button
            type="button"
            className="btn primary"
            disabled={busy || !health?.ok}
            onClick={() => void handleSaveAndTest()}
          >
            {busy ? t('测试中…', 'Testing…') : t('保存并测试连接', 'Save & Test')}
          </button>
        </div>
        {statusMsg && <small>{statusMsg}</small>}
      </div>
    </div>
  )
}
