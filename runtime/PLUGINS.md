# 管理 DSH 插件

完整节点使用数据目录下的 profile 子目录。首次启动会创建 package.json 和 cordis.patch.yml。后续启动保留用户配置。桥接和运行策略由随包的覆盖文件提供。默认使用内嵌 Node 执行随包 pnpm。只读模式和离线演示模式不提供真实的包安装能力。

通过 POST /v1/rpc 调用。先检查 runtime.handshake 的 dsh_plugins 能力，使用 plugin.list 返回的 bundles、entries 和 pendingApprovals。查看 profile.packageManager.source 确认当前使用的包管理器。

| 方法 | 参数和用途 |
| --- | --- |
| plugin.inspect | 用 name 查看目录中的包，或用 spec 检查其他来源。拒绝不兼容的包。 |
| plugin.install | 传入 name 或 spec。为每次安装指定唯一 requestId。第三方来源需在展示风险并获得确认后传 acceptRisk。 |
| plugin.update | 传入 name、version 和新的 requestId。检查更新步骤及 restore 结果。 |
| plugin.enable、plugin.disable | id 为包名或可切换条目的标识。 |
| plugin.remove | name 为可移除包的名称。卸载后重新读取列表。 |
| plugin.cancelInstall、plugin.waitInstall | 用 requestId 控制或查询安装。 |
| plugin.approval.resolve | 传 approvalId 及 decision，取值 allow 或 deny。仅在检查 pendingBuilds 并获用户允许后放行构建脚本。 |
| plugin.audit.list | 获取近期管理操作记录。 |

订阅 /v1/rpc/events 获取 plugin_log、plugin_install_state、plugin_update_state、plugin_approval 和 plugin_changed 事件。插件依赖审批与会话工具审批分开处理。主机重启后需要重新发起未完成的安装。

插件在宿主进程内运行，拥有该进程的权限。只安装信任的来源。客户端应同时检查 ok、application、target 和可选的 bundle。只有 applied 表示已在当前运行时生效。遇到 restart-required 时保存会话并重新启动宿主，随后检查列表。更新失败时检查 restore，再决定是否重装上一个已知版本。

在 runtime 目录执行以下命令，可使用隔离目录和本地测试包验证检查、安装、重启、禁用、启用及移除。

```sh
npm ci
npm run build
node --test test/plugin-profile.test.mjs
```
