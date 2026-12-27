# AGENTS.md — Argo (`future-fantasy-org/argo`)

Standalone cross-platform **Super Agent** powered by **DeepSeek Harness (DSH)** across **macOS, iOS, Android, Windows, and Web**—every client deploys independently without an external agent server.

## Architecture & Naming Invariants

- **Single true runtime core & protocol**: All business state machines, session isolation, tool guards, step humanization, and view-state projection live in `runtime/` (`@futurefantasy/argo-runtime`, Cordis plugin `argo-runtime`), exposed over transport-agnostic **`Argo Protocol`** (`argo-rpc`, JSON-RPC 2.0 + typed `seq` event stream).
- **Single full execution host (`argo-host-node`) + downgraded `host-embedded`**:
  - `argo-host-node`: The **only** full DSH execution runtime (portable Node 24 + bundled `pnpm` + real `@deepseek-ai/dsh` Cordis kernel + `@deepseek-ai/dsh-plugin-manager`). Runs locally inside Electron desktop clients (Local-First) and 7×24 on cloud/self-hosted remote worker nodes.
  - `argo-host-embedded`: **Downgraded to lightweight chat / offline demo mode only** when no `argo-host-node` gateway is connected. Do NOT invest in WASM virtual Bash / QuickJS / Pyodide or claim it is a full DSH runtime on mobile.
- **Desktop unified Electron, Mobile pure native**:
  - Desktop (`macOS` / `Windows`): Build desktop features once in `web/` (React + TypeScript) for browsers and both Electron apps (`desktop/`, default release since v0.3.0). Read [the desktop decision](docs/architecture/electron-desktop.md) before touching desktop IPC, packaging, data migration or release workflows. Existing `macos/` and `windows/` remain fallback baselines until archived.
  - Mobile (`iOS` SwiftUI + `Android` Jetpack Compose): Keep **pure native UI**, abandon running full DSH locally on mobile, and focus on remote `argo-host-node` control, push approvals, and canvas review/sign-off (`ios/` is the touch reference).
- **`futurefantasy` org naming**: NPM `@futurefantasy/argo-*`, Apple `com.futurefantasy.argo.{macos,ios}`, Android `com.futurefantasy.argo`, Windows `FutureFantasy.Argo`.
- **Single runtime host + pooled worker nodes**: Each `argo-host-node` runs **1** DSH runtime host containing **1 Super Agent (Supervisor)** + **N isolated worker nodes** (`1..maxWorkers`) with independent sessions and workspaces, extensible via `Local / Remote` node routing and future ACP Client Adapter.

## Clean Code & Modular Structure

- **Strict layer separation**: Keep protocol contracts (`runtime/src/protocol.ts`), domain/kernel logic (`runtime/src/kernel/*`), host adapters (`host-node` / `host-embedded`), and UI views cleanly separated. Never import `node:*` modules inside shared kernel or `host-embedded` files.
- **No monolith files**: Decompose by single responsibility (router, config, pool, llmClient, workspace, store, views). Do not keep growing legacy monolithic files (such as `runtime/src/plugin/index.ts`); extract cohesive modules with clear interfaces instead.
- **Thin UIs, shared runtime projection**: Compute session stages, `allowedActions`, humanized step labels, and Starboat aggregates once in `runtime/` and bind declaratively in each platform's UI—never duplicate business state machines across clients.
- **Small, readable, self-documenting units**: Prefer short pure functions, explicit typed error codes over string matching, and focused view subcomponents (matching the desktop/mobile component parity map).
- **Zero hardcoded secrets**: Never commit, log, or echo plaintext API keys (`apiKey` is stored in host secret storage and exposed only as masked views).

### Context Pointers (Read When Needed)

- Documentation map (TOC) & current project status: `docs/README.md`, `docs/STATUS.md`
- Target 5-platform architecture, protocol domains, and phased roadmap: `docs/architecture/five-platform-architecture.md`
- DSH execution semantics, worker pool, BYOK config, session resume codes, and sandbox boundaries: `docs/architecture/dsh-runtime-and-boundaries.md`
- Product scope, workbench delivery flow, and Voyage drawer specs: `docs/product/README.md`
- Current per-platform implementation status and acceptance scenarios: `docs/verification/platform-matrix.md`, `docs/verification/acceptance-scenarios.md`, `acceptance/README.md`
- Before changing UI, follow [the five-client UI and interaction guide](docs/verification/ui-parity.md). During migration compare the live native macOS workbench for existing desktop behavior and the iOS app for narrow-screen interaction. Exercise relevant UI01–UI10 cases and document evidence.
- Human contributor & DCO guide: `CONTRIBUTING.md`

## Mandatory GitHub-Native Development Flow

All feature and bugfix work runs through **GitHub Projects + Issues + PRs + GitHub Actions**. GitHub CI is the authoritative build and release environment; local platform builds are optional fast-feedback fallbacks.

### 1. Start From a GitHub Projects Card (Create One If Missing)

Before writing code:
1. Check existing issues / project cards in `future-fantasy-org/argo`:
   ```bash
   gh issue list -R future-fantasy-org/argo --state open
   gh project list --owner future-fantasy-org
   ```
   *(If `gh project` reports missing `project` scope, ask the user to run `gh auth refresh -s project`.)*
2. **If no matching card exists**, create the GitHub Issue with `feature` (or `bug`) and the relevant `platform:*` label(s) (`platform:runtime`, `platform:macos`, `platform:ios`, `platform:android`, `platform:windows`, `platform:web`), then add it to the org Project board:
   ```bash
   gh issue create -R future-fantasy-org/argo --title "<concise title>" --label "feature,platform:<target>" --body "<scope & acceptance criteria>"
   gh project item-add <PROJECT_NUMBER> --owner future-fantasy-org --url <ISSUE_URL>
   ```
   *(When repo variable `PROJECT_URL` and secret `PROJECT_TOKEN` are set, `.github/workflows/project-card-flow.yml` enrolls new issues/PRs automatically.)*
3. **Done when**: An issue number `#N` exists with labels and is tracked on the GitHub Project board.

### 2. Create a Feature Branch From `main`

Create a linked branch from `#N` using `feat/<N>-<short-slug>` (or `fix/<N>-<short-slug>` / `chore/<N>-<short-slug>`):

```bash
gh issue develop <N> -R future-fantasy-org/argo --base main --name "feat/<N>-<short-slug>" --checkout
```

### 3. Implement, Sign Commits (DCO), and Open a PR

- Follow Conventional Commits (`feat(<scope>):`, `fix(<scope>):`, `docs:`, `refactor:`, `test:`, `chore:`, `ci:`).
- Sign every commit with DCO (`git commit -s` → `Signed-off-by:`).
- Open a PR targeting `main` with a Conventional Commit title and `Closes #<N>` in the body.
- `Project & Feature PR Automation` automatically tags `feat/*` PRs with `feature`; `.github/workflows/ci.yml` validates all 5 CI jobs (`hygiene`, `runtime`, `web`, `apple`, `windows-core`).
- **Done when**: PR is linked to `#N` and all 5 CI checks pass green.

### 4. Merge to `main` → Automatic Release

- Merging a `feat:` commit or a PR labeled `feature` / `release` into `main` automatically runs `.github/workflows/auto-release.yml`:
  1. Computes the next `0.x` SemVer tag (`v0.2.0` first, then `patch +1`; `minor +1` on `feat!:` / `BREAKING CHANGE:` / `release:minor` label; add `[skip release]` or `skip-release` label to skip).
  2. Cuts protected branch `release/vX.Y.Z` and annotated tag `vX.Y.Z`.
  3. Invokes `.github/workflows/release.yml` (`workflow_call`) to build **macOS** (`arm64` DMG + embedded Node 24/DSH), **Windows** (`x64` self-contained ZIP + embedded Node 24/DSH), **Android** (APK), and **iOS** (unsigned IPA + Simulator `.app.zip`) plus `SHA256SUMS.txt`.
  4. Publishes a GitHub Pre-release (`0.x`) and posts the release link back onto the merged PR.
- Merging also auto-closes `#N`, deletes the feature branch, and moves the GitHub Project card to `Done`.

## Non-Obvious Gotchas

- **Apple SwiftPM tests**: `macos` and `ios` define tests as `.executableTarget`, not `.testTarget`. Run `swift run ArgoCoreTests` (in `macos/`) and `swift run ArgoIOSCoreTests` (in `ios/`), never `swift test`.
- **Protected branches**: `main` (`protect-main`) and `release/*` (`protect-release-branches`) reject force-pushes (`non_fast_forward`); always push forward commits.
- **Clean public repo hygiene**: Keep secrets, `.env` / `.windows-test-server.env`, `android/local.properties`, personal paths, `mira/`, `output/`, `.agents/`, `.verify-artifacts/`, and build caches untracked (enforced by `.gitignore` and CI `hygiene`).
