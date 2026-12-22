// Fixtures for local design review and the isolated Vercel preview entry.
import type { IdentityProvider } from '@/apis/account'
import type { AccountMethod } from '@/components/account/account-method'
import picture from '@/components/asset/gen/common/param-settings/assets/character.png?no-inline'

export const previewProviders: IdentityProvider[] = [
  { name: 'google', displayName: 'Google', enabled: true },
  { name: 'github', displayName: 'GitHub', enabled: true },
  { name: 'apple', displayName: 'Apple', enabled: true },
  { name: 'x', displayName: 'X', enabled: true },
  { name: 'wechat', displayName: '微信', enabled: true },
  { name: 'qq', displayName: 'QQ', enabled: true }
]

export type PreviewAccount = {
  username: string
  displayName: string
  avatar: string
  methods: AccountMethod[]
  grant: 'none' | 'read' | 'write'
}

export function identity(provider: string, id: string, nickname: string | null, date: string): AccountMethod {
  return {
    provider,
    id,
    nickname,
    boundAt: date,
    avatar: provider === 'GitHub' && id !== 'gh2' ? picture : null,
    enabled: true
  }
}

export function exampleAccounts() {
  const wechat = identity('微信', 'wx1', '林嘉', '2026-04-08')
  const qq = identity('QQ', 'qq1', 'Jiajia', '2026-04-16')
  const github = identity('GitHub', 'gh1', 'Rowan', '2026-06-08')
  const google = identity('Google', 'go1', 'Alex', '2026-03-02')
  const main: PreviewAccount = {
    username: 'lin_jia',
    displayName: 'Jia Lin',
    avatar: '',
    methods: [wechat, qq],
    grant: 'none'
  }
  const alex: PreviewAccount = {
    username: 'alex_c',
    displayName: 'Alex Chen',
    avatar: '',
    methods: [google],
    grant: 'none'
  }
  return { wechat, qq, github, google, main, alex }
}
