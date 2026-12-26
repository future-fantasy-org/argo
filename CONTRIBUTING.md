# Contributing to Argo / 参与贡献 Argo

[English](#english) · [简体中文](#简体中文)

---

## English

Thank you for your interest in contributing to **Argo**! By participating in this project, you agree to abide by our [Code of Conduct](./CODE_OF_CONDUCT.md).

### Developer Certificate of Origin (DCO)

Every commit **must** include a `Signed-off-by:` trailer certifying that you have the right to submit the code under the [Apache License, Version 2.0](./LICENSE) (DCO v1.1):

```bash
git commit -s -m "feat(runtime): add workspace etag check"
```

Our CI workflow checks every pull request commit for a valid `Signed-off-by:` line.

### Commit Convention

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat(<scope>):` new feature
- `fix(<scope>):` bug fix
- `docs(<scope>):` documentation only
- `refactor(<scope>):` code restructuring without behavior change
- `test(<scope>):` adding or updating tests
- `chore(<scope>):` tooling, CI, or maintenance

Recommended scopes: `runtime`, `protocol`, `macos`, `ios`, `android`, `windows`, `web`, `docs`, `ci`.

### Cross-Platform Consistency Rules

1. **Keep business state & view projections in `runtime/`**. Do not duplicate run-state machines, permission logic, or tool-call humanization across native clients.
2. **Dual reference platforms**: Desktop changes (`windows/`, desktop `web/`) should align with `macos/`; mobile changes (`android/`, mobile `web/`) should align with `ios/`.
3. **Follow `futurefantasy` naming**: NPM `@futurefantasy/argo-*`, Apple `com.futurefantasy.argo.*`, Android `com.futurefantasy.argo`, Windows `FutureFantasy.Argo`.

### Before Opening a Pull Request

Run the relevant checks locally:

```bash
# Runtime
cd runtime && npm test

# Web
cd web && npm run check && npm test && npm run build

# macOS / iOS core
cd macos && swift run ArgoCoreTests
cd ios && swift run ArgoIOSCoreTests

# Android
cd android && ./gradlew testDebugUnitTest assembleDebug

# Windows core
dotnet test windows/tests/Argo.Core.Tests/Argo.Core.Tests.csproj --configuration Release
```

**Never commit**: API keys, tokens, `.env` files, `local.properties`, machine-specific absolute paths, internal server IPs, or build artifacts (`node_modules/`, `.build/`, `dist/`, `build/`, `bin/`, `obj/`).

---

## 简体中文

感谢你参与 **Argo** 开源贡献！参与本项目即表示你同意遵守 [行为准则](./CODE_OF_CONDUCT.md)。

### 开发者原创声明（DCO）

每个提交**必须**使用 `git commit -s` 附带 `Signed-off-by:` 签名行，确认你有权在 [Apache License, Version 2.0](./LICENSE) 下提交该贡献（DCO v1.1）：

```bash
git commit -s -m "feat(runtime): 增加工作区 ETag 校验"
```

CI 会自动检查每个 Pull Request 的提交记录是否包含 `Signed-off-by:`。

### 提交信息规范

采用 [Conventional Commits](https://www.conventionalcommits.org/)：`feat` / `fix` / `docs` / `refactor` / `test` / `chore`，常用 scope 为 `runtime`、`protocol`、`macos`、`ios`、`android`、`windows`、`web`、`docs`、`ci`。

### 跨端一致性原则

1. **业务状态机与视图投影下沉 `runtime/`**：不要在各端原生 UI 中重复手写运行状态推导、权限判断或工具步骤翻译逻辑。
2. **双基准端对齐**：桌面端（`windows/`、桌面 `web/`）对照 `macos/`；移动端（`android/`、移动 `web/`）对照 `ios/`。
3. **统一 `futurefantasy` 命名**：NPM `@futurefantasy/argo-*`、Apple `com.futurefantasy.argo.*`、Android `com.futurefantasy.argo`、Windows `FutureFantasy.Argo`。

### 提交 PR 前自检

请按改动范围运行对应测试，并**严禁提交**任何 API Key、Token、`.env`、`local.properties`、本机绝对路径、内网/测试机 IP 或构建产物（`node_modules/`、`.build/`、`dist/`、`build/`、`bin/`、`obj/`）。
