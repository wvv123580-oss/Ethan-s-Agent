import type { ProviderConfig } from '../../shared/types/provider'
import type { SecretVault } from '../storage/secret-vault'
import type { AppStore } from '../storage/store'
import { AnthropicAdapter } from './anthropic-adapter'
import type { LLMProviderAdapter } from './base'
import { GeminiAdapter } from './gemini-adapter'
import { OpenAIAdapter } from './openai-adapter'

export class ProviderRegistry {
  constructor(
    private store: AppStore,
    private vault: SecretVault
  ) {}

  getAdapter(providerId: string): { adapter: LLMProviderAdapter; config: ProviderConfig } {
    const config = this.store.getProvider(providerId)
    if (!config) {
      throw new Error(`未找到模型厂商配置: ${providerId}`)
    }
    const apiKey = this.vault.getSecret(`provider:${providerId}`)
    if (config.requiresApiKey && !apiKey) {
      throw new Error(`厂商「${config.name}」尚未配置 API Key，请先在设置中填写。`)
    }

    let adapter: LLMProviderAdapter
    switch (config.protocol) {
      case 'anthropic':
        adapter = new AnthropicAdapter(config, apiKey)
        break
      case 'gemini':
        adapter = new GeminiAdapter(config, apiKey)
        break
      case 'openai-compatible':
      default:
        adapter = new OpenAIAdapter(config, apiKey)
        break
    }
    return { adapter, config }
  }
}
