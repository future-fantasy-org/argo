import { createContext, useContext, useEffect, useState } from 'react'
import type { ArgoDesktopBridge, RuntimeNodeView } from '../../desktop/src/shared/bridge'
import { PluginPane } from './PluginPane'

export const desktop = (globalThis as { argoDesktop?: ArgoDesktopBridge }).argoDesktop
export type Translate = (zh: string, en: string) => string

export const DesktopNodeContext = createContext<RuntimeNodeView | undefined>(undefined)

export function ModelKeyNotice({ t }: { t: Translate }) {
  const node = useContext(DesktopNodeContext)
  if (!node) return null
  return (
    <small data-testid="model-key-destination" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>
      {node.kind === 'remote'
        ? t(
            `验证和保存时，模型密钥会发送到远程节点 ${node.url}。请确认你信任此节点。`,
            `The remote node at ${node.url} will receive and store your model key. Only proceed if you trust this node.`,
          )
        : t('模型密钥将保存在本机系统凭据库中。', 'Your model key is saved in this computer’s credential store.')}
    </small>
  )
}

export function DesktopNodePane({ t, setup = false }: { t: Translate; setup?: boolean }) {
  const [nodes, setNodes] = useState<RuntimeNodeView[]>([])
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const failed = t(
    '无法连接或保存节点，请检查地址、令牌和系统凭据库。',
    'Check the address, token and system credential store.',
  )
  useEffect(() => {
    desktop
      ?.listNodes?.()
      .then(setNodes)
      .catch(() => setNotice(failed))
  }, [failed])
  if (!desktop?.listNodes) return null
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setNotice('')
    try {
      await action()
      setNodes(await desktop.listNodes())
    } catch {
      setNotice(failed)
    } finally {
      setBusy(false)
    }
  }
  const save = async () => {
    const input = { name: name.trim(), url: url.trim(), token: token.trim() }
    setToken('')
    const result = await desktop.testNode(input)
    if (!result.ok) throw Error()
    await desktop.configureNode(input)
    setNotice(t('连接验证通过，已保存', 'Connection verified and saved') + ' · ' + result.latencyMs + ' ms')
    setName('')
    setUrl('')
  }
  return (
    <>
      <div className="form-group" style={{ margin: 0 }} data-testid="desktop-nodes">
        <span>{t('执行节点', 'Execution node')}</span>
        {nodes.map((node) => (
          <div key={node.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
              <strong>{node.kind === 'local' ? t('本机', 'Local') : node.name}</strong>
              {node.url && (
                <div>
                  <small>{node.url}</small>
                </div>
              )}
            </div>
            {node.active ? (
              <small>{t('当前节点', 'Selected')}</small>
            ) : (
              <>
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      if (
                        !window.confirm(
                          t(
                            '切换会断开当前节点，关闭本机运行时并重新加载工作区。请先保存编辑。',
                            'Switching disconnects the current node, stops any local host and reloads your workspace. Save edits first.',
                          ),
                        )
                      )
                        return
                      if (node.kind === 'remote' && !(await desktop.testNode({ nodeId: node.id })).ok)
                        throw Error()
                      await desktop.selectNode(node.id)
                    })
                  }
                >
                  {t('切换', 'Switch')}
                </button>
                {node.kind === 'remote' && (
                  <button
                    className="btn"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        if (
                          window.confirm(t('移除此节点及其凭据？', 'Remove this node and its credentials?'))
                        )
                          await desktop.removeNode(node.id)
                      })
                    }
                  >
                    {t('移除', 'Remove')}
                  </button>
                )}
              </>
            )}
          </div>
        ))}
        <details>
          <summary>{t('添加远程节点', 'Add remote node')}</summary>
          <div className="form-group">
            <input
              placeholder={t('节点名称', 'Node name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              placeholder="https://argo.example.org"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <input
              placeholder="Bearer token"
              type="password"
              autoComplete="new-password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={busy || !name.trim() || !url.trim() || !token.trim()}
              onClick={() => void run(save)}
            >
              {t('测试并保存', 'Test and save')}
            </button>
          </div>
        </details>
        {notice && <small role="status">{notice}</small>}
      </div>
      {!setup && <PluginPane bridge={desktop} t={t} />}
    </>
  )
}
