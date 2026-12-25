// Fixtures for local design review and the isolated Vercel preview entry.
import type { IdentityProvider } from '@/apis/account'
import type { AccountMethod } from '@/components/account/account-method'

import bear from './avatars/bear.svg?no-inline'
import cat from './avatars/cat.svg?no-inline'
import dog from './avatars/dog.svg?no-inline'
import fox from './avatars/fox.svg?no-inline'
import kitten from './avatars/kitten.svg?no-inline'
import koala from './avatars/koala.svg?no-inline'
import panda from './avatars/panda.svg?no-inline'
import puppy from './avatars/puppy.svg?no-inline'
import rabbit from './avatars/rabbit.svg?no-inline'
import tiger from './avatars/tiger.svg?no-inline'

const avatars: Record<string, string> = {
  wx1: cat,
  wx2: rabbit,
  wx3: panda,
  wx4: fox,
  qq1: bear,
  gh1: dog,
  gh2: koala,
  go1: tiger,
  Apple: kitten,
  X: puppy
}

export function previewAvatar(id: string, provider: string) {
  const number = Number(id.slice(provider.length))
  if (id.startsWith(provider) && number > 0) {
    const portraits = [fox, rabbit, koala, kitten, puppy, tiger, bear, cat, panda, dog]
    return portraits[(number - 1) % portraits.length]
  }
  return avatars[id] ?? avatars[provider] ?? (provider === 'Google' ? tiger : dog)
}

export const previewProviders: IdentityProvider[] = [
  { name: 'google', displayName: 'Google', enabled: true },
  { name: 'apple', displayName: 'Apple', enabled: true },
  { name: 'github', displayName: 'GitHub', enabled: true },
  { name: 'x', displayName: 'X', enabled: true },
  { name: 'wechat', displayName: '微信', enabled: true },
  { name: 'qq', displayName: 'QQ', enabled: true }
]

export type PreviewAccount = {
  id: string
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
    avatar: previewAvatar(id, provider),
    enabled: true
  }
}

export const wechatIdentities = [
  identity('微信', 'wx1', '林嘉', '2026-04-08'),
  identity('微信', 'wx2', '小嘉', '2026-05-08'),
  identity('微信', 'wx3', 'Alex Chen', '2026-05-12'),
  identity('微信', 'wx4', '小雨', '2026-12-19')
]

export function exampleAccounts() {
  const [wechat, , alexWechat] = wechatIdentities
  const qq = identity('QQ', 'qq1', 'Jiajia', '2026-04-16')
  const github = identity('GitHub', 'gh1', 'Rowan', '2026-06-08')
  const google = identity('Google', 'go1', 'Alex', '2026-03-02')
  const main: PreviewAccount = {
    id: '10001',
    username: 'lin_jia',
    displayName: wechat.nickname!,
    avatar: wechat.avatar!,
    methods: [wechat, qq],
    grant: 'none'
  }
  const alex: PreviewAccount = {
    id: '10002',
    username: 'alex_c',
    displayName: alexWechat.nickname!,
    avatar: alexWechat.avatar!,
    methods: [google, alexWechat],
    grant: 'none'
  }
  return { wechat, qq, github, google, main, alex }
}
