import type {
  GoogleCanonicalStatus,
  GoogleErrorSource,
  GoogleRpcError
} from '../../shared/types/errors'

const STATUS_TO_HTTP: Record<GoogleCanonicalStatus, number> = {
  OK: 200,
  CANCELLED: 499,
  UNKNOWN: 500,
  INVALID_ARGUMENT: 400,
  DEADLINE_EXCEEDED: 504,
  NOT_FOUND: 404,
  ALREADY_EXISTS: 409,
  PERMISSION_DENIED: 403,
  RESOURCE_EXHAUSTED: 429,
  FAILED_PRECONDITION: 400,
  ABORTED: 409,
  OUT_OF_RANGE: 400,
  UNIMPLEMENTED: 501,
  INTERNAL: 500,
  UNAVAILABLE: 503,
  DATA_LOSS: 500,
  UNAUTHENTICATED: 401
}

const DEFAULT_HINTS: Partial<Record<GoogleCanonicalStatus, string>> = {
  UNAUTHENTICATED: '请检查 API Key 或 Google Antigravity CLI (`agy`) 登录认证状态是否有效。',
  PERMISSION_DENIED: '当前账号或密钥无权访问该模型/操作，请核对权限范围或工作区授权设置。',
  RESOURCE_EXHAUSTED: '请求配额或速率已达上限，请稍后重试，或在当前分支下切换其他可用模型。',
  NOT_FOUND: '目标模型、服务端点或本地 CLI 可执行文件未找到，请核对模型 ID 或路径配置。',
  INVALID_ARGUMENT: '请求参数不被上游接受（如不支持的思考强度或上下文格式），可调整配置后重试。',
  FAILED_PRECONDITION: '当前会话或运行环境不满足执行前置条件（如会话分支已锁定或未安装 agy CLI）。',
  DEADLINE_EXCEEDED: '上游响应超时，请检查网络连接、代理设置或切换响应更快的模型。',
  UNAVAILABLE: '上游服务暂时不可用或本地 ACP 进程已断开，请尝试重新连接。',
  CANCELLED: '本次请求已由用户或系统取消。',
  INTERNAL: '上游服务或执行引擎发生内部错误，可展开下方原始诊断 JSON 排查详情。'
}

export function createGoogleRpcError(
  status: GoogleCanonicalStatus,
  message: string,
  source: GoogleErrorSource,
  options?: {
    code?: number
    hint?: string
    rawMessage?: string
    details?: Record<string, unknown>
  }
): GoogleRpcError {
  return {
    code: options?.code ?? STATUS_TO_HTTP[status] ?? 500,
    status,
    message,
    source,
    hint: options?.hint ?? DEFAULT_HINTS[status],
    rawMessage: options?.rawMessage,
    details: options?.details,
    timestamp: Date.now()
  }
}

export function isGoogleRpcError(value: unknown): value is GoogleRpcError {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as GoogleRpcError).status === 'string' &&
    typeof (value as GoogleRpcError).code === 'number' &&
    typeof (value as GoogleRpcError).message === 'string' &&
    typeof (value as GoogleRpcError).source === 'string'
  )
}

function mapHttpToCanonical(httpCode: number): GoogleCanonicalStatus {
  if (httpCode === 400) return 'INVALID_ARGUMENT'
  if (httpCode === 401) return 'UNAUTHENTICATED'
  if (httpCode === 403) return 'PERMISSION_DENIED'
  if (httpCode === 404) return 'NOT_FOUND'
  if (httpCode === 408 || httpCode === 504) return 'DEADLINE_EXCEEDED'
  if (httpCode === 409) return 'ABORTED'
  if (httpCode === 429) return 'RESOURCE_EXHAUSTED'
  if (httpCode === 499) return 'CANCELLED'
  if (httpCode === 501) return 'UNIMPLEMENTED'
  if (httpCode === 502 || httpCode === 503) return 'UNAVAILABLE'
  return 'INTERNAL'
}

function mapJsonRpcCode(rpcCode: number): GoogleCanonicalStatus {
  if (rpcCode === -32700 || rpcCode === -32600 || rpcCode === -32602) return 'INVALID_ARGUMENT'
  if (rpcCode === -32601) return 'UNIMPLEMENTED'
  if (rpcCode === -32603) return 'INTERNAL'
  if (rpcCode === -32000) return 'UNAUTHENTICATED'
  return 'UNKNOWN'
}

export function normalizeToGoogleRpcError(
  err: unknown,
  source: GoogleErrorSource,
  extraDetails?: Record<string, unknown>
): GoogleRpcError {
  if (isGoogleRpcError(err)) {
    return extraDetails
      ? { ...err, details: { ...(err.details ?? {}), ...extraDetails } }
      : err
  }

  const obj = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>
  const nestedError =
    obj.error && typeof obj.error === 'object' ? (obj.error as Record<string, unknown>) : undefined

  const rawMsg =
    (typeof nestedError?.message === 'string' && nestedError.message) ||
    (typeof obj.message === 'string' && obj.message) ||
    (err instanceof Error ? err.message : String(err ?? 'Unknown error'))

  const lower = rawMsg.toLowerCase()
  const sysCode = typeof obj.code === 'string' ? obj.code : undefined
  const numStatus =
    typeof obj.status === 'number'
      ? obj.status
      : typeof obj.statusCode === 'number'
        ? obj.statusCode
        : typeof nestedError?.code === 'number'
          ? nestedError.code
          : undefined
  const rpcCode = typeof obj.code === 'number' ? obj.code : undefined
  const canonicalFromObj =
    typeof nestedError?.status === 'string' && nestedError.status in STATUS_TO_HTTP
      ? (nestedError.status as GoogleCanonicalStatus)
      : typeof obj.status === 'string' && obj.status in STATUS_TO_HTTP
        ? (obj.status as GoogleCanonicalStatus)
        : undefined

  let status: GoogleCanonicalStatus = 'INTERNAL'
  let hint: string | undefined

  if (canonicalFromObj) {
    status = canonicalFromObj
  } else if (sysCode === 'ENOENT') {
    status = 'NOT_FOUND'
    hint =
      source === 'antigravity-acp'
        ? '未在系统中找到 `agy` 可执行文件。请先安装 Google Antigravity CLI，或在「设置 → ACP 引擎」中手动指定 agy 路径。'
        : source === 'codex-acp'
          ? '未在系统中找到 `codex-acp` 可执行文件。请安装 @agentclientprotocol/codex-acp，或在「设置 → ACP 引擎」中手动指定路径。'
          : '目标可执行文件或路径不存在，请检查配置。'
  } else if (sysCode === 'ECONNREFUSED' || sysCode === 'ENOTFOUND' || sysCode === 'ECONNRESET') {
    status = 'UNAVAILABLE'
    hint = '无法连接到目标服务地址，请检查网络、本地代理或服务进程是否运行。'
  } else if (sysCode === 'ETIMEDOUT' || obj.name === 'TimeoutError' || lower.includes('timeout')) {
    status = 'DEADLINE_EXCEEDED'
  } else if (obj.name === 'AbortError' || lower.includes('aborted') || lower.includes('cancelled')) {
    status = 'CANCELLED'
  } else if (numStatus && numStatus >= 400 && numStatus < 600) {
    status = mapHttpToCanonical(numStatus)
  } else if (rpcCode !== undefined && rpcCode < 0) {
    status = mapJsonRpcCode(rpcCode)
  } else if (
    lower.includes('api key') ||
    lower.includes('unauthorized') ||
    lower.includes('unauthenticated') ||
    lower.includes('401') ||
    lower.includes('not logged in') ||
    lower.includes('auth')
  ) {
    status = 'UNAUTHENTICATED'
  } else if (
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('too many requests') ||
    lower.includes('429')
  ) {
    status = 'RESOURCE_EXHAUSTED'
  } else if (lower.includes('permission') || lower.includes('forbidden') || lower.includes('403')) {
    status = 'PERMISSION_DENIED'
  } else if (lower.includes('not found') || lower.includes('404') || lower.includes('does not exist')) {
    status = 'NOT_FOUND'
  } else if (
    lower.includes('invalid') ||
    lower.includes('bad request') ||
    lower.includes('unsupported') ||
    lower.includes('400')
  ) {
    status = 'INVALID_ARGUMENT'
  } else if (lower.includes('overloaded') || lower.includes('unavailable') || lower.includes('503') || lower.includes('502')) {
    status = 'UNAVAILABLE'
  }

  const code = numStatus && numStatus >= 400 && numStatus < 600 ? numStatus : STATUS_TO_HTTP[status]
  const details: Record<string, unknown> = {
    ...(sysCode ? { systemCode: sysCode } : {}),
    ...(rpcCode !== undefined ? { jsonRpcCode: rpcCode } : {}),
    ...(nestedError ? { upstream: nestedError } : {}),
    ...(extraDetails ?? {})
  }

  return createGoogleRpcError(status, rawMsg, source, {
    code,
    hint,
    rawMessage: rawMsg,
    details: Object.keys(details).length > 0 ? details : undefined
  })
}
