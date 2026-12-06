import type { GoogleRpcError } from './errors'

export type AcpEngineType = 'antigravity-acp' | 'codex-acp'

export type SessionEngineType = 'antigravity-acp' | 'codex-acp' | 'third-party-api'

export function isAcpEngine(engineType?: SessionEngineType | null): engineType is AcpEngineType {
  return engineType === 'antigravity-acp' || engineType === 'codex-acp'
}

export type ThinkingLevel = 'auto' | 'off' | 'low' | 'medium' | 'high' | 'max' | string

export interface AcpConfigChoice {
  value: string
  name: string
  description?: string
}

export interface AcpConfigOption {
  id: string
  name: string
  category?: 'model' | 'thought_level' | 'mode' | string
  description?: string
  currentValue: string
  options: AcpConfigChoice[]
}

export interface AcpRuntimeConfig {
  command: string
  args: string[]
  env?: Record<string, string>
  forwardMcpServers: boolean
}

export interface AntigravityDesktopInfo {
  detected: boolean
  installDir?: string
  executablePath?: string
  version?: string
  dataDir?: string
  dataDirExists: boolean
  bundledBinPath?: string
}

export interface AntigravityDiscoveryInfo {
  desktop: AntigravityDesktopInfo
  cliDetected: boolean
  resolvedAcpCommand?: string
  cliSource?: 'custom' | 'path' | 'desktop-bin' | 'local-install'
  cliVersion?: string
  conversationServiceAvailable: boolean
  scannedAt: number
}

export type AcpConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface AcpSlashCommand {
  acceptsArguments: boolean
  name: string
  description?: string
  inputHint?: string
}

export interface AcpContextUsage {
  used: number
  size: number
  updatedAt: number
}

export interface AcpConnectionState {
  engineType?: AcpEngineType
  status: AcpConnectionStatus
  command: string
  args: string[]
  cliDetected: boolean
  cliVersion?: string
  protocolVersion?: number | string
  agentName?: string
  discovery?: AntigravityDiscoveryInfo
  configOptions: AcpConfigOption[]
  availableCommands?: AcpSlashCommand[]
  contextUsage?: AcpContextUsage
  forwardedMcpCount: number
  error?: GoogleRpcError
  updatedAt: number
}
