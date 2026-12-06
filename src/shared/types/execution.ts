export type RunPhase = 'running' | 'cancelling' | 'completed' | 'failed' | 'interrupted' | 'paused';
export interface RunRecord {
    id: string;
    sessionId: string;
    phase: RunPhase;
    startedAt: number;
    updatedAt: number;
    events: {
        phase: RunPhase;
        at: number;
        detail?: string;
    }[];
}
export interface SessionInspection {
    runs: RunRecord[];
    context: {
        engine: string;
        messageCount: number;
        estimatedTokens: number;
        recoveryPending: boolean;
        remoteSessionAvailable: boolean;
        checkpointMessages: number;
        checkpointSummary: string;
        storage: 'sqlite-v2' | 'json';
        lastRequest?: {
            at: number;
            messageCount: number;
            systemTokens: number;
            checkpointMessages: number;
            ruleSources?: string[];
            recentMessages?: {id:string;role:string;preview:string}[];
        };
    };
}
export interface DevelopmentJob {
    id: string;
    sessionId: string;
    root: string;
    directory: string;
    createdAt: number;
    status: 'generating' | 'ready' | 'failed' | 'applied' | 'interrupted' | 'validation';
    tasks: {
        question: string;
        status: string;
        error?: string;
    }[];
    patches: {
        path: string;
        before: string | null;
        after: string;
        diff: string;
    }[];
    checks: {
        fingerprint?:string;
        stale?:boolean;
        command: string;
        directory: string;
        output: string;
        exitCode: number | null;
        at: number;
    }[];
    conflicts: string[];
}
