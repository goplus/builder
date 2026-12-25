import type { IdentityTone } from './PrototypeIdentity.vue'
import type { ProviderName } from './PrototypeMethods.vue'

export type AccountId = 'jia' | 'alex' | 'rowan'
export type ProductId = 'xbuilder' | 'xatom'
export type LoginRegion = 'domestic' | 'overseas'
export type AuthenticationResult = AccountId | 'unbound'

export type LoginMethod = {
  provider: ProviderName
  identity: string
  boundAt: string
}

export type DemoAccount = {
  id: AccountId
  name: string
  username: string
  initial: string
  tone: IdentityTone
  methods: LoginMethod[]
}

export const productNames: Record<ProductId, string> = { xbuilder: 'XBuilder', xatom: 'XAtom' }

export const providersByRegion: Record<LoginRegion, readonly ProviderName[]> = {
  domestic: ['wechat', 'qq'],
  overseas: ['github', 'google', 'apple', 'x']
}

export const providerDetails: Record<ProviderName, { label: string; initial: string; tone: IdentityTone }> = {
  wechat: { label: '微信', initial: '林', tone: 'yellow' },
  qq: { label: 'QQ', initial: 'Q', tone: 'green' },
  github: { label: 'GitHub', initial: 'J', tone: 'blue' },
  google: { label: 'Google', initial: 'G', tone: 'red' },
  apple: { label: 'Apple', initial: 'A', tone: 'grey' },
  x: { label: 'X', initial: 'X', tone: 'grey' }
}

export function createDemoAccounts(): Record<AccountId, DemoAccount> {
  return {
    jia: {
      id: 'jia',
      name: 'Jia Lin',
      username: 'qq-04a48db3648af7a1',
      initial: 'J',
      tone: 'yellow',
      methods: [
        { provider: 'wechat', identity: '林嘉', boundAt: '2026年1月18日 16:28:00' },
        { provider: 'github', identity: 'jia-dev', boundAt: '2026年6月8日 12:07:00' },
        { provider: 'qq', identity: 'Q', boundAt: '2026年8月21日 17:09:00' }
      ]
    },
    alex: {
      id: 'alex',
      name: 'Alex Chen',
      username: 'alex_c',
      initial: 'A',
      tone: 'blue',
      methods: [
        { provider: 'google', identity: 'Alex Chen', boundAt: '2026年6月8日 12:07:00' },
        { provider: 'apple', identity: 'Alex', boundAt: '2026年8月21日 17:09:00' }
      ]
    },
    rowan: {
      id: 'rowan',
      name: 'Rowan',
      username: 'rowan',
      initial: 'R',
      tone: 'purple',
      methods: []
    }
  }
}
