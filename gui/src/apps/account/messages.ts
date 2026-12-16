import type { LocaleMessage } from '@/utils/i18n'
import type { ActiveInteraction, EndedInteraction, Interaction } from '@/apis/account/interactions'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'

export const invalidEntry = {
  en: 'This sign-in link is invalid. Start again from the app.',
  zh: '登录链接无效，请从应用重新发起登录。'
}

export const unavailable = {
  en: 'This request is no longer available. Please start again.',
  zh: '此请求已失效，请重新开始。'
}

export const changedMethods = {
  en: 'Sign-in methods changed. Review the updated list.',
  zh: '登录方式有变化，请查看更新后的列表。'
}

const results: Record<NonNullable<Interaction['resultCode']>, LocaleMessage> = {
  authenticationCancelled: {
    en: 'Authentication cancelled. Try again or choose another method.',
    zh: '已取消验证。请重试或选择其他方式。'
  },
  authenticationFailed: {
    en: 'Authentication failed. Try again or choose another method.',
    zh: '验证失败，请重试或选择其他方式。'
  },
  identityInUse: {
    en: 'This sign-in method is in use. Choose another one.',
    zh: '此登录方式已被使用，请选择其他方式。'
  },
  alreadyLinked: { en: 'This sign-in method is already linked.', zh: '此登录方式已绑定。' },
  temporarilyUnavailable: {
    en: 'The service is temporarily unavailable. Try again later.',
    zh: '服务暂时不可用，请稍后重试。'
  },
  serverError: { en: 'We could not complete this request. Try again later.', zh: '无法完成请求，请稍后重试。' }
}

export function progressMessage(state: ActiveInteraction): LocaleMessage | null {
  if (state.resultCode != null) return results[state.resultCode]
  if ((state.step === 'confirmLink' || state.step === 'confirmRemoval') && !state.actions.includes(state.step)) {
    return { en: 'Verify your account again to continue.', zh: '请重新验证账号后继续。' }
  }
  return null
}

export function outcomeMessage(state: EndedInteraction): LocaleMessage {
  switch (state.status) {
    case 'cancelled':
      return { en: 'Request cancelled.', zh: '已取消请求。' }
    case 'expired':
      return { en: 'This request expired. Start again.', zh: '请求已过期，请重新开始。' }
    case 'invalidated':
      return unavailable
    case 'failed':
      return state.resultCode === 'temporarilyUnavailable' ? results.temporarilyUnavailable : results.serverError
    case 'completed':
      switch (state.type) {
        case 'signIn':
          return { en: 'Signed in.', zh: '已登录。' }
        case 'addIdentity':
          if (state.resultCode === 'alreadyLinked') return results.alreadyLinked
          return { en: 'Sign-in method added.', zh: '已添加登录方式。' }
        case 'removeIdentity':
          return { en: 'Sign-in method removed.', zh: '已移除登录方式。' }
        case 'authorize':
          return { en: 'Authorization completed. Return to the app.', zh: '授权已完成，请返回应用。' }
      }
  }
}

export function requestError(error: unknown): LocaleMessage {
  if (error instanceof ApiException) {
    switch (error.code) {
      case ApiExceptionCode.errorForbidden:
      case ApiExceptionCode.errorNotFound:
        return unavailable
      case ApiExceptionCode.errorInvalidArgs:
        return invalidEntry
      case ApiExceptionCode.errorTooManyRequests:
        return { en: 'Too many requests. Try again later.', zh: '请求过于频繁，请稍后重试。' }
    }
  }
  return { en: 'We could not get the latest status. Try again.', zh: '无法获取最新状态，请重试。' }
}
