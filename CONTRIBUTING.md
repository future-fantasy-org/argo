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

### GitHub Projects → Feature Branch → Auto Release Workflow

Argo is engineered around a **GitHub-native delivery pipeline** (local platform builds are optional fallbacks):

1. **Pick or create a card on GitHub Projects** (backed by a GitHub Issue with `feature` + `platform:*` labels).
2. **Create a feature branch from the Issue** (`Create a branch` in the GitHub Issue sidebar), using the naming convention `feat/<issue-number>-<short-slug>`.
3. **Open a Pull Request into `main`** with a Conventional Commit title (e.g. `feat(macos): add canvas diff preview`), DCO-signed commits (`git commit -s`), and `Closes #<issue-number>` in the body.
   - `Project & Feature PR Automation` automatically labels `feat/*` PRs with `feature`.
   - `CI` runs all 5 platform checks automatically.
4. **Merge to `main` → Automatic Release**:
   - Merging a `feat:` commit or a PR labeled `feature` / `release` triggers [`Auto Release on Feature Merge`](.github/workflows/auto-release.yml).
   - It computes the next `0.x` SemVer version (`patch` by default; `minor` on `feat!:` / `BREAKING CHANGE` / `release:minor` label; skipped if `[skip release]` or `skip-release` label is present), creates `release/vX.Y.Z` + annotated tag `vX.Y.Z`, builds **macOS / Windows / Android / iOS** packages on GitHub runners, publishes the GitHub Pre-release with `SHA256SUMS.txt`, and comments the release link back onto the merged PR.
   - To enable automatic Issue/PR card enrollment into your GitHub Project board, set repo variable `PROJECT_URL` and secret `PROJECT_TOKEN` (fine-grained PAT with `project` write scope).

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

### GitHub Projects 卡片 → Feature 分支 → 自动发版流程

Argo 全流程依托 **GitHub 生态自动化交付**（本地构建仅作为可选调试手段）：

1. **GitHub Projects 卡片立项**：在看板建立 Feature 卡片并转为 Issue，打上 `feature` 与对应 `platform:*` 标签。
2. **从 Issue 拉取 Feature 分支**：在 GitHub Issue 右侧栏点击 `Create a branch`，按 `feat/<issue编号>-<简短名称>` 命名开发。
3. **提 PR 合入 `main`**：使用 Conventional Commits 标题（如 `feat(ios): 接入无头 DSH 运行时`），提交带 DCO 签名（`git commit -s`），正文写 `Closes #<issue编号>`；PR 自动触发 `CI` 与 `feature` 打标。
4. **合并即自动发版**：
   - 当 `feat:` 提交或带 `feature` / `release` 标签的 PR 合入 `main` 后，[`Auto Release on Feature Merge`](.github/workflows/auto-release.yml) 会自动递增 `0.x` 版本号（默认递增补丁位 `v0.2.0 → v0.2.1`；含 `BREAKING CHANGE` / `feat!:` 或 `release:minor` 标签则递增次版本 `v0.3.0`；带 `[skip release]` 或 `skip-release` 标签则跳过）。
   - 自动创建受保护的 `release/vX.Y.Z` 分支与 `vX.Y.Z` Tag，在 GitHub 云端并行构建 **macOS / Windows / Android / iOS** 安装包与 `SHA256SUMS.txt`，自动发布 GitHub Pre-release，并将发版链接回评到已合并的 PR 下。
   - 如需 Issue/PR 自动入看板，只需在仓库设置 Variable `PROJECT_URL` 和 Secret `PROJECT_TOKEN`（带 `project` 权限的 PAT）即可生效。

### 提交信息规范

采用 [Conventional Commits](https://www.conventionalcommits.org/)：`feat` / `fix` / `docs` / `refactor` / `test` / `chore`，常用 scope 为 `runtime`、`protocol`、`macos`、`ios`、`android`、`windows`、`web`、`docs`、`ci`。

### 跨端一致性原则

1. **业务状态机与视图投影下沉 `runtime/`**：不要在各端原生 UI 中重复手写运行状态推导、权限判断或工具步骤翻译逻辑。
2. **桌面工作台共享**。在 `web/` 实现 React 交互，在 `desktop/` 处理 Electron 系统能力。迁移期对照现有 macOS 工作台，按[桌面决策](docs/architecture/electron-desktop.md)分别验收两个包。移动端与窄屏 Web 对照 iOS。
3. **统一 `futurefantasy` 命名**：NPM `@futurefantasy/argo-*`、Apple `com.futurefantasy.argo.*`、Android `com.futurefantasy.argo`、Windows `FutureFantasy.Argo`。

### 提交 PR 前自检

请按改动范围运行对应测试，并**严禁提交**任何 API Key、Token、`.env`、`local.properties`、本机绝对路径、内网/测试机 IP 或构建产物（`node_modules/`、`.build/`、`dist/`、`build/`、`bin/`、`obj/`）。
