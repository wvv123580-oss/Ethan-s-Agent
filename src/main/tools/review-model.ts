import crypto from 'node:crypto';
import { estimateMessageTokens } from '../agent/compactor';
import type { ContentBlock, ImageContentBlock, NormalizedMessage, TokenUsage } from '../../shared/types/provider';
import type { ToolExecutionContext } from '../../shared/types/tool';
import type { ProviderRegistry } from '../providers/registry';
import type { AppStore } from '../storage/store';
import type { RegisteredTool } from './registry';
export type ReviewModel = ReturnType<typeof createReviewModel>;
/** Each review gets a fresh model request with no tools and no parent transcript. */
export function createReviewModel(store: AppStore, providers: ProviderRegistry) {
    return (ctx: ToolExecutionContext, options: {
        vision?: boolean;
        maxTokens?: number;
        maxChars?: number;
        tools?: RegisteredTool[];
        budget?: {
            calls: number;
            tokens: number;
            inputTokens?: number;
        };
    } = {}) => {
        const session = store.getSession(ctx.sessionId);
        if (!session || session.engineType !== 'third-party-api')
            throw new Error('仅自定义模型会话支持独立审阅');
        const { adapter, config } = providers.getAdapter(session.providerId);
        const model = config.models.find((item) => item.id === session.modelId);
        if (options.vision && !model?.capabilities.vision) {
            throw new Error('请先选择支持图片输入的模型进行视觉验收');
        }
        return async (systemPrompt: string, input: string, image?: ImageContentBlock): Promise<string> => {
            ctx.signal.throwIfAborted();
            const blocks: ContentBlock[] = [{ type: 'text', text: input }];
            if (image)
                blocks.push(image);
            const messages: NormalizedMessage[] = [{
                    id: ctx.toolCallId,
                    sessionId: ctx.sessionId,
                    turnId: ctx.turnId,
                    role: 'user',
                    blocks,
                    createdAt: Date.now()
                }];
            let output = '';
            const usage: {
                value?: TokenUsage;
            } = {};
            const budget = options.budget ?? { calls: 6, tokens: 6000, inputTokens: 120000 };
            for (let step = 0; step < (options.tools?.length ? 6 : 1); step++) {
                if (budget.calls <= 0 || budget.tokens < 100)
                    throw new Error('子助手共享预算耗尽');
                const maxTokens = Math.min(2000, options.maxTokens ?? 950, budget.tokens);
                budget.calls--;
                budget.tokens -= maxTokens;
                const inputEstimate = estimateMessageTokens(messages) + Math.ceil(systemPrompt.length / 3.5);
                if (budget.inputTokens !== undefined) {
                    if (budget.inputTokens < inputEstimate)
                        throw new Error('子助手累计输入预算耗尽');
                    budget.inputTokens -= inputEstimate;
                }
                output = '';
                usage.value = undefined;
                const calls: {
                    id: string;
                    name: string;
                    input: Record<string, unknown>;
                }[] = [];
                try {
                    await adapter.streamChat({
                        model: session.modelId,
                        systemPrompt,
                        messages,
                        tools: options.tools?.map(t => t.definition) ?? [],
                        capabilities: { vision: Boolean(image), thinking: false, tools: Boolean(options.tools?.length), promptCache: false },
                        maxTokens
                    }, (chunk) => {
                        if (chunk.type === 'text_delta' && output.length < (options.maxChars ?? 2800))
                            output += chunk.delta;
                        if (chunk.type === 'usage')
                            usage.value = chunk.usage;
                        if (chunk.type === 'tool_call')
                            calls.push(chunk);
                    }, AbortSignal.any([ctx.signal, AbortSignal.timeout(45000)]));
                }
                finally {
                    output = output.trim().slice(0, Math.min(16000, options.maxChars ?? 2800));
                    const spent = (usage.value as TokenUsage | undefined)?.outputTokens ?? Math.ceil((output.length + JSON.stringify(calls).length) / 3.5);
                    budget.tokens += Math.max(0, maxTokens - spent);
                    store.recordUsage({
                        sessionId: session.id,
                        sessionTitle: session.title,
                        engineType: session.engineType,
                        providerId: config.id,
                        modelId: session.modelId,
                        inputTokens: (usage.value as TokenUsage | undefined)?.inputTokens ?? estimateMessageTokens(messages) + Math.ceil(systemPrompt.length / 3.5),
                        outputTokens: (usage.value as TokenUsage | undefined)?.outputTokens ?? Math.ceil(output.length / 3.5),
                        estimated: !usage.value
                    });
                }
                if (!calls.length)
                    break;
                if (step === 5)
                    throw new Error('子助手达到工具迭代上限');
                messages.push({ id: crypto.randomUUID(), sessionId: ctx.sessionId, turnId: ctx.turnId, role: 'assistant', createdAt: Date.now(), blocks: [...(output ? [{ type: 'text' as const, text: output }] : []), ...calls.map(c => ({ type: 'tool_call' as const, id: c.id, name: c.name, input: c.input }))] });
                const results: ContentBlock[] = [];
                for (const call of calls.slice(0, 8)) {
                    ctx.signal.throwIfAborted();
                    const tool = options.tools?.find(t => t.definition.name === call.name);
                    let result;
                    try {
                        result = tool ? await tool.execute(call.input, ctx) : { output: '工具不可用', isError: true };
                    }
                    catch (e) {
                        result = { output: String(e), isError: true };
                    }
                    results.push({ type: 'tool_result', toolCallId: call.id, name: call.name, output: result.output.slice(0, 12000), isError: result.isError });
                }
                if (calls.length > 8)
                    throw new Error('子助手单次调用工具过多');
                messages.push({ id: crypto.randomUUID(), sessionId: ctx.sessionId, turnId: ctx.turnId, role: 'user', createdAt: Date.now(), blocks: results });
            }
            ctx.signal.throwIfAborted();
            if (!output)
                throw new Error('审阅模型没有返回文字结论');
            return output;
        };
    };
}
