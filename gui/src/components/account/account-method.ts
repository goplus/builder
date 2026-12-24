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
