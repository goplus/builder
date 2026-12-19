export type AccountMethod = {
  /** Opaque reference for a single linked identity. */
  id: string
  provider: string
  nickname: string | null
  /** Account Web preview, never the original third-party URL. */
  avatar: string | null
  boundAt: string
  enabled: boolean
}

export function canRemove(methods: AccountMethod[], id: string): boolean {
  return methods.some((method) => method.id === id) && methods.some((method) => method.id !== id && method.enabled)
}
