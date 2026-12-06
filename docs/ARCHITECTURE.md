# 架构与修改导航

当前版本以 `package.json` 为准。本文描述当前源码结构；已安装程序只有在安装新构建后才会获得源码变更。

## 调用方向

`renderer/components → renderer/stores → window.api → preload → main/ipc/handlers → 业务服务`

`shared` 定义跨进程类型和通道，不依赖主进程或界面。渲染进程通过 preload 获取能力，不能直接导入主进程服务。IPC 负责参数转换、会话引擎路由与结果返回，执行逻辑由各业务服务负责。

## 主进程

| 位置 | 职责 |
| --- | --- |
| `src/main/index.ts` | Electron 窗口、托盘、启动与退出生命周期 |
| `src/main/app/services.ts` | 创建服务、注入依赖、注册内置工具；不创建窗口或启动后台任务 |
| `src/main/ipc/context.ts` | IPC 依赖契约和 ACP 管理器选择 |
| `src/main/ipc/register.ts` | 按固定顺序注册各业务域 |
| `src/main/ipc/handlers/` | window、workspace、session、chat、providers、execution、settings、mcp、acp、knowledge、diagnostics、agents、voice、usage、schedules、prompt、tools 共 17 个入口 |
| `src/main/workspace/file-tree.ts` | 目录树和相对路径搜索，无 Electron 依赖 |
| `src/main/acp/` | 反重力与 Codex 的发现、协议通信和会话执行 |
| `src/main/agent/` | 自定义 API 执行循环、上下文、权限和快照 |
| `src/main/agent/compactor.ts` | 以完整轮次为边界生成增量交接摘要，由存储层持久化检查点供模型投影使用 |
| `src/main/tools/web/local-page-review.ts` | 隔离 Electron 临时预览、同源读取、视口测量和截图 |
| `src/main/tools/workspace-review.ts`、`review-model.ts` | 读取定向文件片段、发起独立无工具模型请求并统计用量 |
| `src/main/storage/` | 会话与设置持久化、凭证加密 |

三个引擎分别执行，首次发送后锁定；每个会话独立绑定工作区。重绑时同时失效两个 ACP 管理器中的旧会话。更改这些行为时需要检查存储层、IPC 与前端状态三个位置。

## 渲染进程

| 位置 | 职责 |
| --- | --- |
| `src/renderer/stores/app-state.ts` | 全局状态、动作接口和界面状态类型 |
| `src/renderer/stores/live-stream.ts` | 无副作用的流式增量合并、首 Token 计时和思考段落归约 |
| `src/renderer/stores/stream-queue.ts` | 按会话缓冲增量和帧级提交，在终态和工具边界即时刷新 |
| `src/renderer/stores/run-state.ts` | 发送及重试的乐观状态、IPC 失败状态和忙碌状态判定 |
| `src/renderer/stores/drafts.ts` | 会话级草稿，独立持久化文字和图片，使用提交快照保护等待期间的新编辑 |
| `src/renderer/utils/slash-input.ts` | 依据光标识别并替换指令或技能，保留其余文字 |
| `src/renderer/stores/appStore.ts` | Zustand 状态、异步动作、事件分派和会话完成交接 |
| `src/renderer/components/` | 按 chat、drawer、settings 等功能组织的界面 |
| `src/renderer/components/layout/SessionView.tsx` | 会话历史、会话标签和检查器的页面结构 |
| `src/renderer/components/workbench/` | 工作台和项目目录，基于现有会话、工作区与运行状态 |

前端动作仍集中在 appStore，复杂界面组件也仍有较大文件。后续按具体功能拆分时应保持跨会话流式状态、异步序列保护和订阅生命周期完整，避免为缩短文件而拆散相关事务。

## 常见修改入口

| 任务 | 优先检查 |
| --- | --- |
| 新增跨进程能力 | shared/ipc-channels → 对应 handler → preload/index |
| 消息发送、重试、停止、审批 | handlers/chat → acp/client 或 agent/loop |
| 工作区绑定和文件定位 | handlers/session、handlers/workspace → storage/store → appStore |
| 模型发现与额度 | handlers/acp、handlers/providers、handlers/usage → acp、providers、quota |
| 技能和长期记忆 | handlers/knowledge → context-builder、storage |
| 添加运行时服务 | app/services → ipc/context → 对应 handler |
| 流式显示 | stores/live-stream → appStore → chat 组件 |

## 验证与发布

1. `pnpm.cmd typecheck` 检查两个进程的类型边界。
2. `pnpm.cmd test` 运行行为测试。`tests/ipc/registration.test.ts` 验证所有请求通道注册一次及三引擎路由；`tests/renderer/live-stream.test.ts` 验证计时、不可变更新和轮次隔离。
3. `pnpm.cmd dist:nsis` 构建生产资源及离线安装包。
4. UI 变更需检查 1320×840 和 960×640；打包启动检查应验证渲染子进程及无 JavaScript error 弹窗。

主进程纯 JS 依赖必须内联，保留 turndown/domino 垫片。源码路径含单引号，生成 JavaScript 导入路径时使用 JSON.stringify；这不适用于 shell 转义。

v1.2.0 的回归重点包括同一会话的执行互斥、相邻轮次的完成交接、读盘失败时的正文保留，以及 ACP 停止超时与下一请求的隔离。

v1.4.0 的回归入口包括应用重载后的草稿、当前会话的指令发现、轮次 ID 透传，以及 ACP 重建线程后首次提示失败再执行的上下文回灌。
