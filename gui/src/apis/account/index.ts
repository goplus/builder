import type { ByPage, PaginationParams } from '@/apis/common'
import { ApiException, ApiExceptionCode, isTooManyRequestsMeta } from '@/apis/common/exception'
import { accountClient, type AccountIdentityProvider, type AccountSession, type AccountUser } from './common'

export type { AccountUser, AccountIdentityProvider as IdentityProvider }

export type CurrentAccountSession = AccountSession & {
  user: AccountUser
}

export async function getSession(signal?: AbortSignal): Promise<CurrentAccountSession | null> {
  try {
    return (await accountClient.get('/session', {}, { signal })) as CurrentAccountSession
  } catch (error) {
    if (error instanceof ApiException && error.code === ApiExceptionCode.errorUnauthorized) return null
    throw error
  }
}

export async function revokeSession(): Promise<void> {
  await accountClient.delete('/session')
}

export type Identity = {
  provider: AccountIdentityProvider
  displayName: string | null
  /** Backend-generated thumbnail, never a provider URL. */
  avatar: string | null
}

export type BoundIdentity = Identity & {
  boundAt: string
}

export type SignInMethod = BoundIdentity & {
  identityRef: string
  removable: boolean
}

export function listSignInMethods(params: PaginationParams, signal?: AbortSignal) {
  return accountClient.get('/user/identities', params, { signal }) as Promise<ByPage<SignInMethod>>
}

export function getRetryAfter(error: unknown): number | null {
  if (!(error instanceof ApiException) || !isTooManyRequestsMeta(error.code, error.meta)) return null
  const { retryAfter } = error.meta
  if (retryAfter == null || !Number.isFinite(retryAfter) || retryAfter <= Date.now()) return null
  return retryAfter
}
