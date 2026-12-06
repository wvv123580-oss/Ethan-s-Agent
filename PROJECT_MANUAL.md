# Ethan's Agent — 项目说明书与新会话接手指南

## 当前接手基线：v1.8.1

当前安装包为 `dist/Ethans-Agent-Setup-1.8.1-x64.exe`。现行界面为连续分栏的扁平工作区，历史章节中的浮岛、大圆角、零滚动条和旧发送方式不再作为实现要求。以下旧版本说明仅供追溯。

### UI 与流畅度约束

- `styles/workbench.css` 承载现行布局与共享令牌，后于 `globals.css` 加载。普通操作控件使用 4px 圆角，弹层外框 6px；停靠面板保持连续边界。仅状态圆点、进度条与语义开关保留圆形，不可把普通按钮和页签一并豁免。
- Portal 弹层挂在 `document.body`，必须独立覆盖 `.lg-popover`，不能仅依赖 `.work-layout` 后代规则。右栏组件自身也必须使用正确的圆角类和主题变量，不能以旧胶囊样式依赖全局兜底。
- 深色主题必须在 `:root[data-theme="dark"]` 以同等优先级覆盖旧 `--lg-*` 令牌，映射至 `--work-*`；否则旧深蓝背景和阴影会重新出现。禁止固定白底、黑字、浅蓝底和内联重投影绕过主题系统。
- 右栏页签滑块使用 100ms 位移反馈和无投影样式，内容区使用 `contain: layout style`。继续保留调宽时停用过渡、减少动态效果，以及流式正文不逐增量播放动画的约束。

### 当前架构与行为边界

- **发送链路**：`Composer` / `appStore` → `chat:send` → `SubmissionJournal` → ACP 控制阶段 → 同批正文阶段。`command` 与 `confirmedSkills` 为结构化字段，技能以 `<selected_skills>` 传入模型；普通文本不构成技能授权。命令请求成功不等于远端模式一定启用。
- **中断恢复**：`submissions.json` 保存阶段、签名和未完成附件；不明确的远端结果不自动重放。只有已确认命令成功、正文尚未发送的批次可接续；核对后可归档。新输入不会被旧批次完成回调清空。
- **任务工作流**：`WorkflowService` 保存 `workflow-v1` 检查点，提供目标、验收、步骤、阻塞、验证证据与修复预算。文件版本变化后证据需复核；依赖、忽略文件、环境及外部服务不在指纹完整性承诺内。
- **工具扩展**：`LocalBrowserService` 仅操作隔离本机同源页面；`project_lookup` 延迟加载 TypeScript 语言服务，当前不是完整语言服务器；子助手使用独立 Git worktree、共享预算和主会话权限。验证脚本按本机用户权限执行，不能将 worktree 描述为进程沙盒。
- **存储**：保留 SQLite 消息增量表、事务元数据和迁移备份；不得静默使用旧 JSON 或旧状态覆盖新历史。自定义 API 与 ACP 的上下文控制边界仍需分开说明。

### 已有验收记录

双端严格类型检查（`--noUnusedLocals`）零错误，Vitest **44 个测试文件、154 项测试全部通过**（含 `SubmissionJournal` / `WorkflowService` 损坏文件隔离恢复与 `project_lookup` 标识符定位回归）。v1.8.1 打包版完成三页签浅深主题圆角/底色/投影、四个主页面、14 个设置分区、草稿、终端、预览、窄窗口、动效和长回复检查；最终本机长回复样本的长任务记录为空。这不是全硬件性能保证。

验收脚本 `scripts/reliability-smoke.mjs` 提供 `--drawer-style`、`--surfaces`、`--responsive`、`--motion`、`--capabilities`、`--slash`、`--development` 和 `--postflight` 分支。v1.8.1 UI 记录位于 `dist/ui-181-smoke/`。能力和迁移限制详见 [v1.8 说明](docs/AGENT-CAPABILITIES-1.8.0.md)。

## 历史版本接手记录

> **v1.8.0**：统一发送由 `SubmissionJournal` 记录阶段，`controlOnly` ACP 请求不单独写聊天正文；无参数指令成功后自动发送同批正文与附件，替代历史版本的“留下草稿等待手动发送”。`WorkflowService` 管理检查点与验证预算，`LocalBrowserService` 提供隔离本机页面交互，`project_lookup` 延迟加载 TypeScript。子助手工具与验证权限复用主循环，不能自动写回或绕过审批。详见 [v1.8 能力说明](docs/AGENT-CAPABILITIES-1.8.0.md)。

> **v1.7.1 UI 约束**：Portal 弹层位于 `document.body`，不能只在 `.work-layout` 下定义统一样式。`workbench.css` 的 `.lg-popover` 及后代规则统一外框 6px、控件 4px 与主题投影；`.rounded-full` 保留圆形。禁止用固定白底、黑字或内联重投影替代主题令牌。`reliability-smoke.mjs --surfaces` 检查三类额度详情的浅深主题、圆角和 Escape 关闭。

> 当前版本 **v1.7.0**。消息存储位于 `storage/message-repository.ts`，执行与上下文检查位于 `AppStore` 和 `session:inspect`，开发任务编排位于 `agent/development-service.ts`，前端入口为 `SessionControlPanel.tsx`。`app_state_v2` 与消息行必须在同一事务中提交；不得静默回退到旧数据覆盖新的历史。详见 [开发工作流与迁移说明](docs/DEVELOPMENT-WORKFLOW-1.7.0.md)。

> 当前版本 **v1.6.1**：扁平布局不变，`workbench.css` 提供页面淡入、停靠面板过渡、窄屏检查器位移和减少动态效果分支。不得对流式正文逐增量添加入场动画；调宽时使用 `data-resizing` 禁用过渡。`scripts/reliability-smoke.mjs --motion` 验证动效属性、收起后交互与减少动态效果。

> 当前版本：**v1.6.0**。应用布局由 `ApplicationNav.tsx`、精简标题栏和 `App.tsx` 的连续工作区组织；`workbench.css` 已整体替换为扁平布局实现。指令拆分以无参数约束为准，不能因为后面有正文就绕过拆分。详见 [重构与验收记录](docs/FLAT-WORKSPACE-1.6.0.md)。

> 当前修复版本为 **v1.5.3**。历史章节中的旧版本号和旧视觉说明保留演进记录；当前修复与验收边界见 [可靠性验收记录](docs/RELIABILITY-1.5.3.md)。

> **文档用途**：本说明书面向后续开发者与新开的 AI 协作会话，完整记录 **Ethan's Agent** 的产品定位、不可违背的业务约束、系统架构、模块地图、环境踩坑备忘、开发/测试/打包校验流程与演进路线，确保任何新会话阅读本文即可无缝接手开发。
>
> **当前版本**：`v1.8.1`（MIT License · Electron 35 + React 19 + TypeScript 5.8 + Tailwind CSS v4 + Vite 6）

## v1.5.2 静谧画室三栏浮岛、在线实时商场、极速冷启动与全文检索

- **静谧画室高层次视觉 & 浅色/深色主题**：移除高开销嵌套 `backdrop-filter` 与滚动层遮罩，采用冷雾三层独立浮岛（`#E5ECF6` / `#F1F5FA` / `#FFFFFF`）+ 钴蓝主色；`globals.css` / `workbench.css` 补齐 `[data-theme="dark"]` 完整深色令牌与暗色代码高亮，`main/index.ts` 启动窗口按已保存主题预着色防闪烁，支持设置页与 `Ctrl+K` 切换「浅色 / 深色 / 跟随系统」。
- **在线实时 MCP & 技能商场**：新增 `src/main/marketplace/service.ts` 与 `marketplace` IPC 域（`MARKETPLACE_FETCH_MCPS` / `MARKETPLACE_FETCH_SKILLS` / `MARKETPLACE_FETCH_SKILL_CONTENT`）：MCP 商场并行直连官方 MCP Registry + npm 实时关键词检索；技能商场免限流直连 Anthropic 官方 Skills + Awesome Claude Skills GitHub Raw 仓库，按需拉取 `SKILL.md` 预览与一键安装，内置 5 分钟缓存与离线精选兜底。
- **每轮开始自动重命名 + `rename_session` 主动工具**：`src/main/agent/title-generator.ts` 提供每轮开头即时命名（`applyTurnStartTitle`）、口头显式改名解析与轮末模型润色；新增 `src/main/tools/session.ts`（`rename_session` 低风险免审批工具），支持内置 Agent 随时主动改名，并受 `titleLockedByUser` 手工重命名锁保护。
- **冷启动提速、分包优化、即时中断与超长对话窗口化**：
  - `appStore.ts` `bootstrap()` 拆分为关键首屏路径（纯内存 Store 读取立即渲染）+ 后台异步水合；`store.ts` `setSessionStatus` 不再触发全量同步写盘。
  - `App.tsx` / `SessionView.tsx` 懒加载 5 大次级视图，`electron.vite.config.ts` 按 `vendor-react` / `vendor-markdown` / `vendor-icons` 拆分 chunk，业务主包压低至 `370.3 kB`；`ChatCanvas.tsx` 默认展示最近 48 条消息并支持自动展开高亮跳转。
  - `client.ts` `abortSession` 缩短强制解锁至 `350ms` 并拦截建连期中止；`store.ts` 新增 `searchSessionMessages` 与 `SESSION_SEARCH` IPC 接入 `Ctrl+K` 全文检索直达。
  - `RightDrawer.tsx` 精简为三栏（文件 / 实时流式命令 / 自动刷新预览器），监听 `workspaceChangeRevision` 自动刷新本地预览；修复长命令遮挡耗时、中间思考活跃态、Windows 路径 Diff 徽章匹配与长链接换行。
- **核心模块解耦**：提取 `src/main/acp/protocol-helpers.ts`、`src/renderer/stores/settings-slice.ts`、`src/renderer/utils/preview-paths.ts`；全量 Vitest **35 个测试文件 / 124 个用例**全部通过。

## v1.5.1 圆角与交互反馈

- `workbench.css` 统一圆角与交互时长，检查器关闭时延迟隐藏内容并立即移除投影。窄窗口使用圆角浮层，较宽窗口并排展收。
- 会话内容与工作区扫描分开读取。异步文件与规则读取绑定到当前会话和工作区，过期结果直接丢弃。

## v1.5.0 四页工作空间

- `App.tsx` 的主导航由 `primaryView` 和设置状态控制。切换主导航不会卸载会话工作区，已加载的对话、输入框和滚动位置可继续使用。打开会话、新建和分支都进入会话页。
- `components/workbench` 包含仪表盘和项目目录页，直接使用现有会话与工作区数据。新建项目会话时沿用每会话绑定目录的规则。
- `components/layout/SessionView.tsx` 组织历史、会话标签和检查器，`styles/workbench.css` 定义各页布局及共享材质。设置继续复用现有功能面板。

## v1.4.1 无参数斜杠指令

- ACP 指令解析保留 `acceptsArguments` 能力。无参数命令和正文分开提交，原会话草稿保留正文及附件；预检尚未收到引擎公告时也可单独执行 `/plan`。自定义模型的 `/compact` 走应用的上下文精简动作。

## v1.4.0 会话状态与聊天工作台

- `stores/drafts.ts` 管理会话草稿与本地持久化。工作区切换后旧目录的引用不会混入提交，发送请求被拒绝时保留草稿。选择快捷任务会先填入草稿。
- `utils/slash-input.ts` 独立处理光标处斜杠词元。`acp:session-commands` 映射到当前会话的 ACP 指令，读取指令不锁引擎，不替该会话发送用户消息。
- 本地送出的轮次 ID 贯穿 IPC 接收、ACP 或自定义模型执行、流式事件及落盘。ACP 的 `acpSessionNeedsHistory` 持久化恢复待办，避免新远端线程首次请求失败或先执行斜杠指令后，后续普通消息失去本地历史。旧会话的可选字段按原样兼容。

## v1.3.0 开发验收与长会话

- 自定义模型引擎通过 `review_local_page` 访问本地开发页，按 1320×840、960×640 或 390×844 渲染。预览使用临时 Electron 会话，限制跨源请求和非读取方法。截图只出现在独立的视觉模型请求中，审阅文字进入执行时间线。
- `review_workspace` 接收工作区相对路径和可选行段，在独立模型请求中并行审阅 1–3 项问题。子请求没有主会话历史、工具和写入能力；审慎模式会在提交截图或文件片段前请求批准。
- `contextCheckpoints` 将交接摘要与原始会话消息分别持久化。检查点以覆盖末尾消息 ID 和条数作锚，重试截断到锚之前会丢弃旧检查点。模型投影还会应用工具结果归档，系统规则和任务清单照常注入。

## v1.2.0 聊天工作台与执行链路

- `stores/stream-queue.ts` 按会话合并流式增量，由 `appStore.ts` 接收事件并协调异步读取。`stores/run-state.ts` 统一发送和重试的状态转换。
- 完成事件等待会话落盘数据与流式正文原子交接。完成读取与启动新一轮交错时，以正在进行的轮次为准。读取暂时失败时保留已显示的流式正文。
- `ipc/handlers/chat.ts` 统一按引擎分派执行，同一会话的重复 IPC 请求会被拦截。ACP 取消兜底绑定停止时的请求，避免稍后的新请求被旧定时器中止。
- 聊天正文和输入框对齐，发送与停止固定在右端。低于 1100px 时工作台以右侧叠层打开，宽屏并排显示。会话落盘后继续保持历史阅读位置。

## v1.1.0 的结构优化与稳定性加固

- **结构拆分**：主进程服务装配已提取到 `src/main/app/services.ts`，IPC 拆为统一依赖上下文、注册入口和 17 个业务域模块。工作区目录遍历独立于 Electron；前端状态契约和流式归约分别位于 `stores/app-state.ts` 与 `stores/live-stream.ts`。详细职责与修改入口见 [架构与修改导航](docs/ARCHITECTURE.md)。
- **ACP 会话无损恢复与流式无缝交接**：
  - `src/main/acp/client.ts` 在 `ensureAcpSession` 中优先利用持久化的 `session.acpSessionId` 按 `session/resume` → `session/load` 恢复远端线程上下文（按 `localSessionId` 并发去重）；网络波动、超时或子进程仍存活时的上游 `UNAVAILABLE` 绝不销毁或覆写原 `acpSessionId`；仅当远端明确不可恢复时降级 `session/new` 并通过 `buildAcpHistoryRecoveryPrompt` 回灌本地历史上下文；`abortSession` 新增 3 秒兜底取消防止网络卡死时无法解锁。
  - `src/renderer/stores/appStore.ts` 修复 `turn_complete` 提前清空 `liveStream` 且被慢速 `usage.quota` / 文件树扫描阻塞导致“输出内容凭空消失几秒再恢复”的问题：改为快速拉取 `session.get` 后原子切换 `liveStream -> activeSession`，后台刷新与配额探测完全解耦；同时保留 `error` 状态不被 `turn_complete` 抹掉，并支持无助手回复时的免重复重试。
- **验证状态**：双端 TypeScript 类型检查及 **30 个测试文件、93 个用例**全部通过。

---

## 1. 产品定位与核心原则（不可违背的约束）

**Ethan's Agent** 是一款开箱即用的跨引擎桌面智能助手（Agent Harness），核心设计哲学是 **“专业内核、小白体验”**：底层具备完整的代码/文件/办公文档/终端/联网/MCP 工程能力，表层界面保持极简克制、零配置智能化。

后续任何迭代都**必须坚守**以下 8 条核心原则：

1. **三引擎独立分支与不可逆锁定**
   - **Google 反重力（`antigravity-acp`）**、**Codex ACP（`codex-acp`）** 与 **自定义模型 API（`third-party-api`）** 是三条完全独立的执行分支。
   - **仅在新建空对话时**允许在三条分支之间切换；**一旦发出第一条消息，前后端双重永久锁定**（`engineLocked = true`），该会话后续不再允许切换引擎分支（如需切换需新建对话）。
2. **每个对话独立绑定专属工作区（Per-Session Workspace Binding）**
   - 工作区（本地文件夹）**不是全局共用**，而是**绑定到单个会话**（`session.workspaceId`）。
   - 新建对话默认不绑定目录（`ws-general`），用户可在输入框工具栏、欢迎页或右侧抽屉为**当前对话单独绑定、更换或取消绑定**任意本地文件夹，完全不影响其他对话。
   - 切换对话时，文件树、`@` 文件引用、Diff 审阅、项目规则/技能（`AGENTS.md` / `.agents/skills`）以及 Agent / ACP 的工作目录 `cwd` 自动同步为该对话绑定的工作区；若重绑目录，后端自动失效旧的 `acpSessionId` 以使下轮对话在新 `cwd` 下生效。
3. **零硬编码预设模型（Zero Preset Models）**
   - 严禁在内置服务商中写死陈旧的模型列表（如 `gpt-4o`、`claude-3.5` 等）。
   - Google 反重力分支从本机 `agy acp` 的 `configOptions` 实时拉取账号下全部模型；自定义 API 分支在用户保存密钥后自动调用 `/models` 拉取或由用户手动添加。
4. **思考强度自识别（Thinking Intensity Auto-Detection）**
   - ACP 分支直接映射协议下发的 `thought_level` / `reasoning_effort` 选项。
   - 自定义 API 分支通过“接口元数据 + 模型族启发式规则 + 用户单模型覆写（自动/开启/关闭）”三层识别；仅在当前模型支持深度思考时才在输入框显示思考深度调节器。
5. **全链路统一 Google RPC 报错**
   - 无论错误来自 Google ACP、第三方 API、MCP 还是本地系统，主进程全部归一化为标准 Google RPC 错误模型（`google.rpc.Status`：`code` / `status` / `message` / `hint` / `details`）。
   - 前端（`GoogleErrorCard`）默认展示通俗人话与解决建议，原始 JSON 详情折叠在「查看技术详情」内。
6. **扁平连续工作区与浅/深双主题视觉规范 & 去开发者化**
   - 遵循顶部 **v1.8.1 UI 与流畅度约束**：连续分栏扁平布局、4px 普通控件圆角、6px 弹层外框、可见滚动条与浅/深双主题语义令牌（`:root[data-theme="dark"]` 统一覆盖 `--lg-*` → `--work-*`），严禁引入高开销 `backdrop-filter`、固定白底/黑字或绕过主题系统的内联重投影。
   - 思考过程与执行步骤默认折叠（点击展开）；输入框底部工具栏在窄窗口下自适应折行，确保零重叠；**避免刻意开发者标注**（不要重新引入 `NEW` / `ACP` / `API` / `builtin` / `零预设` / `DPAPI` / `Token 计数器` / 底部 IDE 状态栏等视觉噪点）；CLI 路径、启动参数、自定义请求头等全部收拢在默认折叠的「高级设置」手风琴中。
   - 保持全站无回弹柔顺动效（`cubic-bezier(0.25, 1, 0.5, 1)`），且每次大幅改动 UI 后需在宽屏（`1320×840`）与窄屏（`960×640`）下验收零重叠。
7. **零依赖自包含 Windows NSIS 安装包**
   - 必须保证主进程与渲染进程全部纯 JS 依赖被内联打包进 `out/`，打包后的 `Ethans-Agent-Setup-<version>-x64.exe` 在无 Node.js / 无 Git / 无任何编译环境的纯净 Windows 10/11 (x64) 电脑上可双击即装即用。
8. **每轮迭代同步文档、Git 提交与打包安装包**
   - 每次完成功能迭代后，更新 `README.md` 与本说明书并在本地 `main` 分支执行 `git commit`，随后务必执行 `pnpm.cmd dist:nsis` 打包最新离线安装包。

---

## 2. 技术栈与目录结构总览

### 核心技术栈
- **桌面壳**：Electron `35.x` + `electron-vite` `3.1` + `electron-builder` `25.1`（NSIS）
- **前端界面**：React `19` + TypeScript `5.8` + Tailwind CSS `v4` + Zustand `5` + `@phosphor-icons/react` + `react-markdown` / `remark-gfm` + `highlight.js` + `i18next` + `@fontsource-variable/{roboto,noto-sans-sc,roboto-mono}`（离线内置 Google 中英文与等宽字体）
- **AI & 协议**：原生 `agy acp` 与 `@agentclientprotocol/codex-acp`（JSON-RPC 2.0 over stdio）、`@anthropic-ai/sdk`、`openai`、`@google/genai`、`@modelcontextprotocol/sdk`
- **本地能力（纯 JS 零 C++ 依赖）**：`node:sqlite`（带原子 JSON 降级）、Electron `safeStorage`（Windows DPAPI 加密）、`diff`、`unpdf`、`mammoth`、`xlsx`、`@mozilla/readability` + `linkedom` + `turndown`
- **测试框架**：Vitest `3.2`

### 目录结构与核心模块地图

```text
Ethan's Agent/
├── electron.vite.config.ts        # 构建配置（主进程依赖全内联 + turndown domino 垫片插件）
├── electron-builder.yml           # Windows NSIS 零依赖离线安装包配置
├── build/                         # 应用图标（icon.ico / icon.png）
├── src/
│   ├── shared/                    # 主进程 & 渲染进程共享类型与 IPC 契约
│   │   ├── ipc-channels.ts        # 全部 IPC 通道名与 ElectronAPI 强类型定义
│   │   ├── marketplace-catalog.ts # 技能商场（12 套）与 MCP 服务商场（12 套）精选目录
│   │   ├── skill-templates.ts     # 精选开箱即用技能模板
│   │   └── types/                 # acp.ts / agent.ts / agent-preset.ts / diagnostics.ts / errors.ts / mcp.ts / memory.ts / provider.ts / schedule.ts / tool.ts / usage.ts / voice.ts / workspace.ts
│   ├── preload/
│   │   └── index.ts               # contextBridge.exposeInMainWorld('api', ...)
│   ├── main/                      # Electron 主进程
│   │   ├── index.ts               # 窗口/托盘生命周期、服务装配、启动后台静默连接 ACP
│   │   ├── acp/
│   │   │   ├── discovery.ts       # 跨平台自动扫描 Antigravity Desktop / agy CLI / codex-acp + Windows .cmd/.exe 包装解析与一键安装
│   │   │   ├── protocol-helpers.ts# 纯函数 ACP MCP 转换、configOptions/命令解析、历史回灌与衔接提示构建
│   │   │   └── client.ts          # 统一 ACP (Google 反重力 & Codex ACP) JSON-RPC 2.0 stdio 客户端、session/resume & load 无损恢复、350ms 即时中止、权限桥接与工作区改动 Diff
│   │   ├── marketplace/
│   │   │   └── service.ts         # 在线实时 MCP（官方 Registry + npm）与 Skills（Anthropic 官方 + Awesome Skills）拉取、缓存与离线兜底服务
│   │   ├── quota/
│   │   │   └── service.ts         # 反重力 (agy /usage)、Codex (~/.codex/auth.json + wham/usage) 与第三方 API 官方实时额度/余额服务（60s/5m 缓存）
│   │   ├── agent/
│   │   │   ├── loop.ts            # 第三方 API 主循环（自动压缩、瞬态退避重试、死循环守卫、只读并行、断点续跑）
│   │   │   ├── submission-journal.ts # 统一发送阶段持久化与损坏隔离恢复（不自动重放不确定指令）
│   │   │   ├── workflow-service.ts   # 可恢复任务检查点、工作区指纹核对与最多两轮验证修复预算
│   │   │   ├── development-service.ts# 独立 Git worktree 候选补丁协作、Diff 审阅与按组回滚
│   │   │   ├── context-builder.ts # 静态/动态分层系统提示构建、工作区 Rules/Skills/记忆/计划板注入
│   │   │   ├── context-window.ts  # 首尾智能截断、滑动窗口 Observation Masking、工具配对安全切分与 DoomLoopGuard
│   │   │   ├── workspace-snapshot.ts # OS/Shell 提示、项目技术栈、顶层目录树与 Git 状态快速快照
│   │   │   ├── permission-guard.ts# 权限模式（ask/standard/auto）与命令白名单拦截
│   │   │   ├── snapshot-manager.ts# 文件修改前快照与 Diff 生成、按文件/按轮次撤回
│   │   │   ├── title-generator.ts # 每轮开头即时命名、口头显式改名解析与本地标题提炼
│   │   │   └── compactor.ts       # 工具配对安全的 5 段式上下文交接压缩（含本地兜底）
│   │   ├── errors/
│   │   │   └── google-error.ts    # 全链路统一 Google RPC 错误归一化器
│   │   ├── diagnostics/
│   │   │   └── checker.ts         # 7 项一键系统诊断引擎与脱敏报告生成
│   │   ├── ipc/
│   │   │   ├── context.ts         # IPC 依赖契约与 ACP 管理器选择
│   │   │   ├── register.ts        # 18 个业务域的统一注册入口（含 marketplace 与 session 全文搜索）
│   │   │   └── handlers/          # 按工作区、会话、聊天、在线商场、模型、设置等业务域拆分
│   │   ├── mcp/
│   │   │   └── manager.ts         # MCP 客户端管理器（Stdio / SSE / Streamable HTTP）
│   │   ├── providers/
│   │   │   ├── registry.ts        # 厂商注册表、连通性测试、实时拉取 /models
│   │   │   ├── normalization.ts   # 跨厂商消息块归一化
│   │   │   ├── thinking-detector.ts # 思考强度自识别引擎
│   │   │   └── adapters/          # anthropic.ts / openai-compatible.ts / gemini.ts
│   │   ├── scheduler/
│   │   │   └── runner.ts          # 后台定时任务调度器（30s 心跳触发、立即执行与状态持久化）
│   │   ├── shims/
│   │   │   └── domino.ts          # 替换 turndown 动态 require('@mixmark-io/domino') 的纯 JS linkedom 垫片
│   │   ├── storage/
│   │   │   ├── store.ts           # AppStore（SQLite 元数据 + 迁移备份）
│   │   │   ├── message-repository.ts # SQLite 增量消息表 + FTS5 全文索引
│   │   │   ├── atomic-file.ts     # 跨平台原子写盘工具（含 Windows EPERM/EBUSY 兜底）
│   │   │   └── secret-vault.ts    # Electron safeStorage (DPAPI) 加密密钥库
│   │   ├── tools/                 # registry.ts / fs.ts / plan.ts / session.ts / project-index.ts / candidate-tools.ts / shell / docs / memory.ts / web/{search,fetch,local-page-review,browser-interaction}.ts
│   │   ├── workspace/
│   │   │   └── preview-server.ts  # 仅监听本机回环的受限 HTML 静态预览服务（退出时优雅关闭）
│   │   └── voice/
│   │       └── transcriber.ts     # 兼容 OpenAI /audio/transcriptions 的纯 fetch 音频转写服务
│   └── renderer/                  # React 渲染进程
│       ├── App.tsx                # 主布局、主题同步、视图懒加载、事件订阅与快捷键
│       ├── stores/                # appStore.ts / settings-slice.ts / app-state.ts / live-stream.ts / stream-queue.ts / run-state.ts / drafts.ts
│       ├── styles/                # globals.css & workbench.css（冷雾浅色/深色双主题令牌、无回弹动效与亮/暗双色代码高亮）
│       ├── utils/                 # highlight.ts / tool-labels.ts / preview-paths.ts / question-guide.ts / markdown-blocks.ts / slash-input.ts
│       └── components/
│           ├── layout/Titlebar.tsx        # 42px 极简顶栏 + 统一系统/对话标签栏 + 快捷绑目录与抽屉开关
│           ├── sidebar/Sidebar.tsx        # 256px 暖灰侧栏（搜索+新建/按项目或时间分组/左下角反重力 & Codex 双实时额度入口）
│           ├── quota/QuotaPopoverButton.tsx # 反重力 / Codex / API 三模式独立额度浮层（5h/周进度条、重置倒计时、一键终端与刷新）
│           ├── chat/
│           │   ├── ChatCanvas.tsx         # 三引擎欢迎页、对话头+对话/轨迹双视图、文件软胶囊、悬浮回到底部
│           │   ├── ExecutionTimeline.tsx  # 默认折叠的无边框执行时间线（单行摘要+左竖导轨+中文语义工具行+居中脉冲点）
│           │   ├── TurnRollbackBar.tsx    # 每轮内联文件改动摘要条与一键「回滚到这一轮之前」
│           │   ├── Composer.tsx           # 响应式防重叠输入框（+统一菜单/紧凑权限/环形上下文占用/模型/思考/语音/润色魔棒/圆形发送）
│           │   ├── StreamingMarkdown.tsx  # 围栏安全分段缓存流式 Markdown 渲染器
│           │   ├── GoogleErrorCard.tsx    # 通俗提示 + 可折叠 Google RPC 技术详情卡片
│           │   ├── ApprovalCard.tsx       # 工具/命令/ACP 权限审批卡
│           │   ├── CodeBlock.tsx          # 语法高亮代码块 + 一键复制
│           │   └── AnsiText.tsx           # 终端 ANSI 颜色渲染
│           ├── drawer/RightDrawer.tsx     # 默认收起的 4 页签工作区抽屉（文件变动/项目文件/运行记录/网页预览）
│           ├── settings/
│           │   ├── SettingsView.tsx       # 4 分组 14 项设置中心
│           │   ├── TasksSettingsPanel.tsx # 定时任务增删改、开关、立即执行与结果对话跳转
│           │   ├── AcpSettingsPanel.tsx   # Google 反重力统一状态卡 + 一键安装 + 折叠高级路径设置
│           │   ├── AgentsSettingsPanel.tsx# 自定义助手角色预设与一键新建对话
│           │   ├── McpSettingsPanel.tsx   # MCP 服务商场（搜索/分类/表单配置安装）+ 已安装服务增删改连
│           │   ├── MemorySettingsPanel.tsx# 长期记忆管理、分类筛选、置顶与开关
│           │   ├── SkillsSettingsPanel.tsx# 技能商场（搜索/分类/指令预览/一键安装）+ 我的技能与项目规则
│           │   ├── VoiceSettingsPanel.tsx # 语音输入双模式配置与麦克风联调测试
│           │   ├── TerminalSettingsPanel.tsx # 终端环境、超时、环境变量与命令白名单管理
│           │   ├── UsageSettingsPanel.tsx # 用量统计 KPI、SVG 趋势图与模型分布
│           │   └── DiagnosticsSettingsPanel.tsx # 7 项环境体检、修复跳转与脱敏报告导出
│           ├── ui/
│           │   ├── CustomSelect.tsx       # 全站手写 Portal 下拉选择器（防裁切/键盘导航/自动翻转）
│           │   └── CustomCheckbox.tsx     # 全站手写极简黑白复选框（零系统原生控件）
│           └── command-palette/CommandPalette.tsx # Ctrl+K 全局快捷命令面板
└── tests/                         # Vitest 单元测试套件（44 个测试文件，154 个用例）
```

---

## 3. 关键业务机制详解

### 3.1 Google Antigravity Desktop 自动发现与 ACP 静默连接
- `src/main/acp/discovery.ts` 自动探测：
  1. 本机 **Google Antigravity Desktop** 安装目录（Windows 含 `%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe` 等）与版本信息（实测本机识别 `v44.9.1`）。
  2. `agy` CLI 路径（优先 Desktop 内置 `bin/` → 系统 `PATH` → `%LOCALAPPDATA%\agy\bin\agy.exe`）。
- `src/main/index.ts` 与 `appStore.ts` 启动检测到 `agy` 后，在后台静默调用 `acpManager.connect(...)` 并预同步 `configOptions`（实测自动同步账号下 8 个实时模型与 4 档思考深度），用户打开应用无需任何配置即可开聊。
- 若本机尚未安装 `agy`，用户在「设置 → Google 反重力」可一键执行官方安装脚本。

### 3.2 每对话独立工作区绑定（v2.1.1 核心变更）
- **数据层**：每条 `SessionSummary` 持有独立的 `workspaceId`（默认 `'ws-general'` 表示纯聊天无绑定目录）。`Workspace` 表保存所有曾绑定过的本地路径目录记录（按规范化路径去重）。
- **状态与交互层**：
  - `Sidebar` 不再有全局工作区下拉框，直接展示全部历史对话，并在绑定了文件夹的对话标题下方以极简图标标注其专属文件夹名称（搜索框同时匹配标题与文件夹名）。
  - `Composer` 工具栏内置「绑定工作区 / `<文件夹名>`」浮层：可一键为**当前对话**选择本地文件夹、从最近文件夹快速绑定到本对话，或取消绑定（绝不改动其他对话）。
  - 切换会话或标签页时，`selectSession()` 自动将 `activeWorkspaceId`、`workspaceFiles`、`rules`、`skills` 切换为目标会话绑定的工作区。
  - 当通过 `SESSION_UPDATE` 修改某会话的 `workspaceId` 时，主进程同时调用 `store.updateSession`（清空 `acpSessionId`）和 `acpManager.invalidateSession(sessionId)`，确保下一次向 ACP 发消息时在新目录 `cwd` 下创建独立 ACP 会话。
  - `deleteWorkspace()` 若被调用，安全地将引用该工作区的会话重置为 `'ws-general'`，不销毁用户对话记录。

### 3.3 零依赖打包的关键技术细节（防踩坑！）
1. **`turndown` 的 `@mixmark-io/domino` 动态 `require` 陷阱**：
   - `turndown.es.js` 为 ESM 文件，内部硬编码了一句 `require('@mixmark-io/domino')`，Rollup 打包时不会自动重写 ESM 中的 CJS `require()`，导致打包进 `app.asar` 后在无 `node_modules` 机器上启动即弹 `Cannot find module '@mixmark-io/domino'` 崩溃！
   - **已解决**：通过 `src/main/shims/domino.ts`（委托已内联的 `linkedom` 实现 `createDocument`）+ `electron.vite.config.ts` 中的自定义 Vite `transform` 插件在构建时内联替换。
   - **注意**：本仓库绝对路径包含单引号（`Ethan's Agent`），任何在构建插件中拼接绝对路径生成 JS `import` 语句的地方**必须用 `JSON.stringify(absPath)`**，严禁手写单引号模板字符串！
2. **主进程外置白名单**：
   - `electron.vite.config.ts` 仅允许 `['electron', 'node:sqlite', 'original-fs']` 作为外部模块，其余全部打包进 `out/main/`。新增任何主进程 npm 依赖后，务必验证打包后无残余 `require('<pkg>')`。
3. **Windows PowerShell 5.1 环境注意**：
   - 本地 ExecutionPolicy 拦截 `pnpm.ps1`，命令行务必使用 **`pnpm.cmd`**。
   - PowerShell 5.1 不支持 `&&`，串行命令请用 `; if ($LASTEXITCODE -eq 0) { ... }`。
4. **打包后严禁仅凭 `HasExited` 判断启动成功**：
   - Electron 主进程未捕获异常弹窗会让单个崩溃进程常驻不退出！验证打包产物 `dist\win-unpacked\Ethan's Agent.exe` 时，必须同时检查：
     1. 进程数 `PROC_COUNT >= 3`（主进程 + GPU + 渲染进程正常拉起）
     2. 无标题包含 `"JavaScript error"` 的窗口（`ERR_DIALOGS=0`）。

---

## 4. 常用开发、测试与打包命令

> Windows PowerShell 5.1 请将 `pnpm` 替换为 `pnpm.cmd`。

```powershell
# 启动开发模式（Electron + Vite HMR）
pnpm.cmd dev

# 完整类型检查（主进程 tsconfig.node.json + 渲染进程 tsconfig.web.json）
pnpm.cmd typecheck

# 运行全部 Vitest 单元测试（当前 44 个文件 / 154 个用例）
pnpm.cmd test

# 构建生产包（输出至 out/）
pnpm.cmd build

# 打包零依赖离线 Windows NSIS 安装程序（输出至 dist/Ethans-Agent-Setup-<version>-x64.exe）
pnpm.cmd dist:nsis
```

---

## 5. 当前状态与后续迭代建议

### 已完成里程碑
- **v1.0–v1.3**：多厂商原生 SDK、流式工具循环、文件快照与 Diff 撤回、Office 文档解析、联网混合抓取、原生 MCP 客户端、会话分支/重试/导出。
- **v2.0–v2.0.2**：Google Antigravity ACP 原生接入、Desktop/CLI 自动发现与一键安装、双分支不可逆锁定、零预设动态模型、思考强度自识别、统一 Google RPC 报错、零依赖 NSIS 安装包、`@mixmark-io/domino` 垫片修复、多视图视觉零重叠验收。
- **v2.1.0**：极简黑白+科技蓝点缀视觉重塑、后台静默自动连接 ACP、保存 API 密钥自动拉取模型、去开发者术语、折叠高级设置。
- **v2.1.1**：每对话独立绑定专属工作区（移除全局工作区切换限制）+ 本项目说明书编写。
- **v2.2.0（阶段 1）**：长期记忆系统（全局/工作区隔离 + AI 自动记忆工具）、可视化技能中心 + `/` 快捷调用（含 4 套精选模板）、系统诊断引擎（7 项体检 + 脱敏报告）。
- **v2.3.0（阶段 2 + 高级感重塑）**：左侧栏 `264px` 三段式工作台重塑（快捷卡/最近工作区/置顶与内联重命名）+ 精工单色材质升级；自定义 Agents 角色预设、语音输入双模式、设置页 Token 用量统计与 SVG 趋势图、独立终端设置（超时/环境变量/白名单管理）、托盘图标加载修复。
- **v2.4.0（内测归档 · 质感跃迁版）**：去卡片化无边框执行时间线（`ExecutionTimeline`）+ 轮次内联文件改动与一键回滚条（`TurnRollbackBar`）、对话头 + 「对话 / 轨迹」双视图切换、正文文件蓝色软胶囊、统一顶栏系统/对话标签页、`256px` 去边框空气感侧栏（按项目/按时间分组 + 3px 蓝竖条选中态）、单行极简 Composer（`+` 统一菜单、迷你环形 SVG 上下文占用、提示词润色魔棒、圆形 `↑` 发送键）以及后台定时任务调度器（`ScheduleRunner` + `TasksSettingsPanel`）。
- **v1.0.0（智能内核与商场发布）**：版本号归整为 `1.0.0` 正式版；落地客户端智商放大（环境与项目全景快照 + 外置 `update_task_plan` 计划板与顶部进度条 + 静态/动态分层 Prompt）、上下文稳定性（首尾智能截断 + 滑动窗口 Observation Masking + 配对安全自动压缩）、长任务稳定性（429/503 指数退避重试 + `DoomLoopGuard` 死循环纠偏 + 纯只读工具批并行 + 断点一键续跑）、内置可搜索一键安装的 **技能商场** 与 **MCP 服务商场**、全站手写控件清零系统原生表单（`CustomSelect` + `CustomCheckbox`）以及离线内置 **Google Roboto / Noto Sans SC / Roboto Mono** 可变字体全家桶。
- **v1.1.0（当前正式版 · 三引擎、双官方实时额度、暖羊皮纸视觉与全栈稳定性加固）**：原生接入 **Codex ACP (`codex-acp`)** 与工作区基线 Diff/回滚，升级三引擎独立分支与不可逆锁定；新增 ACP `session/resume` / `session/load` 无损恢复与本地历史回灌兜底，彻底防网络波动丢失上下文；侧栏左下角常驻 **反重力额度（`agy -p /usage`）** 与 **Codex 额度（`~/.codex/auth.json` + `wham/usage`）** 双实时监控（含 5h/周进度条与重置倒计时，离线平滑回退本机统计）以及第三方 API 官方余额；rAF 帧级流式合并 + `turn_complete` 原子交接防闪烁 + `React.memo` 隔离 + 围栏安全 `StreamingMarkdown` + 智能粘底滚动；`ExecutionTimeline` 默认折叠思考与执行步骤并修复脉冲圆点裁切与层级；`Composer` 底栏响应式防重叠折行；升级暖羊皮纸与赤陶橙配色及新品牌图标；完成全代码库深度审计并根治前后端多项真实 Bug（**30 个测试文件 / 93 个用例**全通过）。

### 未来发展路线规划（`v1.1` → `v2.0`）
- **阶段 A（`v1.1` · 视觉表现力与本地知识增强）**：浅色/深色双主题与跟随系统切换、LaTeX 公式 / Mermaid 图表 / HTML 实时预览（Artifacts）、在线动态技能/MCP 商场目录同步。
- **阶段 B（`v1.2` · 多智能体协作与自动化闭环）**：轻量级 Subagent 只读调研分工、本地文档向量检索（Local RAG）、定时任务 + 技能 + 角色结构化工作流编排。
- **阶段 C（`v1.5` · 跨应用执行与电脑操控）**：可控浏览器可视化窗格操作、受权限守卫保护的桌面 GUI 自动化、系统级全局快捷唤起胶囊。
- **阶段 D（`v2.0` · 跨端互联与生态开放）**：手机局域网安全连接、IM 机器人（飞书/微信/Telegram）接入、单文件插件打包体系与静默自动更新。

### 已知小细节 & 推荐后续方向
1. **远程 Git 仓库配置**：
   - 当前仅维护本地 `main` 分支提交，尚未绑定远程 `origin` URL；用户提供 GitHub/GitLab 仓库地址后即可 `git remote add origin ... && git push -u origin main`。
2. **可选进阶体验**：
   - 支持更多开箱即用办公与生活场景模板（如合同审阅、表格汇总、周报生成）以及对话内直接拖拽本地任意文件/文件夹自动绑定。
