import { DesktopNodePane } from './DesktopNodePane'
import { useEffect, useState, type FormEvent } from 'react'
import { KeyRound, ShieldCheck } from 'lucide-react'
import {
  saveProviderConfig,
  testProviderConfig,
  type ArgoProviderConfigView,
  type ArgoProviderTestResult,
} from './dshRuntime'

interface DesktopMigrationStatusView {
  status: 'not_started' | 'in_progress' | 'completed' | 'rolled_back'
  reauthRequired?: Array<{ kind: string; reason: string; actionRequired: string }>
}

interface FirstRunSetupModalProps {
  t: (zh: string, en: string) => string
  initialBaseUrl: string
  initialModel: string
  onConfigured: (saved: ArgoProviderConfigView, check: ArgoProviderTestResult) => void
  onSkip: () => void
}

function readDesktopMigrationStatus(): Promise<DesktopMigrationStatusView | null> {
  const sys = (
    globalThis as unknown as {
      argoDesktopSystem?: { getMigrationStatus?: () => Promise<DesktopMigrationStatusView> }
    }
  ).argoDesktopSystem
  if (!sys?.getMigrationStatus) return Promise.resolve(null)
  return sys.getMigrationStatus().catch(() => null)
}

function redactSecret(text: string, secret: string): string {
  const trimmed = secret.trim()
  if (!trimmed) return text
  return text.split(trimmed).join('[REDACTED]')
}

/**
 * First-run BYOK model setup overlay for desktop Electron launches when no DSH API Key is configured.
 * Verifies connectivity before persisting the credential into the OS Keychain / DPAPI store.
 */
export function FirstRunSetupModal({
  t,
  initialBaseUrl,
  initialModel,
  onConfigured,
  onSkip,
}: FirstRunSetupModalProps) {
  const [baseUrl, setBaseUrl] = useState(initialBaseUrl || 'https://api.deepseek.com/anthropic')
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState(initialModel || 'deepseek-chat')
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [migrationReauth, setMigrationReauth] = useState(false)

  useEffect(() => {
    let alive = true
    void readDesktopMigrationStatus().then((status) => {
      if (!alive || !status) return
      if (status.status === 'completed' && (status.reauthRequired?.length ?? 0) > 0) {
        setMigrationReauth(true)
      }
    })
    return () => {
      alive = false
    }
  }, [])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const cleanUrl = baseUrl.trim()
    const cleanKey = apiKey.trim()
    const cleanModel = model.trim()

    if (!cleanUrl) {
      setErrorMsg(t('请填写模型服务 Base URL。', 'Please enter a model Base URL.'))
      return
    }
    if (!cleanKey) {
      setErrorMsg(t('请输入 DSH API Key。', 'Please enter your DSH API Key.'))
      return
    }

    setBusy(true)
    setErrorMsg('')
    try {
      const check = await testProviderConfig({
        baseUrl: cleanUrl,
        apiKey: cleanKey,
        ...(cleanModel ? { model: cleanModel } : {}),
      })
      if (!check.ok) {
        setErrorMsg(
          redactSecret(
            check.error || t('连接验证失败，请检查 Base URL 与 API Key。', 'Connection verification failed. Check Base URL and API Key.'),
            cleanKey,
          ),
        )
        return
      }
      const saved = await saveProviderConfig({
        baseUrl: cleanUrl,
        apiKey: cleanKey,
        protocol: check.resolvedProtocol,
        ...(cleanModel ? { model: cleanModel } : {}),
      })
      setApiKey('')
      onConfigured(saved, check)
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      setErrorMsg(redactSecret(raw, cleanKey))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      data-testid="first-run-setup"
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-run-setup-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: 'rgba(15, 23, 42, 0.48)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        style={{
          width: '100%',
          maxWidth: 480,
          background: 'var(--paper, #ffffff)',
          color: 'var(--ink, #111827)',
          border: '1px solid var(--line, #e5e7eb)',
          borderRadius: 16,
          padding: 24,
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.22)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: 'var(--tint, rgba(37, 99, 235, 0.1))',
              color: 'var(--accent, #2563eb)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <KeyRound size={18} />
          </div>
          <div>
            <h2 id="first-run-setup-title" style={{ margin: 0, fontSize: 17, fontWeight: 650 }}>
              {t('首次启动 · 配置模型接入', 'First-Run Setup · Model Configuration')}
            </h2>
            <div style={{ fontSize: 12.5, color: 'var(--muted, #6b7280)', marginTop: 2 }}>
              {t(
                '请确认当前节点后配置模型。输入 API Key 并验证连接即可进入工作台。',
                'Verify the selected node first. Enter your API Key and verify connection to start.',
              )}
            </div>
          </div>
        </div>

        <DesktopNodePane t={t} setup />
        {migrationReauth && (
          <div
            data-testid="first-run-migration-note"
            style={{
              fontSize: 12.5,
              lineHeight: 1.5,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--tint, rgba(37, 99, 235, 0.08))',
              border: '1px solid var(--line, #e5e7eb)',
              display: 'flex',
              gap: 8,
              alignItems: 'flex-start',
            }}
          >
            <ShieldCheck size={16} style={{ marginTop: 2, flexShrink: 0, color: 'var(--accent, #2563eb)' }} />
            <span>
              {t(
                '已从旧版客户端导入工作区与历史数据。为保护凭据安全，旧版密钥未导出，请在此重新输入 API Key。',
                'Workspaces and history were migrated from the legacy app. Legacy credentials were not exported for security—please re-enter your API Key.',
              )}
            </span>
          </div>
        )}

        <div className="form-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="first-run-base-url" style={{ fontSize: 12.5, fontWeight: 600 }}>
            {t('模型服务地址（Base URL）', 'Model Base URL')}
          </label>
          <input
            id="first-run-base-url"
            data-testid="first-run-base-url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.deepseek.com/anthropic"
            disabled={busy}
            style={{
              padding: '8px 11px',
              borderRadius: 9,
              border: '1px solid var(--border, #d1d5db)',
              background: 'var(--bg, transparent)',
              color: 'inherit',
            }}
          />
        </div>

        <div className="form-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="first-run-api-key" style={{ fontSize: 12.5, fontWeight: 600 }}>
            {t('DSH API Key', 'DSH API Key')}
          </label>
          <input
            id="first-run-api-key"
            data-testid="first-run-api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="sk-..."
            disabled={busy}
            style={{
              padding: '8px 11px',
              borderRadius: 9,
              border: '1px solid var(--border, #d1d5db)',
              background: 'var(--bg, transparent)',
              color: 'inherit',
            }}
          />
          <small style={{ fontSize: 11.5, color: 'var(--muted, #6b7280)' }}>
            {t(
              '密钥仅保存在系统钥匙串 / Windows 凭据保护中，不写入明文文件。',
              'Stored only in your OS Keychain / Windows Credential protection—never written as plaintext.',
            )}
          </small>
        </div>

        <div className="form-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="first-run-model" style={{ fontSize: 12.5, fontWeight: 600 }}>
            {t('默认模型', 'Default Model')}
          </label>
          <input
            id="first-run-model"
            data-testid="first-run-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="deepseek-chat"
            disabled={busy}
            style={{
              padding: '8px 11px',
              borderRadius: 9,
              border: '1px solid var(--border, #d1d5db)',
              background: 'var(--bg, transparent)',
              color: 'inherit',
            }}
          />
        </div>

        {errorMsg && (
          <div
            data-testid="first-run-status"
            role="status"
            style={{
              fontSize: 12.5,
              color: '#dc2626',
              padding: '8px 10px',
              borderRadius: 8,
              background: 'rgba(220, 38, 38, 0.08)',
              border: '1px solid rgba(220, 38, 38, 0.25)',
            }}
          >
            {errorMsg}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button
            type="button"
            className="btn"
            data-testid="first-run-skip"
            disabled={busy}
            onClick={onSkip}
          >
            {t('稍后配置', 'Configure later')}
          </button>
          <button
            type="submit"
            className="btn primary"
            data-testid="first-run-save-test"
            disabled={busy}
          >
            {busy ? t('验证中…', 'Verifying…') : t('保存并验证连接', 'Save & Verify')}
          </button>
        </div>
      </form>
    </div>
  )
}
