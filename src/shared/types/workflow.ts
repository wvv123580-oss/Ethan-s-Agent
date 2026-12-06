export interface Capability {
    key: string;
    label: string;
    state: 'supported' | 'unsupported' | 'unknown';
    detail: string;
}
export interface SubmissionRecord {
    id: string;
    payload: import('../ipc-channels').SendMessagePayload;
    signature?: string;
    stage: 'command_running' | 'command_done' | 'message_running' | 'completed' | 'failed' | 'uncertain' | 'dismissed';
    error?: string;
    at: number;
}
export interface WorkflowTask {
    sessionId: string;
    root: string | null;
    goal: string;
    acceptance: string[];
    steps: string[];
    blockers: string[];
    updatedAt: number;
    fingerprint: string;
    repairs: number;
    evidence: {
        command: string;
        at: number;
        exitCode: number | null;
        output: string;
        fingerprint: string;
    }[];
}
export interface WorkflowInspection {
    task: WorkflowTask | null;
    changed: boolean;
    capabilities: Capability[];
    commands: string[];
}
export function engineCapabilities(engine: string): Capability[] {
    const api = engine === 'third-party-api';
    return [
        ['recovery', '任务检查点', true], ['verification', '客户端验证工具', api], ['browser', '本机页面交互', api],
        ['symbols', '项目符号检索', api], ['workers', '隔离工具型子助手', api]
    ].map(([key, label, supported]) => ({ key: String(key), label: String(label), state: supported ? 'supported' : 'unknown', detail: supported ? '客户端提供；工具执行仍遵循当前权限' : '由 ACP 运行时提供，客户端未确认' }));
}
