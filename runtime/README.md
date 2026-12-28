# `@futurefantasy/argo-runtime`

Standalone DeepSeek Harness (DSH) runtime for **Argo Super Agent** across **macOS, iOS, Android, Windows, and Web**.

## Architecture at a Glance

- **1 Runtime Host per Client, 1 Supervisor + N Pooled Worker Nodes**:
  Instead of spawning N separate OS / WebView runtime processes (which causes heavy memory overhead on desktop and OS kills on mobile), each client runs **one** runtime host containing:
  - **1 Super Agent (Supervisor / `Main chat`)** equipped with pool orchestration tools (`pool_dispatch`, `pool_list_workers`, `pool_inspect_worker`, `pool_send_worker`, `pool_stop_worker`).
  - **N Isolated Worker Nodes (`1..maxWorkers`)**, each with its own `argoSessionId`, `dshSessionId`, isolated `workspacePath`, lifecycle state, model override, and cancellation handle.
- **BYOK Zero-Config (`apiKey` + `baseUrl`, `dsh web`-style)**:
  No pre-existing `~/.dsh` or external agent server is required. Configure only `baseUrl` + `apiKey` (plus optional `model` / `protocol`), supporting both **Anthropic Messages-compatible** and **OpenAI Chat Completions-compatible** gateways.
- **Unified `Argo Protocol` (`argo-rpc` v1.0)**:
  Transport-agnostic JSON-RPC 2.0 request/response + strictly monotonic `seq` event stream (`argo.event`), identical across:
  - `POST /v1/rpc` & `GET /v1/rpc/events?fromSeq=<n>` (`macOS`, `Windows`, self-hosted `Web`)
  - `WKScriptMessageHandlerWithReply` + `URLSession` fetch bridge (`iOS` Headless `WKWebView`)
  - `WebMessagePort` + `OkHttp` fetch bridge (`Android` Headless `WebView`)
  - `MessagePort` + OPFS (`Web` static zero-backend `Worker`)

## Modules

| Path | Role |
| --- | --- |
| `src/protocol.ts` | Unified `Argo Protocol` (`argo-rpc` v1.0) types, error codes, capabilities, and `HostAdapter` seam (zero Node imports). |
| `src/kernel/config.ts` | BYOK `apiKey` + `baseUrl` store (masked view, URL normalization, protocol auto-detect, `/models` test). |
| `src/kernel/pool.ts` | Super-Agent `WorkerPoolManager` (bounded concurrency, queue drain, orchestration tool schemas, Starboat aggregate). |
| `src/kernel/router.ts` | Transport-agnostic JSON-RPC 2.0 router, monotonic `seq` ring buffer, ETag / truncated-write protocol guards. |
| `src/kernel/llmClient.ts` | Pure-JS Anthropic & OpenAI streaming-ready LLM client with tool-calling support over injected `HostFetch`. |
| `src/kernel/nodeAdapters.ts` | Node 24 KV + `0o600` secret file adapters for `host-node`. |
| `src/host-embedded/index.ts` | Zero-Node embedded runtime (`createEmbeddedArgoRuntime` + `createMemoryHostAdapter`) for `iOS`, `Android`, and static `Web`. |
| `src/plugin/index.ts` | Native DSH Cordis plugin exposing both legacy `/v1/*` and unified `/v1/rpc`, `/v1/config`, and `/v1/pool/*` endpoints. |

## Environment Variables (Optional Fallback)

```bash
ARGO_LLM_BASE_URL=https://api.deepseek.com/anthropic   # or https://api.openai.com/v1
ARGO_LLM_API_KEY=sk-...                                # or DEEPSEEK_API_KEY / OPENAI_API_KEY
ARGO_LLM_MODEL=deepseek-chat
ARGO_LLM_PROTOCOL=anthropic                            # optional: auto-detected from baseUrl
```

## Quick Commands

```bash
npm run build   # Compile TypeScript -> dist/
npm test        # Build + run all unit & embedded host tests
npm start       # Launch standalone Node DSH host on 127.0.0.1:4310
```

[自托管节点与跨节点派发](SELF-HOST.md)
[DSH 插件安装与审批](PLUGINS.md)
