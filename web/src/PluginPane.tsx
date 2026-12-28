import { useState } from 'react'
import type { ArgoDesktopBridge } from '../../desktop/src/shared/bridge'
import type { Translate } from './DesktopNodePane'

interface Inventory {
  bundles: {
    name: string
    installed: boolean
    optional: boolean
    installTarget?: { spec: string }
    enabled: boolean
    removable: boolean
    official: boolean
  }[]
  pendingApprovals: { approvalId: string; spec: string; pendingBuilds: string[] }[]
}
interface Result {
  ok: boolean
  application: string
}
export function PluginPane({ bridge, t }: { bridge: ArgoDesktopBridge; t: Translate }) {
  const [inventory, setInventory] = useState<Inventory>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = async (action?: () => Promise<Result | undefined>) => {
    setBusy(true)
    setMessage('')
    try {
      const result = await action?.()
      if (result)
        setMessage(
          result.ok && result.application === 'applied'
            ? t('已生效', 'Applied')
            : result.application || t('请检查插件状态', 'Check plugin status'),
        )
      const data = await bridge.rpc<Inventory>('plugin.list')
      if (!Array.isArray(data.bundles)) throw Error()
      setInventory(data)
    } catch {
      setMessage(
        t(
          '插件操作失败，请检查当前节点是否支持插件管理。',
          'Operation failed. Check plugin support on this node.',
        ),
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="form-group">
      <summary>DSH {t('插件管理', 'Plugins')}</summary>
      <button type="button" className="btn" disabled={busy} onClick={() => void refresh()}>
        {t('获取插件列表', 'Load plugins')}
      </button>
      <small role="status">{busy ? t('处理中…', 'Working…') : message}</small>
      {inventory?.pendingApprovals.map((item) => (
        <div key={item.approvalId}>
          <strong>
            {t('运行构建脚本', 'Run build scripts')} · {item.spec}
          </strong>
          <p>{item.pendingBuilds.join(', ')}</p>
          {(['deny', 'allow'] as const).map((decision) => (
            <button
              key={decision}
              type="button"
              className="btn"
              disabled={busy}
              onClick={() =>
                void refresh(async () => {
                  await bridge.rpc('plugin.approval.resolve', { approvalId: item.approvalId, decision })
                  return undefined
                })
              }
            >
              {decision === 'deny' ? t('拒绝', 'Deny') : t('允许', 'Allow')}
            </button>
          ))}
        </div>
      ))}
      {inventory?.bundles.map(
        ({ name, enabled, installed, removable, official, optional, installTarget }) => (
          <div key={name} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBlock: 6 }}>
            <small style={{ flex: 1, overflowWrap: 'anywhere' }}>{name}</small>
            {installed || optional ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  className="btn"
                  onClick={() =>
                    void refresh(() =>
                      bridge.rpc<Result>(enabled ? 'plugin.disable' : 'plugin.enable', { id: name }),
                    )
                  }
                >
                  {enabled ? t('停用', 'Disable') : t('启用', 'Enable')}
                </button>
                {removable && (
                  <button
                    type="button"
                    disabled={busy}
                    className="btn"
                    onClick={() => {
                      if (window.confirm(t('确认卸载', 'Remove') + ' ' + name + '?'))
                        void refresh(() => bridge.rpc<Result>('plugin.remove', { name }))
                    }}
                  >
                    {t('卸载', 'Remove')}
                  </button>
                )}
              </>
            ) : (
              official &&
              installTarget && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    void refresh(async () => {
                      const inspection = await bridge.rpc<{ status: string; official: boolean }>(
                        'plugin.inspect',
                        { name },
                      )
                      if (inspection.status !== 'accepted' || !inspection.official) throw Error()
                      if (
                        !window.confirm(
                          name +
                            ' · ' +
                            t(
                              '插件将以节点进程的权限运行。确认安装？',
                              'This plugin runs with host privileges. Install?',
                            ),
                        )
                      )
                        return
                      return bridge.rpc<Result>('plugin.install', { name, requestId: crypto.randomUUID() })
                    })
                  }
                >
                  {t('安装', 'Install')}
                </button>
              )
            )}
          </div>
        ),
      )}
    </details>
  )
}
