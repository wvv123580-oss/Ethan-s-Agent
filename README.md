# Ethan's Agent

## v1.8.1 · 右栏与控件一致性

当前发布版本为 **v1.8.1**，采用连续分栏的扁平工作区，支持浅色、深色与跟随系统。安装包：`dist/Ethans-Agent-Setup-1.8.1-x64.exe`；升级前请退出旧软件。

移除右栏文件、命令、预览器中的旧胶囊页签、圆形操作按钮和固定浅色底。普通操作控件统一 4px 圆角，弹层外框使用 6px 和轻投影，状态圆点、进度条与语义开关保留圆形。修复旧深色主题令牌优先级覆盖，使右栏、卡片、弹层沿用同一组背景、边框与阴影规则。

右栏页签滑块过渡从 280ms 缩短至 100ms，并增加布局隔离；保留面板展收、调宽时禁用过渡和系统减少动态效果分支。已完成打包版三页签浅深主题、四个主页面、14 个设置分区、窄窗口、动效与长回复回归。本机最终长回复样本未记录到超过 50ms 的主线程长任务，不代表所有机器与场景均不会卡顿。

### 当前能力与使用入口

- **统一发送**：指令、正文、附件与已确认技能一次提交。无参数指令先执行，成功后自动发送同批正文；无需手动再点发送。结果不明确时不自动重放，可在会话「执行与开发」核对或归档批次。
- **任务恢复与验证**：会话「执行与开发」展示检查点、阻塞、验证输出和文件版本。初次验证失败后最多两轮自动修复；主动继续可重置预算。单条命令通过不代表全部任务验收通过。
- **开发工具**：自定义 API 提供本机页面交互、截图审阅、JS/TS 符号定位与隔离工具型子助手；ACP 能力由对应运行时提供，客户端不把未知能力标成已支持。
- **受控协作**：最多三个任务、两个并发，候选补丁审阅后应用，不自动提交或合并。验证命令沿用主会话权限；Git worktree 不是操作系统沙盒。

能力限制与接口说明见 [v1.8 开发说明](docs/AGENT-CAPABILITIES-1.8.0.md)。当前基线实测双端 TypeScript（含 `--noUnusedLocals`）零错误、Vitest **44 个测试文件 / 154 项用例**全通过。以下历史版本章节仅保留演进追溯，涉及冲突时以本节与当前代码为准。

## v1.8.0 · 任务闭环与统一发送

指令、正文、附件与已确认技能一次提交；无参数指令执行成功后自动接续正文。新增可恢复任务检查点、有限修复与验证证据、本机页面交互、JS/TS 符号检索和受权限控制的工具型子助手；按引擎展示真实能力。详见 [能力、验收与边界](docs/AGENT-CAPABILITIES-1.8.0.md)。安装包：`dist/Ethans-Agent-Setup-1.8.0-x64.exe`。

## v1.7.1 · UI 一致性

额度详情、选择菜单与命令面板共用扁平弹层样式：6px 外框圆角、4px 控件圆角和浅层投影；浅深主题使用同一组令牌。保留状态圆点、进度条和开关的圆形语义，移除用量筛选与引导卡片遗留的固定浅色和重阴影。安装包：`dist/Ethans-Agent-Setup-1.7.1-x64.exe`。

## v1.7.0 · 执行与开发工作流

会话页新增「执行与开发」：查看运行记录、上下文恢复标记和交接摘要；在独立 Git 工作目录生成候选补丁，审阅 Diff、确认应用、关联命令与视觉验收并按组回滚。自定义模型支持最多三个独立任务、并发两个，每个输出上限 2000 tokens，不自动写回主工作区。

消息改为 SQLite 增量保存并建立全文索引；迁移保留旧状态与备份，损坏数据不会被静默清空。详见 [功能边界与验收说明](docs/DEVELOPMENT-WORKFLOW-1.7.0.md)。安装包：`dist/Ethans-Agent-Setup-1.7.0-x64.exe`。

## v1.6.1 · 扁平界面动效

页面与设置分区淡入 140ms；会话列表和检查器展开/收起 170ms，窄屏检查器使用位移与透明度过渡。补齐页签、列表选择与按钮反馈，拖动检查器宽度时停用过渡，系统“减少动态效果”会停用动画。流式正文和历史消息不增加逐字、交错或位移动画。

安装包：`dist/Ethans-Agent-Setup-1.6.1-x64.exe`。独立配置的动效验收结果保存于 `dist/motion-smoke/motion-report.json`。

## v1.6.0 · 扁平工作区重构

新增独立全局导航，重新组织连续的会话列表、正文与停靠检查器；工作台采用继续任务和最近会话清单，项目与设置使用索引式布局。移除浮岛外框与渐变主按钮，统一紧凑控件、细分隔线、浅深主题和可见滚动条。

修复 `/plan 需求`、`/plan需求`、多行正文及菜单选择的无参数指令发送：只执行命令，正文与附件留在当前草稿，由用户随后发送。ACP 输入区新增「规划」入口，仅发送指令，不把“已发送”误报成“模式已启用”。支持参数的其他命令继续原样提交。

安装包：`dist/Ethans-Agent-Setup-1.6.0-x64.exe`。验收说明见 [v1.6.0 重构记录](docs/FLAT-WORKSPACE-1.6.0.md)。

## v1.5.3 · 可靠性修复

保留现有冷雾白、钴蓝与三栏布局。会话终态持久化，重启时将遗留运行状态恢复为已中断；ACP 停止超时后隔离旧远端会话并保留历史回填标记。流式末段使用轻量文本，完成后排版 Markdown；自动标题使用本地提炼，不再额外调用模型。

本地 HTML 通过仅监听本机的受限预览服务加载，支持相邻 CSS/脚本，禁止访问应用桥接 API、工作区外文件与隐藏资源。市场安装固定已声明的包版本；不完整配置与依赖配套资源的技能不会静默安装。补充必填项、下载失败、请求头错误与参数编辑反馈。

验收范围和兼容性限制见 [可靠性验收记录](docs/RELIABILITY-1.5.3.md)。Windows 安装包：`dist/Ethans-Agent-Setup-1.5.3-x64.exe`。

## v1.5.2 · 在线实时商场、极速冷启动与全文检索

- **静谧画室高层次视觉 & 浅色/深色主题**：全站升级为冷雾三层独立浮岛（画布墙体 `#E5ECF6` → 侧岛 `#F1F5FA` → 纯白主舞台 `#FFFFFF`）+ 钴蓝（`#2563EB`）焦点，零 `backdrop-filter` 渲染开销；支持「浅色（默认）/ 深色 / 跟随系统」实时切换（设置中心与 `Ctrl+K` 均可切换，启动窗口按主题预着色零闪烁）。
- **在线实时 MCP 商场与技能商场**：
  - **MCP 商场**：并行直连 **MCP 官方注册表（`registry.modelcontextprotocol.io`）** 与 **npm 实时搜索**，输入任意关键词实时检索全网 MCP，自动映射 `npx` / `uvx` / `streamable-http` 与环境变量表单一键安装；
  - **技能商场**：免 API 限流直连 **Anthropic 官方 Skills** 与 **Awesome Claude Skills** 开源仓库，按需拉取 `SKILL.md` 预览与一键安装；均带 5 分钟缓存与离线精选兜底。
- **每轮自动重命名 + `rename_session` 主动工具**：每轮对话开始默认即时提炼标题，同时为内置 Agent 注册低风险 `rename_session` 工具（随时可主动改名），并支持口头显式改名与手工重命名锁定保护。
- **右侧精简三栏（文件 / 命令 / 预览器）与自动刷新**：命令页签支持无超时实时流式输出与进程树即时中断；预览器支持网页、本地 HTML（`file://` 直载 + 1280px 等比适配/1:1/源码切换）、图片、代码与 Markdown，并默认开启**文件改动自动刷新**；`.exe` 与其他文件调用系统默认程序打开。
- **全链路性能与响应提速**：
  - **冷启动分级水合**：首屏仅读取内存态立即渲染会话页，工作区文件树、ACP 自动探测连接、统计与额度全部后台异步补齐；`setSessionStatus` 不再触发全量同步写盘。
  - **前端并行分包 & 超长会话窗口化**：设置页、右侧抽屉、工作台、项目页与 `Ctrl+K` 全面懒加载，核心依赖拆分为 `vendor-react` / `vendor-markdown` / `vendor-icons`，业务主包压至 `370.3 kB`；单会话超 48 条自动折叠早期消息并在跳转时自动展开高亮。
  - **Agent 命令即时中断 & `Ctrl+K` 全局全文检索**：ACP 中断兜底缩短至 `350ms`、本地命令双通道秒杀进程树；`Ctrl+K` 支持跨全部历史会话正文关键词检索并直达具体消息锚点。
- **按时间输出与底部引导选择弹窗**：流式与历史消息均严格按时间顺序从上往下交替渲染思考、工具与正文，修复长命令遮挡耗时、中间思考活跃态与长链接换行问题；三引擎统一支持底部选择题引导卡片。
- **验证与开源就绪**：补齐 MIT `LICENSE`，双端 TypeScript（含 `--noUnusedLocals`）零错误，Vitest **35 个测试文件 / 124 个用例**全通过，离线安装包输出至 `dist/Ethans-Agent-Setup-1.5.2-x64.exe`。

## v1.5.1 · 圆角与交互反馈

- 统一按钮、列表与面板的圆角材质。检查器圆角包覆内容，关闭时不留下矩形投影。
- 主页面、设置分区、菜单和检查器使用短过渡，系统开启「减少动态效果」时跳过位移和等待。
- 打开或新建会话时先显示会话，文件树、规则与技能随后刷新。切换会话时丢弃旧工作区返回的文件。

## v1.5.0 · 四页工作空间

- **工作台**以卡片呈现可继续的会话、最近项目、会话与待处理项。首次打开时从新建会话开始。
- **会话**保留可收起的历史列表，把标签、导出和检查器整合进阅读区。跨页面返回会话时保留输入框和该会话的滚动位置。
- **项目**提供文件夹索引和项目会话清单，可直接添加或打开本地目录，并在指定工作区发起新会话。
- **设置**使用分组索引与独立表单区，返回时回到原来所在的页面。暖色、轻微凹凸和触感反馈贯穿各页，布局随页面用途变化。
- Windows x64 安装包输出至 `dist/Ethans-Agent-Setup-1.5.0-x64.exe`。

## v1.4.1 · 无参数斜杠指令

- 引擎声明无需参数的指令会单独发送，例如 `/plan`。正文、文件、图片与技能仍留在当前会话的草稿里，可以在命令返回后发送。
- 自定义模型的 `/compact` 同样与草稿分开执行。支持参数的原生指令继续接收输入内容。

## v1.4.0 · 会话可靠性与聊天布局

- 草稿按会话保存在本机，切换设置、会话或重启后可继续编辑。文件引用跟随原工作区，发送请求失败时保留草稿。图片持久化依赖本机存储空间。
- 输入框常驻「指令」。ACP 指令向当前会话获取；自定义模型支持 `/compact` 和已启用技能。补全以光标为准，选择原生指令时保留输入框里的参数和正文。
- ACP 重建线程后保留历史待恢复标记，直到普通提示词成功送达。回灌兼顾原始项目目标、最近决定、工作区和任务清单。发送、重试和流式事件共享轮次 ID。
- 聊天工作台沿用暖纸白与赤陶橙。欢迎区、快捷任务和输入框并拢，快捷任务先填草稿，历史对话标题旁可直接打开或绑定工作区。
- Windows x64 安装包输出至 `dist/Ethans-Agent-Setup-1.4.0-x64.exe`。

## v1.3.0 · 视觉验收、分层上下文与并行审阅

- **本地页面视觉验收**。自定义模型会话选用支持图片输入的模型后，可要求检查本地开发页的桌面、紧凑或手机视口。应用用隔离的 Electron 窗口截图并测量横向溢出，当前模型返回可见问题和修复建议。主助手可修改后复查。工具检查页面的可见状态，交互测试仍需另外验证。
- **分层上下文**。自定义模型引擎默认保留最近 10 个完整轮次，自动精简时也考虑模型窗口和项目规则占用。旧历史用持久化交接摘要参与后续调用，下一次只合并新归档部分。原始消息、导出和会话分支仍可访问完整历史。项目规则继续随请求加载，文件内容通过搜索和按行读取按需获取。
- **并行只读审阅**。绑定工作区后，主助手可把最多 3 个独立问题分给同一模型的独立请求。审阅者只接收各自问题与指定文件片段，可在路径后指定行段。结果回到主会话，由主助手整合并执行必要的修改。
- 新增审阅工具适用于自定义模型引擎。Google 反重力和 Codex 会话由各自的 ACP 运行时管理上下文与工具。视觉和并行审阅会产生额外模型用量并计入统计。
- Windows x64 离线安装包输出至 `dist/Ethans-Agent-Setup-1.3.0-x64.exe`。

## v1.2.0 · 聊天工作台与会话执行重构

- 对话标题、工作区、聊天正文和输入框采用统一内容宽度。添加菜单集中工作区、文件、技能、图片和助手角色，发送与停止固定在输入框右侧。窄屏工作台可从右侧滑出，宽屏并排显示。
- 阅读历史时，流式输出转入正式消息仍保持阅读位置。旧轮次的异步结果不会覆盖新一轮，ACP 停止超时只作用于发出停止时仍挂起的请求。
- 将每会话的增量队列与发送、重试的状态转换提取出 Zustand 根 store。主进程拦截同一会话的重复执行请求。
- 双端 TypeScript 类型检查通过，Vitest 通过 30 个文件的 97 个用例。
- Windows x64 NSIS 安装包输出至 `dist/Ethans-Agent-Setup-1.2.0-x64.exe`。

## v1.1.0 的结构优化与稳定性加固

- **结构拆分**：主进程服务装配已提取到 `src/main/app/services.ts`，IPC 拆为统一依赖上下文、注册入口和 17 个业务域模块。工作区目录遍历独立于 Electron；前端状态契约和流式归约分别位于 `stores/app-state.ts` 与 `stores/live-stream.ts`。详细职责与修改入口见 [架构与修改导航](docs/ARCHITECTURE.md)。
- **ACP 会话防丢与流式无缝交接**：
  - `AntigravityAcpManager` 支持基于 `agentCapabilities` 优先通过 `session/resume` → `session/load` 无损续接持久化的 `acpSessionId`，网络波动/瞬态错误绝不覆写原会话 ID，也不在子进程存活时误毁原上下文；仅在远端确认不可恢复（如 rollout 缺失）时才降级 `session/new` 并自动注入本地 `<conversation_history>` 回灌上下文。
  - 修复流式输出结束时 `turn_complete` 提前清空 `liveStream` 且被慢速 `usage.quota` 阻塞导致“内容凭空消失几秒后恢复”的问题，改为单次 `set()` 原子交接并彻底解耦后台刷新；同步修复错误态被 `turn_complete` 覆盖为 `idle`、无回复消息重试重复写入用户消息、以及 ACP 停止卡死 3 秒兜底。
- **验证状态**：双端 TypeScript 类型检查及 **30 个测试文件、93 个用例**全部通过。

---

## 核心特性

### 1. 多厂商与自定义 API 统一调度
- **原生 SDK 与协议适配**：内置 Anthropic Claude、OpenAI、Google Gemini、DeepSeek、OpenRouter、Ollama（本地零 Key）以及任意 OpenAI-Compatible 自定义网关。
- **会话内无缝切换模型**：统一内部消息块模型（`text` / `thinking` / `tool_call` / `tool_result` / `image`），切换厂商或模型时自动归一化历史上下文。
- **本地加密凭证库**：通过 Electron `safeStorage`（Windows DPAPI）加密保存 API Key，不以明文暴露到渲染进程。
- **上下文压缩（Context Compaction）**：实时追踪上下文 Token 占比，一键摘要压缩长对话。

### 2. 本地工程、MCP 生态与办公文档工具箱
- **原生 MCP 客户端（Stdio / SSE / Streamable HTTP）**：内置 `@modelcontextprotocol/sdk`，可在设置中心可视化添加、启停、自动连接任意本地命令行或远程 MCP 工具服务器，自动发现并动态注入 `mcp__<server>__<tool>` 到 Agent 工具箱。
- **精确文件读写与快照撤回**：支持目录列举、全文搜索、文件创建/精确替换与删除；每次写操作自动生成 Diff 与文件快照，支持在右侧抽屉按单文件或按整轮一键撤回（Undo）。
- **本地办公文档解析 (`read_document`)**：内置纯 JS 解析管线，支持直接提取 `.pdf`、`Word (.docx)`、`Excel (.xlsx / .xls)`、`.csv`、`.txt`、`.md` 为结构化 Markdown 与表格。
- **流式命令执行与权限守卫**：提供「审慎 / 标准 / 全自动」三级权限模式与命令白名单，高风险操作自动弹出审批卡片；支持前台超时控制与后台常驻进程树管理。
- **可插拔联网检索与混合抓取**：支持 Tavily、博查（Bocha）、Brave、Exa、SearXNG 及 DuckDuckGo Lite 免 Key 兜底；网页抓取自动优先轻量直连，遇动态渲染自动回退隐藏 Electron 渲染器提取正文。

### 3. 扁平连续工作区与交互工作流
- **扁平连续分栏与浅/深双主题体系**：采用连续分栏扁平布局、4px 控件圆角、6px 弹层外框与细分隔线，完整支持浅色、深色与跟随系统主题；系统开启「减少动态效果」时自动跳过位移与过渡动画。
- **默认折叠的清爽时间线与自适应输入框**：思考过程与工具执行步骤默认折叠（点击后按需展开），底部输入框支持统一发送（无参数指令自动先执行并接续正文）、草稿持久化与窄屏自适应折行。
- **代码语法高亮与可追溯回滚**：Markdown 代码块自带语言角标、一键复制与浅/深双色语法高亮；支持单文件/整轮快照回滚与独立 Git worktree 候选补丁审阅应用。
- **全局全文检索 / 分支 / 重试 / Markdown 导出**：`Ctrl+K` 基于 SQLite FTS 支持跨全部历史会话正文检索直达，助手回复支持「重试」「分支（Fork）」与导出 `.md`。

---

## 快捷操作

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + K` | 打开 / 关闭全局命令面板（命令执行、切换浅/深色主题、**全局历史消息全文检索直达**、跳转会话等） |
| `Ctrl + B` | 折叠 / 展开左侧工作区与会话侧栏 |
| `Ctrl + \` | 展开 / 收起右侧工作区抽屉（项目文件 · 实时命令 · 自动刷新预览器） |
| `Ctrl + N` | 新建会话 |
| `Ctrl + ,` | 打开多厂商与自定义 API 设置中心 |
| `@`（输入框内） | 触发工作区文件模糊引用 |
| `/`（输入框内） | 触发技能快速选择与本轮指令注入 |

---

## 快速开始

> **环境要求**：Node.js `>= 22`、`pnpm >= 10`（纯 JS/TS 架构，无需配置任何 C++ 本地编译工具链）。
> Windows PowerShell 5.1 若受执行策略限制，可直接运行 `pnpm.cmd`。

```bash
# 安装依赖
pnpm install

# 启动开发环境（Electron + Vite HMR）
pnpm dev

# TypeScript 类型检查（主进程 + 渲染进程）
pnpm typecheck

# 运行全部单元测试（Vitest）
pnpm test

# 构建生产包
pnpm build

# 打包零依赖离线 Windows NSIS 安装程序（输出至 dist/Ethans-Agent-Setup-<version>-x64.exe）
pnpm dist:nsis
```

> **零依赖开箱即用说明**：`electron.vite.config.ts` 已将全部主进程与渲染进程纯 JS 依赖内联打包进 `out/`（打包进 `app.asar` 后无外部 `node_modules` 依赖），Electron 运行时随 NSIS 安装程序一并内置。生成的 `Ethans-Agent-Setup-<version>-x64.exe` 可直接拷贝到无 Node.js / 无 Git / 无任何开发环境的 Windows 10/11 (x64) 电脑上双击安装使用（支持自定义安装路径、中文安装向导、桌面与开始菜单快捷方式）。

---

## 目录结构

```text
src/
├── main/                 # Electron 主进程
│   ├── acp/              # Google 反重力 / Codex ACP 客户端、自动发现与协议恢复辅助
│   ├── agent/            # Agent 循环、权限守卫、上下文压缩、SubmissionJournal、WorkflowService、DevelopmentService、标题生成
│   ├── ipc/              # IPC 通道注册（19 个业务域：会话、开发工作流、在线商场、聊天、设置等）
│   ├── marketplace/      # 在线实时 MCP Registry / npm 与 GitHub Skills 拉取与缓存服务
│   ├── providers/        # 多厂商 Adapter 与消息历史归一化
│   ├── storage/          # AppStore、SQLite 增量消息表 + FTS (message-repository)、原子落盘 (atomic-file) 与安全凭证库
│   ├── tools/            # fs / shell / web (browser-interaction) / docs / memory / plan / session / project-index / candidate-tools
│   └── workspace/        # 受限本机预览服务 (preview-server) 与工作区目录遍历
├── preload/              # 安全 contextBridge API 暴露
├── renderer/             # React + Tailwind 扁平工作区界面（内置 Google Roboto / Noto Sans SC / Roboto Mono 字体）
│   ├── components/       # ApplicationNav / ChatCanvas / SessionControlPanel / Composer / ExecutionTimeline / RightDrawer / Sidebar / SettingsView / ui
│   ├── stores/           # Zustand 全局状态（appStore / settings-slice / live-stream / stream-queue / run-state / drafts）
│   ├── styles/           # workbench.css & globals.css（扁平连续分栏、浅/深双主题令牌与双色语法高亮）
│   └── utils/            # highlight.ts / tool-labels.ts / preview-paths.ts / question-guide.ts / command-arguments.ts / slash-input.ts
└── shared/               # 主/渲染进程共享类型（含 execution.ts / workflow.ts）、在线商场兜底目录与 IPC 契约
tests/                    # Vitest 单元测试套件（44 个测试文件 / 154 个用例）
docs/                     # 各版本架构、可靠性、扁平重构与能力边界验收文档
```

---

## 更新日志（Changelog）

### v1.1.0（三引擎、Codex 与反重力双实时额度、暖羊皮纸视觉与全栈稳定性加固）
- **三引擎原生接入（Google 反重力 + Codex ACP + 自定义 API）**：
  - 完整接入 `@agentclientprotocol/codex-acp`：支持跨平台自动发现、Windows `.exe/.cmd` 包装执行防 `EINVAL`、实时模型与 `reasoning_effort` 发现、工作区文件改动前后基线 Diff 捕获与整轮一键回滚。
  - 欢迎页升级为三引擎滑动切换器，首条消息发送后前后端双重不可逆锁定引擎分支。
- **左下角双官方实时额度监控（反重力 + Codex）**：
  - 左侧栏底部常驻 **「反重力额度」** 与 **「Codex 额度」** 双实时入口（自定义 API 会话额外展示 **「API 额度」**）：
    - 反重力通过 `agy -p /usage`（经 `resolveAcpSpawnSpec` 安全调用）实时解析 **Gemini / Claude** 模型池 5 小时与本周剩余百分比及重置时间，缓存 60 秒；
    - Codex 参考反重力实现，自动读取本机 `~/.codex/auth.json` 登录凭证并查询官方 `wham/usage` 接口，展示套餐角标、5 小时与本周剩余百分比进度条、重置倒计时与限额告警，离线或未登录时平滑回退至本机 5h / 7d 滚动统计；
    - 第三方 API 模式自动查询 **DeepSeek / OpenRouter / Moonshot / SiliconFlow** 官方实时余额。
- **交互细节与窗口化体验精修**：
  - **输入框底栏自适应防重叠**：`Composer` 底部工具栏改为响应式折行与动态截断，窗口化或开启右侧抽屉时控件与操作组有序排布，彻底消除按钮重叠。
  - **思考与执行操作默认折叠 & 圆点层级修复**：`ExecutionTimeline` 外层与各段思考节点默认折叠，点击后才展开；移除工具按钮导致脉冲光环被裁切的 `overflow-hidden`，统一 16px 图标轴心对齐，并为 `.lg-pulse-dot` 增加 `isolation: isolate` 与 `::after { z-index: -1 }` 修复圆点前后层级。
  - **暖羊皮纸与赤陶橙视觉升级**：全站配色升级为 Claude 暖羊皮纸（`#FAF9F5` / `#F0EEE6`）与赤陶橙（`#D97757` / `#C96442`）体系，搭配全新多分辨率品牌图标。
- **流式输出性能、多行输入与原生 `/` 指令**：
  - 引入 `requestAnimationFrame` 帧级增量合并、历史消息 `React.memo` 隔离、围栏安全分段 `StreamingMarkdown`、智能粘底滚动、首 Token 等待态（TTFT）与无滚动条多行自适应输入框（含中文 IME 回车保护）。
  - 主进程接入 ACP `available_commands_update` 与 `usage_update`，支持反重力与 Codex 原生 `/` 指令自动补全与透传。
- **全代码库深度审计与 27 项真实 Bug 根治**：
  - **主进程（11 项）**：修复 Gemini 工具声明丢失 `array.items` 导致 400 报错；修复步数触顶或中止时遗留未配对 `tool_call` 污染会话历史；修复命令白名单被 `&&`/`||`/`;`/`|`/`$()` 拼接绕过；修复 ACP `runPrompt` 丢失 `@` 引用文件附件；修复 `edit_file` 替换文本中 `$&`/`$$` 被误解析；修复 `ScheduleRunner` 将失败会话误标为 `ok`；修复关闭 `minimizeToTray` 后无法退出及托盘点击已销毁窗口崩溃；修复 Windows `.cmd` 下 `agy /usage` 触发 `EINVAL`；修复 `run_command` 监听 `exit` 偶发丢尾输出与后台任务未捕获 `error`；修复 MCP `listTools` 失败泄露子进程；修复 Anthropic `signature_delta` 覆盖而非拼接。
  - **渲染进程（16 项）**：修复 `bootstrap` 竞态覆盖已连接 ACP 状态；修复 `stepLimitReachedSessionId` 永不清除导致续跑提示条常驻；修复 `forkSession` 残留旧会话状态与日志；修复多处会话更新的陈旧闭包覆盖；修复 `turn_complete` 异步刷新抹掉新发消息及发送失败侧栏状态卡在 `streaming`；修复多轮对话 `GoogleErrorCard` 重试误删上一轮；修复 Diff 解析器误将 `--`/`++` 代码行当作文件头导致行号错位；补齐 `CommandPalette` 中文 IME 回车保护；修复 MCP HTTP 请求头含 `=` 被误拆分；修复 `AcpSettingsPanel` 缺省数组引用导致输入重置；修复 `MemorySettingsPanel` / `TasksSettingsPanel` 编辑误改作用域或启停态；修复 `TerminalSettingsPanel` 修改白名单清空未保存表单；修复 `SettingsView` 切换厂商时异步拉模型串写；修复 `VoiceSettingsPanel` 异常路径泄露麦克风流；修复 `CustomSelect` 内联 `options` 触发重复重置与退场计时器取消。
- **测试覆盖**：新增 Codex 额度解析与凭证读取、ACP 会话无损恢复与历史回灌、流式输出 `turn_complete` 原子交接、命令白名单防拼接等单元测试，当前共 **30 个测试文件 / 93 个用例**全部通过。

### v1.0.0（智能内核与技能/MCP 商场版）
- **客户端智商放大（Context Engineering & 外置计划板）**：
  - 新增 `workspace-snapshot.ts`：自动识别当前操作系统与默认终端（含 Windows PowerShell 5.1 语法防呆提示）、项目技术栈、顶层目录树与 Git 分支状态，以 30s 缓存轻量注入系统提示词，避免模型开局盲猜。
  - 新增 `update_task_plan` 内置低风险工具与对话顶部可折叠 **任务进度条**：复杂多步任务状态持久化在会话中并动态锚定到上下文尾缀，彻底对抗长对话遗忘；静态前缀与动态尾缀分层排布，提升上游 Prompt Cache 命中率。
- **上下文稳定性（抗“中间遗忘”与防爆窗）**：
  - 新增 `context-window.ts`：单步超长工具输出采用 **首尾智能截断**（保留前 35% 结构 + 后 55% 错误堆栈）；发送给模型前自动执行 **滑动窗口 Observation Masking**（保留最近 3 步完整工具输出，更早历史大输出折叠为精简归档摘要，不破坏前端完整展示）。
  - 升级 `compactor.ts` 引入 **`findSafeSplitIndex` 工具配对安全切分**（绝不劈开 `tool_call` / `tool_result`），并在 `AgentLoop` 达到上下文水位（默认 78%，可在「设置 → 偏好设置」自定义）时后台静默触发 5 段式交接压缩（附本地确定性兜底）。
- **长任务稳定性（不断线、不死循环、可续跑）**：
  - `AgentLoop` 新增 **瞬态错误指数退避自动重试**（针对 `429/500/502/503/529` 与网络断流自动重连最多 3 次）、**死循环守卫 `DoomLoopGuard`**（连续相同失败或同文件 `edit_file` 连续失败自动注入纠偏指令）、**纯只读工具批 `Promise.all` 并行执行**，以及弹性步数上限（默认 35 步）+ 到达断点后的一键 **「继续执行」** 按钮。
- **内置可搜索「技能商场」与「MCP 服务商场」**：
  - 新增 [marketplace-catalog.ts](src/shared/marketplace-catalog.ts)：内置 12 套精选高频技能（办公效率 / 开发工程 / 调研分析 / 写作润色 / 学习与生活）与 12 套主流 MCP 服务器（Filesystem / Sequential Thinking / Memory / Playwright / Context7 / GitHub / Fetch / Brave Search / Git / SQLite / Notion / Time）。
  - 「设置 → 技能」与「设置 → 扩展工具 (MCP)」全面升级为 **商场 / 已安装** 分段视图，支持实时搜索、分类筛选、指令预览、免 JSON 表单化配置与一键安装/连接。
- **全站手写无原生控件 & Google 官方中英文字体**：
  - 全站彻底清零系统原生 `<select>` 与 `<input type="checkbox">`，统一替换为手写 `CustomSelect`（Portal 浮层防裁切、自动向上翻转、完整键盘导航）与 `CustomCheckbox`。
  - 本地离线内置 Google Fontsource 可变字体全家桶（`Roboto Variable` + `Noto Sans SC Variable` 思源黑体 + `Roboto Mono Variable`），无网络环境下亦可清晰锐利呈现中英文与代码排版。
- **测试覆盖**：新增 `tests/agent/context-window.test.ts`、`tests/agent/workspace-snapshot-and-plan.test.ts`、`tests/agent/loop-resilience.test.ts`，共 **25 个测试文件 / 67 个用例**全通过；版本号正式归整为 **`v1.0.0`**。

### v2.4.0（内测归档 · 质感跃迁版）
- **去卡片化无边框执行时间线 & 轮次内联回滚条**：
  - 全新 `ExecutionTimeline` 替代堆叠式思考/工具卡片：默认折叠为一行自然中文摘要（如 `思考、新建 1 个文件 · 作文.txt`），展开呈现细腻的左竖导轨与中文语义化操作节点（`新建` / `修改` / `搜索` / `运行` + 绿色行增减数与毫秒耗时）。
  - 凡产生本地文件改动的助手轮次下方自动呈现内联 `TurnRollbackBar`（`1 个文件已更改 +11 -0` + `回滚到这一轮之前`），点击展开单文件 Diff 预览或一键回滚整轮。
- **对话 / 轨迹双视图、文件蓝色软胶囊与极简标题栏统一标签**：
  - 对话区新增极简顶部 Header（标题、工作区文件夹、更新时间、消息数）与 **`对话 / 轨迹`** 视图切换：轨迹视图以结构化时间线只看思考与工具步骤，便于复盘长任务。
  - 助手正文中提及的工作区文件自动渲染为可点击的蓝色软胶囊，点击直接在右侧抽屉定位或打开 Diff；保留悬浮 `↓ 回到最新` 胶囊按钮。
  - 顶栏与侧栏严格同步为 `256px` 空气感边界，系统视图（`定时任务`、`设置`、`技能 · 扩展`、`助手角色`、`长期记忆` 等）与对话页签并排在顶栏无缝切换。
- **超轻盈单行 Composer、定时任务与提示词一键润色**：
  - 左侧收敛为统一 `+` 菜单（绑定文件夹、`@` 文件、`/` 技能、添加图片、切换角色），右侧单行集成紧凑权限胶囊、迷你环形 SVG 上下文占用环（点击一键精简记忆）、无边框模型/思考深度选择器、语音麦克风、**提示词润色魔棒**（`CHAT_ENHANCE_PROMPT`）与极简圆形 `↑` 发送键。
  - 左侧边栏全面去边框化：顶部「搜索聊天 `Ctrl+K`」+ `+`，极简无框导航行，支持 **按项目 / 按时间** 切换分组的会话列表（选中项左侧 3px 科技蓝竖条），底部轻声化「设置 + `v2.4.0`」。
  - 新增后台 **定时任务调度器（`ScheduleRunner`）** 与「设置 → 定时任务」管理面板，支持按分钟间隔定时自动新建 `[定时]` 对话执行任务与「立即执行」。
  - 新增 `tests/scheduler/runner.test.ts` 与 `tests/renderer/tool-labels.test.ts`，共 **22 个测试文件 / 59 个用例**全通过。

### v2.3.0
- **左侧栏三段式重塑 & 精工单色高级感视觉升级**：
  - 左侧栏拓宽对齐至 `264px`，新增「工作台」2×2 快捷卡片（助手角色 / 技能 / 记忆 / 用量）与「最近工作区」快捷绑定/新建入口；支持对话**置顶分组**与**内联重命名**；底部升级为精致聚合状态卡片。
  - 全面引入冷白灰分层材质、精细内高光、柔和环境阴影、欢迎页极淡蓝光幕与等宽数字对齐（`tabular-nums`）；优化打包版 Windows 托盘图标加载逻辑。
- **阶段 2 核心能力落地（4 大功能）**：
  - **Agents（自定义助手角色）**：内置 4 套角色预设（全能助手 / 资深代码顾问 / 文案与润色师 / 调研与分析师），支持新建/编辑/删除与按对话独立切换，双引擎自动注入角色指令。
  - **语音输入（Voice Input）**：输入框新增麦克风按钮与录音计时脉动，支持「OpenAI 兼容 `/audio/transcriptions` 接口（可复用已有服务商密钥或独立配置）」与「浏览器原生识别」双模式。
  - **Token 用量统计（Settings Only）**：在「设置 → 用量统计」展示 7 天/30 天/全部 KPI、纯 SVG 每日趋势柱状图、按模型占比与高频对话排行（不污染主对话画布）。
  - **终端设置增强**：新增独立「设置 → 终端」面板（默认超时、自定义环境变量、命令白名单可视化管理），右侧「运行记录」抽屉新增一键清空与复制输出。
  - 新增 3 组单元测试（`tests/storage/agents-and-usage.test.ts`、`tests/voice/transcriber.test.ts`、`tests/tools/shell-settings.test.ts`），共 **20 个测试文件 / 54 个用例**全通过。

### v2.2.0
- **长期记忆系统（Memory）**：
  - 支持跨对话持久化保存个人偏好、背景信息、工作习惯与项目约定（支持「全局生效」与「仅当前工作区生效」双范围隔离），自动注入 Google 反重力与自定义 API 双引擎上下文。
  - 为 Agent 新增 `memory_save` / `memory_list` / `memory_delete` 工具，对话中直接说「记住这一点」即可自动沉淀并去重；在「设置 → 记忆」支持总开关、分类筛选、置顶、检索、编辑与清空。
- **可视化技能中心 & `/` 快捷调用（Skills Hub）**：
  - 在「设置 → 技能」支持新建/编辑/删除全局技能、一键添加 4 套精选模板（会议纪要整理、周报与汇报润色、代码审查清单、长文提炼与翻译）、展开预览指令与开启/停用，并保留 `AGENTS.md` 项目规则管理。
  - 输入框新增 **`/` 快捷唤起技能浮层与底部技能触发按钮**，选中后作为技能胶囊附着并在发送时注入双引擎完整指令。
- **系统诊断中心（Diagnostics）**：
  - 在「设置 → 系统诊断」提供 7 项一键环境体检（运行时与终端、存储与密钥保护、Google 反重力、自定义模型、扩展工具、已绑定文件夹健康度、联网搜索与可选联网探测），支持一键跳转修复与**一键复制脱敏诊断报告**。
  - 新增 `tests/storage/memory-and-tools.test.ts`、`tests/agent/skills-crud.test.ts`、`tests/diagnostics/checker.test.ts`（17 个测试文件 / 48 个用例全通过）。

### v2.1.1
- **每对话独立绑定专属工作区（不再全局共用）**：
  - 移除侧栏顶部的全局工作区筛选下拉框，侧栏统一展示全部历史对话，并在每条已绑定文件夹的对话下方清晰展示其专属工作区名称（搜索框同时支持搜标题与工作区名）。
  - 输入框工具栏与欢迎页新增单对话专属「绑定工作区」浮层，支持为当前对话独立绑定、快速选用最近文件夹、更换或取消绑定，完全不影响其他对话；右侧「项目文件」抽屉与 `@` 文件引用、Rules/Skills、Diff 审阅随当前对话自动切换。
  - 主进程 `SESSION_UPDATE` 支持更新 `workspaceId`，重绑工作区时自动失效旧的 `acpSessionId` 以使下轮 ACP 对话在新目录 `cwd` 下运行；删除工作区记录时安全解绑会话回纯聊天，不丢失任何历史对话；新增 `tests/storage/session-workspace-binding.test.ts`（42/42 用例全通过）。
- **新增完整项目说明书（[PROJECT_MANUAL.md](./PROJECT_MANUAL.md)）**：
  - 完整整理产品核心原则、系统架构与模块地图、关键机制、零依赖打包防踩坑备忘、开发测试命令与演进建议，方便新开会话无缝接手。

### v2.1.0
- **极简黑白 + 微妙蓝点缀视觉重塑**：
  - 全站切换为纯净黑白灰层次（`#FFFFFF` 主画布、`#FAFAFA` 侧栏与抽屉、`#111111` 墨黑主按钮与强调文字），仅将科技蓝（`#2563EB`）克制地用于状态圆点、聚焦光环、选中高亮与流式生成脉动，显著降低视觉噪点与信息密度。
  - 移除底部开发者状态栏、顶部彩色锁定丝带与原始 `builtin` 工具清单页签，右侧「工作区」抽屉默认收起（仅在产生文件变动或主动点击时滑出），精简为「文件变动 / 项目文件 / 运行记录 / 网页预览」4 个自然页签。
- **全面智能化、零配置开箱即用（小白友好）**：
  - **静默自动连接 Google 反重力**：主进程与渲染进程启动检测到本机环境后，无需用户点击即可在后台自动连接 Google 反重力并实时同步全部可用模型与思考深度；新对话自动智能选择已就绪引擎。
  - **欢迎页一键开聊**：全新居中的极简欢迎页搭配双引擎滑动切换器与 3 张场景化快捷卡片（整理文档、撰写润色、联网查资料），点击即直接开始任务。
  - **去开发者术语与渐进式高级设置**：删去 `NEW` / `ACP` / `API` / `零预设` / `DPAPI` / `configOptions` / 原始 Token 计数等刻意标注；CLI 路径、启动参数与自定义请求头全部折叠进「高级设置」手风琴；填写自定义 API 密钥并点击「保存」时自动拉取模型列表；仅在模型支持时动态展示思考深度选择（自动/轻度/均衡/深度/极致），长对话（≥6 条）才显示「精简记忆」。
  - **独立安装包升级**：同步产出 `dist/Ethans-Agent-Setup-2.1.0-x64.exe`（约 83.1 MB），通过零外部依赖校验与实机多视图视觉验收。

### v2.0.2
- **修复打包版启动缺失 `@mixmark-io/domino` 报错**：
  - 新增纯 JS `linkedom` 兼容垫片（`src/main/shims/domino.ts`）并在 `electron.vite.config.ts` 中通过 Vite transform 插件将 `turndown` 内部的动态 `require('@mixmark-io/domino')` 内联替换，彻底消除 `app.asar` 打包后的所有外部 `node_modules` 依赖；通过独立 `verify-main-load` 校验与打包后真机 4 进程启动零报错验证。
- **全站视觉验收（零重叠重构）与全面柔顺动效升级**：
  - 使用 CSS Container Queries（`@container`）重构中央双分支启动台与 4 格环境就绪条，并在窄屏（`< 1100px`）自动收起右侧检查器，彻底消除窄窗口下卡片挤压、徽章竖排断字与顶部状态丝带碰撞重叠。
  - 修复多标签栏偶发 1px 纵滚条，统一设置中心全部圆角与控件风格为一致的扁平工程规范，并将 `回到底部` 悬浮按钮与 3 组 Composer 浮层全部锚定至独立容器，消除遮挡与漂移。
  - 全面补齐动效体系：为会话列表、双分支卡片、工具清单、遥测卡与厂商列表新增交错入场（`.lg-stagger`）、轻抬微交互（`.lg-card-hover`）、多标签滑入（`.lg-tab-enter`）及思考强度浮层平滑退场动画。

### v2.0.1
- **独立自包含 Windows NSIS 安装包（零依赖开箱即用）**：
  - 优化 `electron.vite.config.ts` 将全部主进程纯 JS 运行时依赖内联打包至 `out/main/`，彻底消除打包后 `node_modules` 与 pnpm 软链依赖；内置多尺寸 Windows 图标（`build/icon.ico` / `build/icon.png`）。
  - 完善 `electron-builder.yml` 与 `pnpm dist:nsis` 脚本：支持中文安装向导、自定义安装目录、非管理员用户级安装（按需提权）、桌面与开始菜单快捷方式，并已实测产出 `dist/Ethans-Agent-Setup-2.0.1-x64.exe`（约 83 MB）且通过独立启动冒烟校验。
- **支持 Google Antigravity Desktop 客户端自动识别与一键引导**：
  - 新增跨平台自动发现引擎（`src/main/acp/discovery.ts`）：启动时自动扫描本机安装的 **Google Antigravity Desktop**（Windows `%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe` 等标准路径及 macOS/Linux 默认路径），自动读取客户端版本号（如 `v44.9.1`）与 `~/.gemini/antigravity` 数据目录状态。
  - 自动解析 `agy` ACP 运行时路径（优先检查 Desktop 内置 `bin/` → 系统 `PATH` → `%LOCALAPPDATA%\agy\bin` 等本地安装目录），无需手动配置路径；若仅检测到 Desktop 尚未安装配套 `agy` CLI，在「设置 → Google ACP」提供一键启动 Desktop 客户端与一键运行官方 `agy` CLI 安装脚本的清晰引导。
  - 左侧遥测卡、新建对话启动台与底部状态栏均实时展示已自动识别的 `Desktop vX.Y.Z` 状态；新增 `tests/acp/discovery.test.ts` 覆盖自动识别测试。

### v2.0
- **原生接入 Google Antigravity ACP (`agy acp`)**：
  - 实现完整 JSON-RPC 2.0 over stdio 客户端（`src/main/acp/client.ts`），支持 `initialize`、`session/new`、`session/set_config_option`、`session/prompt`、`session/cancel` 及 `session/request_permission` 权限审批桥接。
  - 实时从 ACP `configOptions` 拉取账号下的可用模型与 `thought_level` 档位，并在创建会话时将本软件已启用的 MCP 服务器一并透传给 `agy acp`。
  - 设置中心新增「Google Antigravity ACP」配置页，支持自定义 `agy` 路径、一键 CLI 检测与动态配置项查看。
- **双引擎独立分支与不可逆锁定**：
  - 严格隔离 `antigravity-acp` 与 `third-party-api` 两条执行分支；仅在新建空对话时可自由切换，一旦发送首条消息即在前后端双重永久锁定（`engineLocked = true`）。
- **清空内置预设模型 + 思考强度自识别**：
  - 移除所有内置硬编码模型预设（所有厂商默认空模型列表，由用户实时拉取或自定义添加）。
  - 新增 `thinking-detector.ts`：结合上游接口元数据、模型族规则与运行时推理块自动识别模型是否支持思考强度，并映射为 OpenAI `reasoning_effort`、Anthropic `thinking.budget_tokens`、Gemini `thinkingConfig` 等原生参数，同时支持在设置中对每个模型进行 3 态手动覆写（自动识别 / 强制开 / 强制关）。
- **全链路统一 Google RPC Error 诊断体系**：
  - 新增 `google-error.ts` 与 `GoogleErrorCard.tsx`，将 ACP、第三方 API、MCP 与系统错误统一映射为标准 `google.rpc.Status`（`UNAUTHENTICATED 401`、`RESOURCE_EXHAUSTED 429`、`PERMISSION_DENIED 403`、`FAILED_PRECONDITION 400`、`NOT_FOUND 404`、`UNAVAILABLE 503` 等），提供排查建议与可展开复制的原始 JSON。
- **高密度 5 区蓝白扁平工程工作台重构**：
  - 吸收 `cc-haha` 多标签与高密度 IDE 工作台精髓并原创延展：升级为「顶栏多会话标签页（带 `ACP`/`API`/`NEW` 微徽章）+ 左栏双分支快捷入口与 3 枚实时遥测卡 + 中央双分支启动台与状态丝带 + 默认展开的右侧 5 标签检查器（Diff / 文件树 / 终端 / 工具 / 网页）+ 底部全宽 IDE 状态栏」。
- **测试覆盖**：
  - 新增 `tests/errors/google-error.test.ts`、`tests/providers/thinking-detector.test.ts` 与 `tests/acp/acp-and-engine-lock.test.ts`（含真实 Mock stdio ACP 全链路握手与流式测试）；当前共 **12 个测试文件 / 36 项单元测试**全部通过。

### v1.3
- **UI 重构为简洁扁平风格（Clean Minimalist Flat）**：
  - 移除全站 `backdrop-filter` 毛玻璃、背景漂浮光球与悬浮岛边距，改为纯白正文区（`#FFFFFF`）+ 轻灰边栏/抽屉（`#F8FAFC`）+ 清晰 `1px` 分割线的扁平工程工作台布局，视觉更克制利落且渲染零开销。
  - 顶栏改为一体式扁平标题栏，底部输入框改为底栏停靠式布局，消除悬浮遮挡；同时完整保留柔顺无回弹动效与右侧抽屉滑动标签胶囊。
- **原生 MCP（Model Context Protocol）完整接入**：
  - 引入 `@modelcontextprotocol/sdk`，实现 `McpManager` 支持 **Stdio 本地进程**、**Streamable HTTP** 与 **SSE** 三种传输协议，启动时自动连接并动态向 `ToolRegistry` 注册/卸载外部工具。
  - 在设置中心新增「MCP 工具服务器」管理页（含 Filesystem / Memory / Remote HTTP 快速模板、环境变量与请求头配置、一键连接/断开与已发现工具列表展开预览），顶栏与侧栏同步展示实时 MCP 连接状态。
- **侧栏会话即时搜索**：
  - 左侧边栏新增会话筛选输入框，可按标题或模型名实时过滤历史会话。
- **测试覆盖**：
  - 新增 `tests/mcp/mcp-manager.test.ts`（标识清洗、配置持久化、外部工具动态注册与错误容错）；当前共 **9 个测试文件 / 27 项单元测试**全部通过。

### v1.2
- **柔顺自然动效重构**：
  - 移除生硬回弹曲线，统一升级为 Apple 流体阻尼曲线（`cubic-bezier(0.25, 1, 0.5, 1)`），微调玻璃岛缩放、手风琴展开、消息浮入与按钮按压反馈。
  - 为全局命令面板（`CommandPalette`）和输入框浮层（模型切换、`@` 文件补全）新增平滑退场过渡动画，关闭不再突兀消失。
  - 为右侧抽屉 4 格分段标签（Diff / 文件树 / 终端 / 网页）实现真实的**滑动白底胶囊指示器**。
- **同步代码语法高亮（聊天 + Diff）**：
  - 引入按需注册的 `highlight.js` 核心与 14 种常用语言包，定制符合蓝白浅色 WCAG AA 对比度的亮色配色。
  - 新增 `CodeBlock` 组件：Markdown 代码块支持语言标识头、语法着色与一键复制反馈。
  - 右侧 Diff 审阅器支持根据文件路径扩展名自动对增删行与上下文代码着色。
- **会话分支（Fork）、单轮重试（Retry）与 Markdown 导出**：
  - 助手消息底部新增「重试」「分支」按钮：支持切换模型后重新生成指定轮次，或从任意节点分叉出独立会话继续探索。
  - 顶栏胶囊与 `Ctrl+K` 命令面板支持一键导出当前对话为结构化 `.md` 文件（通过系统原生保存弹窗）。
- **本地办公文档解析工具 (`read_document`)**：
  - 新增纯 JS 文档解析器，支持 `.pdf`（`unpdf`）、`.docx`（`mammoth`）、`.xlsx / .xls / .csv`（`xlsx` 转 Markdown 表格）与纯文本，Agent 可直接读取并分析本地文档。
- **工程与测试完善**：
  - 补充文档解析、会话分支/截断/导出、语法高亮与 XSS 转义测试；当前共 **8 个测试文件 / 23 项单元测试**全部通过，并初始化本地 Git 仓库与 `README.md`。

### v1.1
- 全面加入液态玻璃动效体系与排版优化（悬浮回到底部按钮、消息复制按钮、命令面板键盘导航、Diff 双列行号与宽屏防拥挤布局）。

### v1.0
- 完成 Ethan's Agent 基础架构、多厂商原生 SDK 接入、本地文件 CRUD 与快照撤回、流式终端执行、可插拔联网搜索与 Apple Liquid Glass 蓝白浅色界面重构。
