/**
 * @desc Definition & helpers for API errors
 */

import { diagnosticPath } from '@/utils/diagnostics'
import type { LocaleMessage } from '@/utils/i18n'
import { Exception } from '@/utils/exception'

export class ApiException extends Exception {
  name = 'ApiException'
  userMessage: LocaleMessage | null
  meta: unknown

  constructor(
    public code: number,
    message: string,
    { req, meta }: { req: Request; meta?: unknown }
  ) {
    super(`[${code}] ${message} (${req.method} ${diagnosticPath(req.url).slice(0, 200)})`)
    this.userMessage = codeMessages[this.code as ApiExceptionCode] ?? null
    this.meta = meta ?? null
  }
}

export class OAuthException extends Exception {
  name = 'OAuthException'
  userMessage = null

  constructor(
    public error: string,
    public errorDescription: string | null,
    public errorUri: string | null,
    { req }: { req: Request }
  ) {
    super(`[${error}] ${errorDescription ?? error} (${req.method} ${diagnosticPath(req.url).slice(0, 200)})`)
  }
}

export enum ApiExceptionCode {
  errorInvalidArgs = 40001,
  errorUnauthorized = 40100,
  errorForbidden = 40300,
  errorQuotaExceeded = 40301,
  errorNotFound = 40400,
  errorConflict = 40900,
  errorResourceMoved = 40901,
  errorProjectStateMismatch = 40902,
  errorContentTooLarge = 41300,
  errorUnsupportedMediaType = 41500,
  errorTooManyRequests = 42900,
  errorRateLimitExceeded = 42901,
  errorInternalServerError = 50000,
  errorScratchFeatureNotSupported = 50101,
  errorServiceUnavailable = 50300,
  errorGatewayTimeout = 50400
}

export type MovedResourceCanonical = {
  path: string
  username?: string
  owner?: string
  name?: string
  release?: string
}

export type RetryAfterMeta = {
  // Unix timestamp in milliseconds, or null when no valid retry time is available.
  retryAfter: number | null
}

export type QuotaExceededMeta = RetryAfterMeta

export function isQuotaExceededMeta(code: number, _meta: unknown): _meta is QuotaExceededMeta {
  return code === ApiExceptionCode.errorQuotaExceeded
}

export type TooManyRequestsMeta = RetryAfterMeta

export function isTooManyRequestsMeta(code: number, _meta: unknown): _meta is TooManyRequestsMeta {
  return code === ApiExceptionCode.errorTooManyRequests
}

const codeMessages: Record<ApiExceptionCode, LocaleMessage> = {
  [ApiExceptionCode.errorInvalidArgs]: {
    en: 'invalid request parameters',
    zh: '请求参数无效'
  },
  [ApiExceptionCode.errorUnauthorized]: {
    en: 'sign in to continue',
    zh: '登录后继续'
  },
  [ApiExceptionCode.errorForbidden]: {
    en: 'you don’t have permission to do this',
    zh: '你没有执行此操作的权限'
  },
  [ApiExceptionCode.errorQuotaExceeded]: {
    en: 'usage limit reached',
    zh: '使用量已达上限'
  },
  [ApiExceptionCode.errorNotFound]: {
    en: 'item not found',
    zh: '未找到所需内容'
  },
  [ApiExceptionCode.errorConflict]: {
    en: 'you can’t complete this action in the item’s current state',
    zh: '当前状态与此操作冲突'
  },
  [ApiExceptionCode.errorResourceMoved]: {
    en: 'this item has moved',
    zh: '所需内容已迁移'
  },
  [ApiExceptionCode.errorProjectStateMismatch]: {
    en: 'the project has changed in the cloud',
    zh: '云端项目已更新'
  },
  [ApiExceptionCode.errorContentTooLarge]: {
    en: 'content is too large',
    zh: '内容过大'
  },
  [ApiExceptionCode.errorUnsupportedMediaType]: {
    en: 'unsupported media type',
    zh: '不支持此内容类型'
  },
  [ApiExceptionCode.errorTooManyRequests]: {
    en: 'too many requests',
    zh: '请求过于频繁'
  },
  [ApiExceptionCode.errorRateLimitExceeded]: {
    en: 'rate limit exceeded',
    zh: '请求过于频繁'
  },
  [ApiExceptionCode.errorInternalServerError]: {
    en: 'server error',
    zh: '服务器发生错误'
  },
  [ApiExceptionCode.errorScratchFeatureNotSupported]: {
    en: 'some Scratch features are not supported yet',
    zh: '部分 Scratch 特性暂不支持'
  },
  [ApiExceptionCode.errorServiceUnavailable]: {
    en: 'service unavailable',
    zh: '服务暂不可用'
  },
  [ApiExceptionCode.errorGatewayTimeout]: {
    en: 'request timed out',
    zh: '请求超时'
  }
}
