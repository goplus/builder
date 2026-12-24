// This display-only profile never enters the account store or authenticates API requests.
const key = 'xbuilder-account-preview-user'

type PreviewUser = { displayName: string; avatar: string; lang: 'en' | 'zh' }

export function savePreviewUser(user: PreviewUser | null) {
  try {
    if (user) sessionStorage.setItem(key, JSON.stringify(user))
    else sessionStorage.removeItem(key)
  } catch {
    // Storage may be disabled on shared devices.
  }
}

export function readPreviewUser(): PreviewUser | null {
  try {
    const user = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (typeof user?.displayName !== 'string' || !['zh', 'en'].includes(user.lang)) return null
    const avatar = user.avatar && new URL(user.avatar, location.href).origin === location.origin ? user.avatar : ''
    return { displayName: user.displayName, avatar, lang: user.lang }
  } catch {
    return null
  }
}
