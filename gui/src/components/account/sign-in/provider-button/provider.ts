import type { IdentityProvider } from '@/apis/account'

import apple from './apple-colorful.svg'
import appleWhite from './apple-monochrome.svg'
import github from './github-colorful.svg'
import githubWhite from './github-monochrome.svg'
import google from './google-colorful.svg'
import googleWhite from './google-monochrome.svg'
import qq from './qq-colorful.svg'
import qqWhite from './qq-monochrome.svg'
import wechat from './wechat-colorful.svg'
import wechatWhite from './wechat-monochrome.svg'
import x from './x-colorful.svg'
import xWhite from './x-monochrome.svg'

type ProviderIcons = { color: string; white: string }

export const providerIcons: Record<string, ProviderIcons> = {
  apple: { color: apple, white: appleWhite },
  github: { color: github, white: githubWhite },
  google: { color: google, white: googleWhite },
  qq: { color: qq, white: qqWhite },
  wechat: { color: wechat, white: wechatWhite },
  x: { color: x, white: xWhite },
  twitter: { color: x, white: xWhite }
} satisfies Record<IdentityProvider['name'] | 'twitter', ProviderIcons>

export function signInProviders(providers: IdentityProvider[], domestic: boolean) {
  const active = providers.filter((p) => p.enabled)
  if (!domestic) return active
  const available = active.filter((p) => !['apple', 'x', 'twitter'].includes(p.name.toLowerCase()))
  const order = ['wechat', 'qq', 'github', 'google']
  const priority = (p: IdentityProvider) => {
    const index = order.indexOf(p.name)
    return index < 0 ? order.length : index
  }
  return available.sort((a, b) => priority(a) - priority(b))
}
