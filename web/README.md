# Argo Web

[文档中心](../docs/README.md) · [项目现状](../docs/STATUS.md) · [五端能力对照](../docs/verification/platform-matrix.md) · [DSH 运行机制](../docs/architecture/dsh-runtime-and-boundaries.md)

> [桌面统一 Electron 的迁移决策](../docs/architecture/electron-desktop.md)已采纳。这里维护浏览器和两端 Electron 共用的 React 工作台。保持浏览器可独立构建和部署。

迁移现有功能时对照 macOS 工作台。以下步骤验证独立浏览器模式，桌面候选包还要验证内置 DSH 与系统集成。

## 跑通一次交付

使用 Node.js 24 和 npm 11，先确保本机 DSH 已配置可用模型。从 Argo 根目录打开两个终端，分别启动运行时和 Web 开发服务。依赖已安装时可以跳过 `npm ci`。

```sh
cd runtime
npm ci
npm run build
npm start
```

```sh
cd web
npm ci
npm run dev
```

1. 打开[工作台](http://127.0.0.1:5173/)，确认已连接本地运行时 `http://127.0.0.1:4310`。
2. 在「Chats」选中「Main chat」，发送「本周完成 8 项测试，剩余 2 项等待样机。请写一份含进展、风险和下一步的周报，保存到 output/weekly.md」。输入框会把消息发给当前选中的对话。
3. 展开处理进度查看步骤。执行中可点「停止当前 Worker」。收到交付后，点文件名在右侧预览、编辑、保存或下载。画布支持 Markdown、HTML 和 CSV 预览。
4. 需要修改时，在原对话补充要求。核对文件后，在「待验收」状态点「签收完成本次交付」。

点顶部星舟打开「航海图」。「航程」提供活动记录和企业建议，「船舱」提供目标、审批记录、身份与记忆。采纳建议时可先编辑草稿，点「确认并开始执行」后才发起任务。

**数据范围**　当前身份和空间隔离用于本地演示。点击「基于授权来源生成建议」会把当前身份在该空间可读的全部资料正文提交给运行时。请使用非敏感样例。

## 默认工作台的本地示例

在[工作台](http://127.0.0.1:5173/#home)点「生成周报」，确认计划后可查看示例引用。平台连接使用本地快照，写回只更改本地副本，自动化仅在页面打开时运行。当前 Super Agent 的交付标准见[场景验收](../docs/verification/acceptance-scenarios.md)。

本地生成的单文件版 `output/Argo-Web.html` 可离线体验本地示例。开发服务和单文件版的浏览器数据各自保存，没有跨设备同步。两种打开方式都需要单独启动运行时才能使用 DSH 面板。

## Web 开发与检查

在 `web/` 目录运行以下命令。浏览器用例使用本机 Google Chrome，默认读取导出的 HTML。使用开发服务时可运行 `npm run test:agent -- --dev --only=dispatch,routing`。

| 命令 | 用途 |
| --- | --- |
| `npm run check` | TypeScript 静态检查 |
| `npm run build` | 检查类型并构建站点到 `dist/` |
| `npm run export:html` | 构建站点并生成单文件版 |
| `npm test` | 核对本地状态、权限、调度、预览与文本整理 |
| `npm run test:browser` | 回归消息、返工、验收和归档 |
| `npm run test:agent` | 回归工作台、资料、模板、审批和协作示例 |
| `npm run test:layout -- --both-themes` | 检查中英文、不同尺寸和主题下的布局 |

以上回归主要覆盖本地示例。验证 DSH 时，请按上面的交付步骤检查实际运行结果和文件内容。
