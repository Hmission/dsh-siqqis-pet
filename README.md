# dsh-siqqis-pet

在 DeepSeek Harness（DSH）里接上本机 **硅炁桌宠（Siqqis Pet）**：DSH 跑任务时，桌面小宠实时亮起「执行中 / 干完了 / 等你确认」，本地离线、静息 0 帧。

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。

![Siqqis Pet preview](https://raw.githubusercontent.com/Hmission/siqqis-pet/master/docs/assets/preview/preview-01.png)

## 安装

源码安装（无需 npm 账号）：

```bash
dsh plugin --profile web add github:Hmission/dsh-siqqis-pet
```

npm 包发布后也可用：

```bash
dsh plugin --profile web add dsh-siqqis-pet
```

安装后重启 `web` profile 使插件行生效。

## 先准备桌宠主程序

本插件只负责把 DSH 状态写到桌宠活动根，不包含 Electron 桌宠本体。请先从 GitHub Release 获取并解压硅炁桌宠：

- 发布页：<https://github.com/Hmission/siqqis-pet/releases/tag/v0.1.0>
- 默认包：`siqqis-pet-0.1.0.tar.gz`（含默认形象 `deepfash2q`）
- 解压后按包内 `install.md` 执行 `npm install && npm start`（或双击 `硅炁桌宠.exe`）

## 使用

安装插件并启用后，在 DSH 里对 Agent 说「帮我接上硅炁桌宠」，或直接让 Agent 调用工具：

| 工具 | 作用 |
|---|---|
| `siqqis_pet_connect` | 传入桌宠解压目录（或自动探测 `SIQQIS_PET_HOME` / `PET_ACTIVITY_ROOT` / 当前目录 / 常见目录），校验后保存到 `~/.siqqis-pet/plugin.json` |
| `siqqis_pet_report` | 手动写一条状态：`working / thinking / waiting / done / error / idle` |
| `siqqis_pet_status` | 读取当前连接状态与最新活动状态 |

连接后插件会自动监听 DSH 生命周期并写入桌宠活动根（`<root>/data/runtime/pet_activity.json` + `pet_activity_events.jsonl`，`platform=deepseek`）：

| DSH 触发 | 桌宠事件 | 状态 |
|---|---|---|
| `agent/created` | `SessionStart` | 上线了 |
| `agent/pre-step` | `UserPromptSubmit` | 收到指令 |
| `tools/result` | `PostToolUse` | 干活中 |
| `approval/request` | `PermissionRequest` | 等你确认 |
| `agent/turn-stopping` | `Stop` | 干完了 |
| `agent/error` | `PostToolUseFailure` | 出错了 |
| `agent/disposed` | `SessionEnd` | 下线了 |

也可以直接设置环境变量 `SIQQIS_PET_HOME`（或 `PET_ACTIVITY_ROOT`）指向桌宠根目录，省去 connect 步骤。

## 兼容与运行要求

- DSH：基于 Cordis 插件规范（`apply(ctx)` + `ctx.tools.register` + `ctx.on`），面向 `@deepseek-ai/*` 0.2+ 的 bundle 机制
- 操作系统：Windows 10/11（硅炁桌宠桌面主程序）；插件本身为纯 Node.js ESM，无原生依赖
- Node.js ≥ 20
- 权限：只读写本机文件（桌宠活动根与 `~/.siqqis-pet/plugin.json`）；不联网、不调用外部服务、不读取凭据

## 已知限制

- 插件不会下载或启动桌宠本体；需用户自行从 Release 安装并启动。
- 若 DSH 事件名或参数在未来版本变化，自动状态映射可能需要跟进；手动工具 `siqqis_pet_report` 始终可用。

## 开发与验证

```bash
npm test
```

## License

MIT（代码）。硅炁桌宠形象资产另按 `ASSETS_LICENSE` 授权，不随本插件分发。
