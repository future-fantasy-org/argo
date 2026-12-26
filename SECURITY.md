# Security Policy / 安全策略

[English](#english) · [简体中文](#简体中文)

---

## English

### Reporting a Vulnerability

**Do not open a public GitHub issue for security vulnerabilities.**

Please report security issues privately using GitHub Private Vulnerability Reporting:

- https://github.com/future-fantasy-org/argo/security/advisories/new

Include as much detail as possible: affected platform/component, reproduction steps, potential impact, and any suggested fix.

### Response Targets

- **Initial acknowledgment**: within 72 hours
- **Triage & severity assessment**: within 7 days
- **Fix & coordinated disclosure**: depends on severity; critical issues are prioritized immediately

### Supported Versions

Security fixes target the latest state of the `main` branch and the most recent release tag once published.

### Core Security Boundaries

When auditing or reporting issues, please keep Argo's security model in mind:

- **Workspace Isolation**: Runtime file operations must remain canonicalized (`realpath`) inside the assigned session workspace directory. Any path traversal escaping the workspace is a high-severity vulnerability.
- **Permission & Sandbox Modes**: `readonly` mode must block write/shell/network tools at the runtime guard layer, not solely via system prompts.
- **Credential Storage**: LLM API keys and tokens must never be written into session workspaces, chat logs, SSE payloads, or committed files; they belong in OS secure storage (Keychain / Android Keystore / Windows Credential Manager) or process environment variables.
- **Local Runtime Auth**: Localhost HTTP/SSE runtimes must bind to `127.0.0.1` and protect endpoints with an ephemeral bearer token.

---

## 简体中文

### 漏洞上报方式

**请勿在公开 GitHub Issue 中披露任何安全漏洞。**

请通过 GitHub 私密漏洞上报渠道提交：

- https://github.com/future-fantasy-org/argo/security/advisories/new

请尽量附上：受影响的平台/模块、复现步骤、潜在影响范围以及修复建议。

### 响应时效目标

- **首次确认**：72 小时内
- **风险评估与分诊**：7 天内
- **修复与协同披露**：按严重程度排期，高危漏洞优先处理

### 核心安全边界

- **工作区隔离**：所有运行时文件操作必须经过 `realpath` 规范化并限制在当前会话隔离目录内，任何路径穿越均视为高危漏洞。
- **权限与沙箱守卫**：`readonly` 模式必须在运行时守卫层硬拦截写入、命令执行与外网工具，不能仅依赖提示词约束。
- **凭据安全**：大模型 API Key 与令牌严禁写入工作区、对话日志、事件流或版本库，必须存入系统安全凭据库（Keychain / Android Keystore / Windows Credential Manager）或进程环境变量。
- **本机运行时鉴权**：本地 HTTP/SSE 服务须绑定 `127.0.0.1` 并使用一次性 Bearer Token 保护接口。
