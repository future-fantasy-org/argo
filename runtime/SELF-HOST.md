# 自托管 Argo 节点

在已安装 Docker Compose 的主机上，从仓库根目录运行以下命令。示例在当前 shell 生成一个随机令牌。长期部署时，从凭据库向环境变量注入固定令牌。请勿把令牌写进仓库、命令行参数、URL 或日志。

```sh
cd runtime
export ARGO_RUNTIME_TOKEN="$(openssl rand -hex 32)"
docker compose up --build -d
```

容器以内置的非 root 用户运行。宿主机仅在回环地址 4310 端口接收连接。通过 HTTPS 反向代理或 Tailscale Serve 接入其他设备，保留 Authorization 请求头，关闭 SSE 响应缓冲。远程客户端填写代理的 HTTPS 基址和同一令牌。节点拥有执行工具的权限，只向受信任的设备分发凭据。模型服务地址和密钥在该节点上单独配置。

直接使用 Node 24 时，在 runtime 目录运行 `npm ci && npm run build && npm start`。默认绑定 127.0.0.1。绑定其他地址时必须设置至少 16 个字符的 ARGO_RUNTIME_TOKEN。直接终止 TLS 时，分别将 ARGO_RUNTIME_TLS_CERT 和 ARGO_RUNTIME_TLS_KEY 指向 PEM 证书链和私钥文件。没有 TLS 时只在隔离网络内运行，外部访问通过 HTTPS 代理。

## 验证与路由

下例在同一 shell 读取握手信息，避免打印令牌。

```sh
node --input-type=module <<'JS'
const response = await fetch('http://127.0.0.1:4310/v1/rpc', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + process.env.ARGO_RUNTIME_TOKEN, 'Content-Type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'runtime.handshake', params: {} })
})
if (!response.ok) throw Error(String(response.status))
const { result } = await response.json()
console.log(result.hostProfile, result.protocolVersion, result.latestSeq)
JS
```

在发起派发的节点调用下列 JSON-RPC 方法。所有请求均使用 Bearer 认证。

| 方法 | 参数与结果 |
| --- | --- |
| runtime.nodes.upsert | 传入 id、url、token，可附加 label。修改地址要重新提供凭据。 |
| runtime.nodes.list / runtime.nodes.probe | 列出节点，或按 id 核对远端握手。 |
| runtime.nodes.select | target 为 local 或 remote:名称，作为后续派发的默认目的地。 |
| pool.dispatch | prompt 必填。targetNode 显式覆盖默认目的地。为每次新任务生成独立的 idempotencyKey，网络重试沿用原键。 |
| runtime.nodes.remove | 按 id 删除远程配置。 |

派发结果中的 nodeId 标明执行节点。查看远端任务详情、订阅事件和后续操作时连接实际执行节点。远端转发显式指定 local，防止两台节点互相转发。

## 恢复与升级

每个数据目录只运行一个宿主。首次启动将旧 JSON 状态导入 argo.sqlite，旧文件保留。凭据由独立的宿主凭据适配器管理。备份前停止节点，复制整个数据卷，保留工作区、凭据和 WAL 文件。使用 `docker compose down` 停机可保留卷。

重连时以最后已处理的序号订阅 `GET /v1/rpc/events?fromSeq=N`。若游标早于握手返回的 eventLog 范围，先读取最新快照。通过 session.reconcile 传入 argoSessionId 检查运行状态。收到 verify_before_retry 时先核实工作区和外部操作的实际结果，避免重复执行。

### 容器重建验收

镜像将 DSH 的会话目录设为 `/data/dsh`，与 Argo 数据库和工作区一起保存在命名卷中。升级旧容器前，应先停止写入，备份数据卷及旧容器内的 `/home/node/.dsh`（如存在）。在删除旧容器前将原 DSH 目录的内容迁入卷内的 `dsh/`，保留文件权限并确保容器内的 node 用户可以读写。不要用空目录覆盖现有会话。备份可能包含凭据，按敏感数据保管。

在具备 Docker Compose、Node 24 和空闲回环端口 4310 的机器上，从仓库根目录运行以下检查。

```sh
bash runtime/scripts/check-self-host.sh
```

脚本为每次验收创建随机项目名和临时令牌。先构建并启动镜像，检查鉴权并写入测试数据。随后删除容器，保留数据卷，再从同一镜像启动新容器核对恢复结果。退出时只清理本次项目的容器和卷。日常停机请使用 `docker compose down`，带 `-v` 会删除数据卷。
