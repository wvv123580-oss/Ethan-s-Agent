import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {
  DiagnosticCheckItem,
  DiagnosticsReport,
  DiagnosticStatus
} from '../../shared/types/diagnostics'
import type { AntigravityAcpManager } from '../acp/client'
import type { McpManager } from '../mcp/manager'
import type { SecretVault } from '../storage/secret-vault'
import type { AppStore } from '../storage/store'

function maskHomePath(input: string): string {
  const home = os.homedir()
  if (!home) return input
  const normInput = input.replace(/\//g, '\\')
  const normHome = home.replace(/\//g, '\\')
  if (process.platform === 'win32') {
    if (normInput.toLowerCase().startsWith(normHome.toLowerCase())) {
      return `~${input.slice(home.length)}`
    }
  } else if (input.startsWith(home)) {
    return `~${input.slice(home.length)}`
  }
  return input
}

function probeExecutable(cmd: string): Promise<{ found: boolean; path?: string }> {
  const locator = process.platform === 'win32' ? 'where.exe' : 'which'
  return new Promise((resolve) => {
    execFile(locator, [cmd], { timeout: 2000, windowsHide: true }, (err, stdout) => {
      if (err) {
        resolve({ found: false })
        return
      }
      const firstLine = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean)
      resolve({ found: Boolean(firstLine), path: firstLine })
    })
  })
}

async function probeEndpoint(url: string, timeoutMs = 3000): Promise<{ ok: boolean; latencyMs: number; status?: number }> {
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { method: 'HEAD', signal: controller.signal })
    return { ok: res.status < 500, latencyMs: Date.now() - started, status: res.status }
  } catch {
    return { ok: false, latencyMs: Date.now() - started }
  } finally {
    clearTimeout(timer)
  }
}

export class DiagnosticsChecker {
  constructor(
    private deps: {
      store: AppStore
      vault: SecretVault
      acpManager: Pick<AntigravityAcpManager, 'getState' | 'checkCli'>
      codexAcpManager?: Pick<AntigravityAcpManager, 'getState' | 'checkCli'>
      mcpManager: Pick<McpManager, 'listStates'>
      appVersion: string
    }
  ) {}

  async run(options?: { checkNetwork?: boolean }): Promise<DiagnosticsReport> {
    const checks: DiagnosticCheckItem[] = []
    const settings = this.deps.store.getSettings()
    const electronVersion = process.versions.electron || 'N/A'
    const nodeVersion = process.versions.node || 'N/A'

    // 1. Runtime & Shell
    const t1 = Date.now()
    const shellCmd =
      settings.defaultShell === 'powershell'
        ? process.platform === 'win32'
          ? 'powershell.exe'
          : 'pwsh'
        : settings.defaultShell === 'cmd'
          ? 'cmd.exe'
          : 'bash'
    const shellProbe = await probeExecutable(shellCmd)
    const totalMemGb = (os.totalmem() / 1024 ** 3).toFixed(1)
    const freeMemGb = (os.freemem() / 1024 ** 3).toFixed(1)
    checks.push({
      id: 'runtime-shell',
      category: '运行环境',
      title: '系统运行时与终端环境',
      status: shellProbe.found ? 'ok' : 'warn',
      summary: shellProbe.found
        ? `默认终端 ${settings.defaultShell} 可用 · 可用内存 ${freeMemGb}/${totalMemGb} GB`
        : `未在系统路径中找到默认终端 ${shellCmd}`,
      detail: [
        `操作系统：${process.platform} (${process.arch})`,
        `运行时：Electron ${electronVersion} · Node ${nodeVersion}`,
        shellProbe.path ? `终端路径：${maskHomePath(shellProbe.path)}` : '终端路径：未检测到'
      ].join('\n'),
      suggestion: shellProbe.found
        ? undefined
        : '建议前往「偏好设置」切换为可用的命令运行环境，或安装对应终端工具。',
      actionLabel: shellProbe.found ? undefined : '前往偏好设置',
      actionType: shellProbe.found ? undefined : 'open_general',
      durationMs: Date.now() - t1
    })

    // 2. Storage & Credential Security
    const t2 = Date.now()
    const storageInfo = this.deps.store.getStorageBackendInfo()
    let dataDirWritable = false
    let writeErrMsg = ''
    try {
      const probeFile = path.join(storageInfo.dataDir, `.diag_probe_${Date.now()}.tmp`)
      fs.writeFileSync(probeFile, 'ok', 'utf8')
      fs.unlinkSync(probeFile)
      dataDirWritable = true
    } catch (err) {
      writeErrMsg = err instanceof Error ? err.message : String(err)
    }
    const encryptionReady = this.deps.vault.isEncryptionAvailable()
    checks.push({
      id: 'storage-security',
      category: '本地存储',
      title: '本地数据存储与密钥保护',
      status: dataDirWritable ? 'ok' : 'error',
      summary: !dataDirWritable
        ? '本地数据目录无法写入'
        : encryptionReady
          ? '数据目录读写正常 · 已启用系统级加密保护'
          : '数据目录读写正常 · 当前以本地文件方式保存',
      detail: [
        `存储引擎：${storageInfo.backend === 'sqlite' ? '本地数据库' : '原子文件存储'}`,
        `数据目录：${maskHomePath(storageInfo.dataDir)}`,
        `密钥保护：${encryptionReady ? '系统级加密可用' : '系统加密未启用（测试或受限环境）'}`,
        ...(writeErrMsg ? [`写入异常：${writeErrMsg}`] : [])
      ].join('\n'),
      suggestion: dataDirWritable ? undefined : '请检查应用数据目录权限或磁盘剩余空间。',
      actionLabel: '打开数据目录',
      actionType: 'open_data_dir',
      durationMs: Date.now() - t2
    })

    // 3. Google Antigravity Engine
    const t3 = Date.now()
    let acpState = this.deps.acpManager.getState()
    if (!acpState.discovery) {
      acpState = await this.deps.acpManager.checkCli().catch(() => acpState)
    }
    const acpModelsCount =
      acpState.configOptions.find((o) => o.category === 'model' || o.id === 'model')?.options
        .length ?? 0
    const desktopDetected = Boolean(acpState.discovery?.desktop.detected)
    const desktopVer = acpState.discovery?.desktop.version

    let acpStatus: DiagnosticStatus = 'warn'
    let acpSummary = '尚未检测到 Google 反重力客户端或命令行组件'
    let acpSuggestion: string | undefined = '若需使用 Google 反重力引擎，可前往设置一键安装或配置路径。'
    let acpActionLabel: string | undefined = '前往配置'
    let acpActionType: DiagnosticCheckItem['actionType'] = 'open_acp'

    if (acpState.status === 'connected') {
      acpStatus = 'ok'
      acpSummary =
        acpModelsCount > 0
          ? `已连接 Google 反重力 · 已同步 ${acpModelsCount} 个可用模型`
          : '已连接 Google 反重力'
      acpSuggestion = undefined
      acpActionLabel = undefined
      acpActionType = undefined
    } else if (acpState.cliDetected) {
      acpStatus = 'warn'
      acpSummary = '已检测到 Google 反重力环境，当前尚未建立连接'
      acpSuggestion = '点击右侧「立即连接」即可唤醒并同步可用模型列表。'
      acpActionLabel = '立即连接'
      acpActionType = 'connect_acp'
    } else if (desktopDetected) {
      acpStatus = 'warn'
      acpSummary = `已检测到桌面端${desktopVer ? ` (${desktopVer})` : ''}，但缺少配套命令行组件`
      acpSuggestion = '请在「ACP 引擎」设置页点击一键安装配套组件。'
    }

    checks.push({
      id: 'google-acp',
      category: '对话引擎',
      title: 'Google 反重力引擎',
      status: acpStatus,
      summary: acpSummary,
      detail: [
        `连接状态：${acpState.status}`,
        `桌面客户端：${desktopDetected ? `已安装${desktopVer ? ` (${desktopVer})` : ''}` : '未检测到'}`,
        `运行命令：${maskHomePath(acpState.command)}`,
        ...(acpState.error ? [`最近错误：${acpState.error.message}`] : [])
      ].join('\n'),
      suggestion: acpSuggestion,
      actionLabel: acpActionLabel,
      actionType: acpActionType,
      durationMs: Date.now() - t3
    })

    // 3b. Codex ACP Engine
    let codexAcpStatus: DiagnosticStatus = 'warn'
    if (this.deps.codexAcpManager) {
      const t3b = Date.now()
      let codexState = this.deps.codexAcpManager.getState()
      if (!codexState.discovery) {
        codexState = await this.deps.codexAcpManager.checkCli().catch(() => codexState)
      }
      const codexModelsCount =
        codexState.configOptions.find((o) => o.category === 'model' || o.id === 'model')?.options
          .length ?? 0

      let codexSummary = '尚未检测到 Codex ACP 组件 (codex-acp)'
      let codexSuggestion: string | undefined =
        '若需使用 Codex ACP 引擎，可前往「ACP 引擎」设置页一键安装 @agentclientprotocol/codex-acp。'
      let codexActionLabel: string | undefined = '前往配置'
      let codexActionType: DiagnosticCheckItem['actionType'] = 'open_acp'

      if (codexState.status === 'connected') {
        codexAcpStatus = 'ok'
        codexSummary =
          codexModelsCount > 0
            ? `已连接 Codex ACP · 已同步 ${codexModelsCount} 个可用模型`
            : '已连接 Codex ACP'
        codexSuggestion = undefined
        codexActionLabel = undefined
        codexActionType = undefined
      } else if (codexState.cliDetected) {
        codexAcpStatus = 'warn'
        codexSummary = `已检测到 codex-acp${codexState.cliVersion ? ` (${codexState.cliVersion})` : ''}，当前尚未建立连接`
        codexSuggestion = '前往「ACP 引擎」切换到 Codex ACP 标签页点击「立即连接」，或直接发送消息自动连接。'
      }

      checks.push({
        id: 'codex-acp',
        category: '对话引擎',
        title: 'Codex ACP 引擎',
        status: codexAcpStatus,
        summary: codexSummary,
        detail: [
          `连接状态：${codexState.status}`,
          `运行命令：${maskHomePath(codexState.command)}`,
          ...(codexState.error ? [`最近错误：${codexState.error.message}`] : [])
        ].join('\n'),
        suggestion: codexSuggestion,
        actionLabel: codexActionLabel,
        actionType: codexActionType,
        durationMs: Date.now() - t3b
      })
    }

    // 4. Custom Model Providers
    const t4 = Date.now()
    const providers = this.deps.store.listProviders()
    const readyProviders = providers.filter(
      (p) => p.enabled && (!p.requiresApiKey || p.hasApiKey) && p.models.some((m) => m.enabled)
    )
    const missingModelsWithKey = providers.filter(
      (p) => p.enabled && p.hasApiKey && p.models.filter((m) => m.enabled).length === 0
    )
    const totalEnabledModels = readyProviders.reduce(
      (sum, p) => sum + p.models.filter((m) => m.enabled).length,
      0
    )

    let provStatus: DiagnosticStatus = 'ok'
    let provSummary = ''
    let provSuggestion: string | undefined
    let provActionLabel: string | undefined
    let provActionType: DiagnosticCheckItem['actionType']

    if (missingModelsWithKey.length > 0) {
      provStatus = 'warn'
      provSummary = `${missingModelsWithKey.map((p) => p.name).join('、')} 已填密钥但尚未拉取可用模型`
      provSuggestion = '前往「自定义模型 API」点击「自动获取模型列表」或手动添加模型名称。'
      provActionLabel = '去完善模型'
      provActionType = 'open_providers'
    } else if (readyProviders.length > 0) {
      provStatus = 'ok'
      provSummary = `已就绪 ${readyProviders.length} 个服务商 · 共 ${totalEnabledModels} 个可用模型`
    } else if (acpStatus === 'ok' || codexAcpStatus === 'ok') {
      provStatus = 'ok'
      provSummary = '未配置自定义模型密钥（当前已由 ACP 本地引擎就绪，可按需配置）'
    } else {
      provStatus = 'warn'
      provSummary = '尚未配置任何可用模型服务'
      provSuggestion = '建议先连接 ACP 本地引擎（Google 反重力 / Codex），或填写一个自定义模型 API 密钥。'
      provActionLabel = '去配置密钥'
      provActionType = 'open_providers'
    }

    checks.push({
      id: 'custom-providers',
      category: '对话引擎',
      title: '自定义模型服务',
      status: provStatus,
      summary: provSummary,
      detail: [
        `服务商总数：${providers.length}`,
        `已就绪服务商：${readyProviders.map((p) => p.name).join('、') || '无'}`,
        `可用模型总数：${totalEnabledModels}`
      ].join('\n'),
      suggestion: provSuggestion,
      actionLabel: provActionLabel,
      actionType: provActionType,
      durationMs: Date.now() - t4
    })

    // 5. MCP Extensions
    const t5 = Date.now()
    const mcpStates = this.deps.mcpManager.listStates()
    const mcpConnected = mcpStates.filter((s) => s.status === 'connected')
    const mcpErrors = mcpStates.filter((s) => s.config.enabled && s.status === 'error')
    const totalMcpTools = mcpConnected.reduce((sum, s) => sum + s.tools.length, 0)

    let mcpStatus: DiagnosticStatus = 'ok'
    let mcpSummary = '暂未添加外部扩展工具（按需启用）'
    let mcpSuggestion: string | undefined
    if (mcpErrors.length > 0) {
      mcpStatus = 'error'
      mcpSummary = `${mcpErrors.length} 个已启用的扩展工具连接异常`
      mcpSuggestion = '请前往「扩展工具」检查命令路径、服务地址或错误详情。'
    } else if (mcpStates.length > 0) {
      mcpSummary = `已连接 ${mcpConnected.length}/${mcpStates.length} 个服务 · 共 ${totalMcpTools} 个工具`
    }

    checks.push({
      id: 'mcp-servers',
      category: '扩展能力',
      title: '扩展工具服务',
      status: mcpStatus,
      summary: mcpSummary,
      detail:
        mcpStates.length === 0
          ? '尚未配置外部工具服务'
          : mcpStates
              .map(
                (s) =>
                  `${s.config.name}：${s.status}${s.tools.length > 0 ? ` (${s.tools.length} 个工具)` : ''}${s.error ? ` · ${s.error}` : ''}`
              )
              .join('\n'),
      suggestion: mcpSuggestion,
      actionLabel: mcpErrors.length > 0 ? '查看异常服务' : undefined,
      actionType: mcpErrors.length > 0 ? 'open_mcp' : undefined,
      durationMs: Date.now() - t5
    })

    // 6. Bound Workspaces Integrity
    const t6 = Date.now()
    const boundWorkspaces = this.deps.store
      .listWorkspaces()
      .filter((w) => w.rootPath !== null)
    const missingWorkspaces = boundWorkspaces.filter(
      (w) => w.rootPath && !fs.existsSync(w.rootPath)
    )
    checks.push({
      id: 'workspaces-health',
      category: '工作区',
      title: '已绑定文件夹健康度',
      status: missingWorkspaces.length > 0 ? 'warn' : 'ok',
      summary:
        boundWorkspaces.length === 0
          ? '尚未绑定本地文件夹（纯聊天模式随时可用）'
          : missingWorkspaces.length === 0
            ? `已校验 ${boundWorkspaces.length} 个本地工作区目录，全部正常访问`
            : `有 ${missingWorkspaces.length}/${boundWorkspaces.length} 个历史文件夹路径已失效或被移动`,
      detail:
        boundWorkspaces.length === 0
          ? '无绑定目录'
          : boundWorkspaces
              .map((w) => {
                const exists = w.rootPath ? fs.existsSync(w.rootPath) : false
                return `${w.name} (${maskHomePath(w.rootPath ?? '')})：${exists ? '正常' : '路径不存在'}`
              })
              .join('\n'),
      suggestion:
        missingWorkspaces.length > 0
          ? '对于已移动的文件夹，可在对应对话输入框下方重新绑定新路径。'
          : undefined,
      durationMs: Date.now() - t6
    })

    // 7. Search Engines & Optional Network Probe
    const t7 = Date.now()
    const enabledEngines = settings.searchEngines.filter((e) => e.enabled)
    const missingKeyEngines = enabledEngines.filter((e) => e.requiresApiKey && !e.hasApiKey)
    let netText = '未执行主动联网探测（可点击「含联网探测」测试）'
    let netOk = true
    if (options?.checkNetwork) {
      const p1 = await probeEndpoint('https://www.gstatic.com/generate_204', 3000)
      if (p1.ok) {
        netText = `外网连通正常（${p1.latencyMs}ms）`
      } else {
        const p2 = await probeEndpoint('https://www.baidu.com', 3000)
        netOk = p2.ok
        netText = p2.ok
          ? `国内网络连通正常（${p2.latencyMs}ms，国际节点未响应）`
          : '外网连接超时，请检查本机网络或代理设置'
      }
    }

    const searchStatus: DiagnosticStatus = !netOk
      ? 'error'
      : enabledEngines.length === 0 || missingKeyEngines.length > 0
        ? 'warn'
        : 'ok'
    const searchSummary = !netOk
      ? netText
      : missingKeyEngines.length > 0
        ? `${missingKeyEngines.map((e) => e.name).join('、')} 已开启但尚未填写密钥`
        : enabledEngines.length === 0
          ? '所有联网搜索引擎均已关闭'
          : options?.checkNetwork
            ? `已启用 ${enabledEngines.length} 个搜索来源 · ${netText}`
            : `已启用 ${enabledEngines.length} 个搜索来源（含免密钥兜底）`

    checks.push({
      id: 'network-search',
      category: '联网能力',
      title: '联网搜索与网络连通性',
      status: searchStatus,
      summary: searchSummary,
      detail: [
        `已启用搜索：${enabledEngines.map((e) => e.name).join('、') || '无'}`,
        `网络探测：${netText}`
      ].join('\n'),
      suggestion:
        missingKeyEngines.length > 0
          ? '请前往「联网搜索」填写对应密钥，或关闭未配置密钥的搜索来源。'
          : !netOk
            ? '请检查系统网络连接或代理端口配置。'
            : undefined,
      actionLabel: missingKeyEngines.length > 0 || enabledEngines.length === 0 ? '前往联网搜索' : undefined,
      actionType: missingKeyEngines.length > 0 || enabledEngines.length === 0 ? 'open_search' : undefined,
      durationMs: Date.now() - t7
    })

    const summary = {
      ok: checks.filter((c) => c.status === 'ok').length,
      warn: checks.filter((c) => c.status === 'warn').length,
      error: checks.filter((c) => c.status === 'error').length
    }
    const overallStatus: DiagnosticStatus =
      summary.error > 0 ? 'error' : summary.warn > 0 ? 'warn' : 'ok'

    const generatedAt = Date.now()
    const markdownReport = this.buildMarkdownReport({
      generatedAt,
      appVersion: this.deps.appVersion,
      electronVersion,
      nodeVersion,
      overallStatus,
      summary,
      checks
    })

    return {
      generatedAt,
      appVersion: this.deps.appVersion,
      platform: process.platform,
      arch: process.arch,
      electronVersion,
      nodeVersion,
      overallStatus,
      summary,
      checks,
      markdownReport
    }
  }

  private buildMarkdownReport(data: {
    generatedAt: number
    appVersion: string
    electronVersion: string
    nodeVersion: string
    overallStatus: DiagnosticStatus
    summary: { ok: number; warn: number; error: number }
    checks: DiagnosticCheckItem[]
  }): string {
    const lines: string[] = [
      `# Ethan's Agent 系统诊断报告（已脱敏）`,
      '',
      `- **版本**：\`v${data.appVersion}\``,
      `- **平台**：\`${process.platform} (${process.arch})\``,
      `- **运行时**：Electron \`${data.electronVersion}\` · Node \`${data.nodeVersion}\``,
      `- **检测时间**：${new Date(data.generatedAt).toISOString()}`,
      `- **汇总**：正常 ${data.summary.ok} · 提示 ${data.summary.warn} · 异常 ${data.summary.error}`,
      '',
      '---',
      ''
    ]
    for (const c of data.checks) {
      const icon = c.status === 'ok' ? '[正常]' : c.status === 'warn' ? '[提示]' : '[异常]'
      lines.push(`## ${icon} ${c.title}`)
      lines.push(`- **摘要**：${c.summary}`)
      if (c.detail) {
        lines.push('- **详情**：')
        for (const dLine of c.detail.split('\n')) {
          lines.push(`  - ${dLine}`)
        }
      }
      if (c.suggestion) {
        lines.push(`- **建议**：${c.suggestion}`)
      }
      lines.push('')
    }
    return lines.join('\n')
  }
}
