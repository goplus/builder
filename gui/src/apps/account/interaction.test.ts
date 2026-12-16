import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createI18n } from '@/utils/i18n'
import type { BoundIdentity, IdentityProvider, SignInMethod } from '@/apis/account'
import { accountClient } from '@/apis/account/common'
import type { ActiveInteraction, EndedInteraction } from '@/apis/account/interactions'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import App from './App.vue'
import Home from './pages/home.vue'
import SignIn from './pages/sign-in.vue'

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.stubGlobal('navigator', { locks: { request: (_name: string, _options: object, run: () => void) => run() } })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
  sessionStorage.clear()
})

async function openPage(path = '/sign-in#interaction=test') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Home },
      { path: '/sign-in', component: SignIn }
    ]
  })
  const i18n = createI18n({ lang: 'en' })
  await router.push(path)
  const wrapper = mount(App, { global: { plugins: [router, i18n], stubs: { TransitionGroup: false } } })
  await flushPromises()
  function button(text: string) {
    const matching = wrapper.findAll('button').find((item) => item.text() === text)
    if (matching == null) throw new Error(`Missing button: ${text}. Page: ${wrapper.text()}`)
    return matching
  }
  async function click(text: string) {
    await button(text).trigger('click')
    await flushPromises()
  }
  return { router, i18n, wrapper, button, click }
}

function progress() {
  return {
    handle: 'test',
    version: 2,
    expiresAt: new Date(Date.now() + 120000).toISOString()
  }
}

function provider(enabled = true): IdentityProvider {
  return { name: 'github', displayName: 'GitHub', enabled }
}

function authorization() {
  return {
    ...progress(),
    type: 'authorize',
    status: 'active',
    app: { displayName: 'Example App' },
    scope: 'account:user:read account:user:write'
  } as const
}

function localSignIn() {
  return {
    ...progress(),
    type: 'signIn',
    status: 'active',
    step: 'signIn',
    providers: [provider()],
    actions: ['authenticate', 'signInWithPassword', 'cancel']
  } satisfies ActiveInteraction
}

function state() {
  return { ...localSignIn(), ...authorization() } satisfies ActiveInteraction
}

function ended(type: EndedInteraction['type'], status: EndedInteraction['status'], version: number): EndedInteraction {
  return { ...progress(), type, status, version, actions: [] }
}

function account(username = 'alex') {
  return { username, displayName: username.toUpperCase(), avatar: 'data:image/png;base64,AA==' }
}

function conflict() {
  return new ApiException(ApiExceptionCode.errorConflict, 'conflict', { req: new Request('https://example.test/') })
}

function deferred() {
  let resolve!: (value: unknown) => void
  const promise = new Promise((r) => {
    resolve = r
  })
  return { promise, resolve }
}

function restore() {
  // happy-dom aliases PageTransitionEvent to Event, which ignores the persisted option.
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
}

describe('Account navigation', () => {
  it('replaces PAR parameters, shows the requested scopes and preserves the chosen language on restore', async () => {
    const post = vi.spyOn(accountClient, 'post').mockResolvedValue(state())
    const get = vi.spyOn(accountClient, 'get').mockResolvedValue(state())
    const { wrapper, i18n, router } = await openPage('/sign-in?clientID=app&requestURI=urn:par&uiLocales=fr+zh+en')
    expect(post).toHaveBeenCalledWith(
      '/interactions',
      { type: 'authorize', clientID: 'app', requestURI: 'urn:par' },
      expect.anything()
    )
    expect(router.currentRoute.value.fullPath).toBe('/sign-in#interaction=test')
    expect(get).not.toHaveBeenCalled()
    expect(i18n.lang.value).toBe('zh')
    expect(wrapper.text()).toContain('Example App')
    expect(wrapper.text()).toContain('查看你的账号资料')
    expect(wrapper.text()).toContain('修改你的账号资料')
    i18n.setLang('en')
    restore()
    await flushPromises()
    expect(i18n.lang.value).toBe('en')
    expect(get).toHaveBeenCalledOnce()
    expect(post).toHaveBeenCalledOnce()
  })

  it('does not start a local interaction after an invalid entry or missing progress', async () => {
    const get = vi
      .spyOn(accountClient, 'get')
      .mockRejectedValue(new ApiException(40400, 'missing', { req: new Request('https://example.test/') }))
    const post = vi.spyOn(accountClient, 'post')
    const { router, wrapper } = await openPage('/sign-in?clientID=app#interaction=test')
    expect(wrapper.text()).toContain('invalid')
    expect(get).not.toHaveBeenCalled()
    await router.push('/sign-in#interaction=missing')
    await flushPromises()
    expect(wrapper.text()).toContain('no longer available')
    expect(post).not.toHaveBeenCalled()
  })

  it('does not blame the browser when another tab changes the session', async () => {
    vi.spyOn(accountClient, 'get').mockRejectedValue(
      new ApiException(40300, 'forbidden', { req: new Request('https://example.test/') })
    )
    const { wrapper, i18n } = await openPage()
    expect(wrapper.text()).toContain('This request is no longer available. Please start again.')
    i18n.setLang('zh')
    await flushPromises()
    expect(wrapper.text()).toContain('此请求已失效，请重新开始。')
  })

  it('offers to return to the app only while the server allows it', async () => {
    const expired = ended('authorize', 'expired', 3)
    vi.spyOn(accountClient, 'get')
      .mockResolvedValueOnce({
        ...progress(),
        type: 'authorize',
        version: 3,
        status: 'expired',
        actions: ['returnToApp']
      } satisfies EndedInteraction)
      .mockResolvedValueOnce(expired)
    const navigate = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    const { wrapper, click } = await openPage()
    expect(navigate).not.toHaveBeenCalled()
    await click('Return to app')
    expect(navigate).toHaveBeenCalledOnce()
    restore()
    await flushPromises()
    expect(wrapper.text()).toContain('This request expired')
    expect(wrapper.text()).not.toContain('Return to app')
    expect(navigate).toHaveBeenCalledOnce()
  })

  it('removes the local handle after cancellation and waits for an explicit restart', async () => {
    const post = vi
      .spyOn(accountClient, 'post')
      .mockResolvedValueOnce(localSignIn())
      .mockResolvedValueOnce(ended('signIn', 'cancelled', 3))
      .mockResolvedValueOnce({ ...localSignIn(), handle: 'new' })
    const { click, router } = await openPage('/sign-in')
    expect(router.currentRoute.value.fullPath).toBe('/sign-in#interaction=test')
    await click('Cancel')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/sign-in'))
    restore()
    await flushPromises()
    expect(post).toHaveBeenCalledTimes(2)
    await click('Sign in again')
    expect(router.currentRoute.value.fullPath).toBe('/sign-in#interaction=new')
  })
})

describe('Interaction recovery', () => {
  const storageKey = 'builder-account-continuations'

  it.each(['failed', 'delayed'])('refreshes once when a %s submission outlasts the interaction', async (outcome) => {
    vi.useFakeTimers()
    const expiresAt = new Date(Date.now() + 1000).toISOString()
    const active = { ...localSignIn(), providers: [], expiresAt }
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce(active)
      .mockResolvedValue({ ...ended('signIn', 'expired', 4), expiresAt })
    const post = vi.spyOn(accountClient, 'post').mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      if (outcome === 'failed') throw new Error('Connection lost')
      return { ...active, version: 3, resultCode: 'authenticationFailed' }
    })
    const { wrapper } = await openPage()
    await wrapper.get('input[autocomplete=username]').setValue('alex')
    await wrapper.get('input[type=password]').setValue('sample')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(1001)
    expect(get).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(500)
    await flushPromises()
    expect(wrapper.text()).toContain('This request expired')
    expect(get).toHaveBeenCalledTimes(2)
    expect(post).toHaveBeenCalledOnce()
  })

  function readyToContinue() {
    return {
      ...authorization(),
      step: 'awaitAuthentication',
      provider: provider(),
      attemptExpiresAt: new Date(Date.now() + 30_000).toISOString(),
      actions: ['continueAuthentication', 'cancel']
    }
  }

  it('offers manual continuation when the browser cannot store a redirect marker', async () => {
    vi.spyOn(accountClient, 'get').mockResolvedValue(readyToContinue())
    const setItem = vi.fn(() => {
      throw new DOMException('Storage full', 'QuotaExceededError')
    })
    vi.stubGlobal('localStorage', { getItem: () => null, setItem })
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    const { click } = await openPage()
    await vi.waitFor(() => expect(setItem).toHaveBeenCalledOnce())
    expect(submit).not.toHaveBeenCalled()
    await click('Continue')
    expect(submit).toHaveBeenCalledOnce()
  })

  it('continues once across full page loads without suppressing another interaction or version', async () => {
    const waiting = readyToContinue()
    const get = vi.spyOn(accountClient, 'get').mockResolvedValue(waiting)
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    const original = await openPage()
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce())
    original.wrapper.unmount()
    const redirected = await openPage()
    await vi.waitFor(() => expect(redirected.wrapper.text()).toContain('Continue'))
    expect(submit).toHaveBeenCalledOnce()
    get.mockResolvedValueOnce({ ...waiting, handle: 'other' })
    await redirected.router.push('/sign-in#interaction=other')
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    get.mockResolvedValueOnce({ ...waiting, version: 4 })
    await redirected.router.push('/sign-in#interaction=test')
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(3))
    const markers = JSON.parse(localStorage.getItem(storageKey)!)
    expect(markers).toHaveLength(2)
    expect(markers.map((item: { version: number }) => item.version).sort()).toEqual([2, 4])
  })

  it('shares a claim across tabs without storing interaction details or blocking a status check', async () => {
    const waiting = { ...readyToContinue(), handle: 'private-handle', version: 4 }
    const get = vi.spyOn(accountClient, 'get').mockResolvedValue(waiting)
    const lock = vi.spyOn(navigator.locks, 'request')
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    const url = '/sign-in#interaction=private-handle'
    await openPage(url)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce())
    expect(sessionStorage.length).toBe(0)
    expect(localStorage.length).toBe(1)
    expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual([
      {
        digest: expect.stringMatching(/^[A-Za-z0-9+/]{43}=$/),
        version: 4,
        expiresAt: Date.parse(waiting.attemptExpiresAt)
      }
    ])
    const second = await openPage(url)
    await vi.waitFor(() => expect(lock).toHaveBeenCalledTimes(4))
    expect(lock).toHaveBeenLastCalledWith(storageKey, { signal: expect.any(AbortSignal) }, expect.any(Function))
    expect(second.button('Continue').attributes('disabled')).toBeUndefined()
    get.mockResolvedValueOnce({ ...waiting, version: 2 })
    await second.click('Check status')
    await vi.waitFor(() => expect(lock).toHaveBeenCalledTimes(5))
    expect(JSON.parse(localStorage.getItem(storageKey)!)[0].version).toBe(4)
    get.mockResolvedValueOnce({ ...state(), handle: waiting.handle, version: 5 })
    await second.click('Check status')
    expect(second.wrapper.text()).toContain('Sign in with GitHub')
    expect(submit).toHaveBeenCalledOnce()
  })

  it.each([true, false])('prunes expired claims with the claiming page still open: %s', async (open) => {
    vi.useFakeTimers()
    const waiting = readyToContinue()
    const get = vi.spyOn(accountClient, 'get').mockResolvedValueOnce(waiting).mockResolvedValue(state())
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    const first = await openPage()
    await vi.waitFor(() => expect(localStorage.getItem(storageKey)).not.toBeNull())
    if (!open) first.wrapper.unmount()
    await vi.advanceTimersByTimeAsync(30_001)
    if (!open) await openPage()
    expect(localStorage.getItem(storageKey)).toBeNull()
    expect(get).toHaveBeenCalledTimes(open ? 1 : 2)
  })

  it('submits only the newly available continuation and never repeats it after a cached restore', async () => {
    const waiting = {
      ...authorization(),
      step: 'awaitAuthentication',
      provider: provider(),
      attemptExpiresAt: new Date(Date.now() + 30_000).toISOString(),
      actions: ['retryAuthentication', 'cancel']
    }
    const completed = { ...waiting, actions: ['continueAuthentication', 'cancel'] }
    const restored = deferred()
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce(waiting)
      .mockResolvedValueOnce(completed)
      .mockReturnValueOnce(restored.promise)
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    const { click, wrapper } = await openPage()
    expect(submit).not.toHaveBeenCalled()
    await click('Check status')
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce())
    expect(wrapper.text()).toContain('Redirecting')
    restore()
    await flushPromises()
    expect(wrapper.text()).not.toContain('Continue')
    restored.resolve(completed)
    await flushPromises()
    expect(wrapper.text()).toContain('Continue')
    expect(get).toHaveBeenCalledTimes(3)
    expect(submit).toHaveBeenCalledOnce()
  })

  it('rereads when an attempt expires and uses the latest actions even at the same version', async () => {
    vi.useFakeTimers()
    const waiting = {
      ...authorization(),
      step: 'awaitAuthentication',
      provider: provider(),
      attemptExpiresAt: new Date(Date.now() + 5000).toISOString(),
      actions: ['cancel']
    }
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce(waiting)
      .mockResolvedValue({ ...waiting, actions: ['retryAuthentication', 'cancel'] })
    const { wrapper } = await openPage()
    expect(wrapper.text()).not.toContain('Try again')
    await vi.advanceTimersByTimeAsync(5001)
    await flushPromises()
    expect(get).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('Try again')
  })
})

describe('Concurrent navigation', () => {
  it('ignores obsolete history reads and does not replay a choice after a conflict', async () => {
    const stale = deferred()
    const current = {
      ...authorization(),
      handle: 'new',
      step: 'chooseAccount',
      verifiedAccount: account('casey'),
      currentAccount: account(),
      pendingIdentity: { provider: provider(), avatar: null, displayName: 'verified' },
      actions: ['switchAccount', 'continueToApp', 'cancel']
    } satisfies ActiveInteraction
    const get = vi
      .spyOn(accountClient, 'get')
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce({ ...current, version: 3, step: 'reviewPermissions', actions: ['approve', 'cancel'] })
    const post = vi.spyOn(accountClient, 'post').mockRejectedValue(conflict())
    const { wrapper, router, click } = await openPage()
    await router.push('/sign-in#interaction=new')
    await flushPromises()
    expect(wrapper.text()).toContain('@casey')
    await click('Switch to this account')
    expect(post).toHaveBeenCalledWith(
      '/interactions/new/actions',
      { action: 'switchAccount', expectedVersion: 2 },
      expect.anything()
    )
    expect(get).toHaveBeenCalledTimes(3)
    expect(post).toHaveBeenCalledOnce()
    stale.resolve(state())
    await flushPromises()
    expect(wrapper.text()).toContain('Allow access')
    expect(wrapper.text()).toContain('Deny access')
    expect(router.currentRoute.value.fullPath).toBe('/sign-in#interaction=new')
  })

  it('never revokes a session to reveal alternative sign-in methods', async () => {
    vi.spyOn(accountClient, 'get').mockResolvedValue({
      ...state(),
      currentAccount: account(),
      actions: [...state().actions, 'continueToApp']
    })
    const revoke = vi.spyOn(accountClient, 'delete')
    const post = vi.spyOn(accountClient, 'post')
    const { click, wrapper } = await openPage()
    expect(wrapper.text()).toContain('@alex')
    await click('Use another account')
    expect(wrapper.text()).toContain('Sign in with GitHub')
    expect(revoke).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  it('does not offer another account when there are no alternative methods', async () => {
    vi.spyOn(accountClient, 'get').mockResolvedValue({
      ...state(),
      currentAccount: account(),
      providers: [],
      actions: ['continueToApp', 'cancel']
    })
    const { wrapper } = await openPage()
    expect(wrapper.text()).toContain('Continue to app')
    expect(wrapper.text()).not.toContain('Use another account')
  })
})

describe('Profile creation', () => {
  function resolution() {
    return {
      ...authorization(),
      step: 'resolveIdentity',
      actions: ['checkUsername', 'createAccount', 'linkAccount', 'chooseSignInMethod', 'cancel'],
      currentAccount: account(),
      pendingIdentity: {
        provider: provider(),
        displayName: '<b>Not markup</b>',
        avatar: 'data:image/png;base64,AQ=='
      },
      profileSuggestion: { username: 'new-user', displayName: null, defaultAvatar: 'data:image/png;base64,Ag==' }
    } satisfies ActiveInteraction
  }

  it('does not submit a username check on the way to collapsing the profile form', async () => {
    vi.spyOn(accountClient, 'get').mockResolvedValue(resolution())
    const post = vi.spyOn(accountClient, 'post')
    const { wrapper, button, click } = await openPage()
    await click('Create a new account')
    const input = wrapper.get('form input')
    await input.setValue('edited')
    await input.trigger('blur', { relatedTarget: button('Back to account options').element })
    await click('Back to account options')
    expect(post).not.toHaveBeenCalled()
    await click('Create a new account')
    expect(wrapper.get<HTMLInputElement>('form input').element.value).toBe('edited')
  })

  it('keeps a draft and ignores superseded checks, including a check overtaken by submission', async () => {
    vi.spyOn(accountClient, 'get').mockResolvedValue(resolution())
    const first = deferred()
    const second = deferred()
    const post = vi
      .spyOn(accountClient, 'post')
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ available: true })
      .mockReturnValueOnce(second.promise)
      .mockResolvedValueOnce({ ...resolution(), fieldErrors: { username: 'unavailable' } })
    const { wrapper, click } = await openPage()
    expect(wrapper.text()).toContain('<b>Not markup</b>')
    expect(wrapper.find('b').exists()).toBe(false)
    await click('Create a new account')
    expect(post).not.toHaveBeenCalled()
    const [username, displayName] = wrapper.findAll<HTMLInputElement>('form input')
    await username.setValue('first')
    expect(displayName.element.value).toBe('first')
    await username.trigger('blur')
    await displayName.setValue('Custom name')
    await username.setValue('second')
    await username.trigger('blur')
    await flushPromises()
    first.resolve({ available: false })
    await flushPromises()
    expect(wrapper.text()).toContain('Username available')
    await username.setValue('last')
    await username.trigger('blur')
    await wrapper.get('input[value="default"]').setValue()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenLastCalledWith(
      '/interactions/test/actions',
      {
        expectedVersion: 2,
        action: 'createAccount',
        username: 'last',
        displayName: 'Custom name',
        avatarSource: 'default'
      },
      expect.anything()
    )
    second.resolve({ available: true })
    await flushPromises()
    expect(wrapper.text()).toContain('username is taken')
    expect(wrapper.text()).not.toContain('Username available')
    expect(displayName.element.value).toBe('Custom name')
    expect(username.element.value).toBe('last')
    expect(wrapper.get<HTMLInputElement>('input[value="default"]').element.checked).toBe(true)
  })

  it('replaces a username conflict with the latest check result even if the input has not changed', async () => {
    vi.spyOn(accountClient, 'get').mockResolvedValue(resolution())
    vi.spyOn(accountClient, 'post')
      .mockResolvedValueOnce({ available: false })
      .mockRejectedValueOnce(new Error('Connection lost'))
    const { wrapper, click } = await openPage()
    await click('Create a new account')
    const username = wrapper.get('form input')
    await username.trigger('blur')
    await flushPromises()
    expect(wrapper.text()).toContain('username is taken')
    await username.trigger('blur')
    await flushPromises()
    expect(wrapper.text()).toContain('Could not check this username')
    expect(wrapper.text()).not.toContain('username is taken')
    expect(username.attributes('aria-invalid')).toBe('false')
  })

  it('discards an earlier draft when another tab changes identity and starts verifying an account', async () => {
    const second = resolution()
    second.profileSuggestion.username = 'second-user'
    second.pendingIdentity.displayName = 'Second user'
    vi.spyOn(accountClient, 'get')
      .mockResolvedValueOnce(resolution())
      .mockResolvedValueOnce({
        ...state(),
        version: 8,
        step: 'proveAccountControl',
        currentAccount: account(),
        pendingIdentity: second.pendingIdentity,
        actions: ['authenticate', 'proveWithPassword', 'chooseResolution', 'chooseSignInMethod', 'cancel']
      })
    vi.spyOn(accountClient, 'post').mockResolvedValueOnce({ ...second, version: 9 })
    const { wrapper, click } = await openPage()
    await click('Create a new account')
    const [username, displayName] = wrapper.findAll('form input')
    await username.setValue('first-user')
    await displayName.setValue('First user')
    restore()
    await flushPromises()
    await click('Back to account options')
    await click('Create a new account')
    const fields = wrapper.findAll<HTMLInputElement>('form input')
    expect(fields[0].element.value).toBe('second-user')
    expect(fields[1].element.value).toBe('second-user')
  })

  it('preserves the page draft through proof navigation but clears it on identity selection', async () => {
    const profile = resolution()
    const verification = {
      ...authorization(),
      version: 3,
      step: 'proveAccountControl',
      currentAccount: profile.currentAccount,
      pendingIdentity: profile.pendingIdentity,
      providers: [provider()],
      actions: ['authenticate', 'chooseResolution', 'cancel']
    } satisfies ActiveInteraction
    const waiting = {
      ...authorization(),
      version: 4,
      step: 'awaitAuthentication',
      provider: provider(),
      actions: ['verifyAgain', 'chooseResolution', 'cancel'],
      attemptExpiresAt: new Date(Date.now() + 30000).toISOString()
    }
    const get = vi.spyOn(accountClient, 'get').mockResolvedValueOnce(profile).mockResolvedValueOnce(waiting)
    vi.spyOn(accountClient, 'post')
      .mockResolvedValueOnce(verification)
      .mockResolvedValueOnce({ ...profile, version: 5 })
      .mockResolvedValueOnce({ ...state(), version: 6 })
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    const { wrapper, click } = await openPage()
    await click('Create a new account')
    await wrapper.get('form input').setValue('unsaved')
    await wrapper.get('input[value="default"]').setValue()
    await click('Back to account options')
    await click('Link to another account')
    await click('Verify with GitHub')
    expect(wrapper.text()).toContain('Redirecting')
    expect(sessionStorage.length).toBe(0)
    restore()
    await flushPromises()
    await click('Back to account options')
    await click('Create a new account')
    expect(wrapper.get<HTMLInputElement>('form input').element.value).toBe('unsaved')
    expect(wrapper.get<HTMLInputElement>('input[value="default"]').element.checked).toBe(true)
    await click('Choose another sign-in method')
    get.mockResolvedValueOnce({ ...profile, version: 8 })
    restore()
    await flushPromises()
    await click('Create a new account')
    expect(wrapper.get<HTMLInputElement>('form input').element.value).toBe('new-user')
  })

  it('accepts 100 Unicode code points, but not 101, after trimming the display name', async () => {
    vi.spyOn(accountClient, 'get').mockResolvedValue(resolution())
    const post = vi.spyOn(accountClient, 'post').mockResolvedValue(resolution())
    const { wrapper, click } = await openPage()
    await click('Create a new account')
    const name = wrapper.findAll('form input')[1]
    const input = String.fromCodePoint(0x20000).repeat(100)
    await name.setValue(input + 'a')
    await wrapper.get('form').trigger('submit')
    expect(post).not.toHaveBeenCalled()
    await name.setValue(' ' + input + ' ')
    await wrapper.get('form').trigger('submit')
    expect(post).toHaveBeenCalledWith(
      '/interactions/test/actions',
      expect.objectContaining({ displayName: input }),
      expect.anything()
    )
  })

  it('requires a new preview or an explicit default choice on expiry, but permits retrying an upload', async () => {
    const initial = resolution()
    const failed = { ...initial, fieldErrors: { avatarSource: 'unavailable' } }
    vi.spyOn(accountClient, 'get').mockResolvedValue(initial)
    const post = vi
      .spyOn(accountClient, 'post')
      .mockResolvedValueOnce({
        ...failed,
        actions: [...initial.actions, 'retryAvatar'],
        pendingIdentity: { ...initial.pendingIdentity, avatar: null }
      })
      .mockResolvedValueOnce({ ...initial, version: 3 })
      .mockResolvedValueOnce({ ...failed, version: 3 })
      .mockResolvedValueOnce({ ...initial, version: 4 })
    const { wrapper, click } = await openPage()
    await click('Create a new account')
    await wrapper.get('form input').setValue('draft')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeDefined()
    expect(wrapper.get<HTMLInputElement>('input[value=default]').element.checked).toBe(false)
    await click('Retry avatar')
    expect(wrapper.get<HTMLInputElement>('input[value=provider]').element.checked).toBe(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('Could not save this avatar')
    expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeUndefined()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenLastCalledWith(
      '/interactions/test/actions',
      {
        action: 'createAccount',
        username: 'draft',
        displayName: 'draft',
        avatarSource: 'provider',
        expectedVersion: 3
      },
      expect.anything()
    )
    expect(post).toHaveBeenCalledTimes(4)
  })

  it('renders names as text and keeps provider previews separate from public account avatars', async () => {
    const initial = resolution()
    const text = '<i>Sample name</i>'
    vi.spyOn(accountClient, 'get').mockResolvedValue({
      ...initial,
      pendingIdentity: { ...initial.pendingIdentity, avatar: 'data:image/svg+xml;base64,AAAA', displayName: text },
      currentAccount: { ...account(), avatar: 'https://avatar.example/image.png', displayName: text }
    })
    const { wrapper, click } = await openPage()
    await click('Create a new account')
    expect(wrapper.text()).toContain(text)
    expect(wrapper.find('i').exists()).toBe(false)
    expect(wrapper.find('img[src="data:image/svg+xml;base64,AAAA"]').exists()).toBe(false)
    expect(wrapper.get('img[src="https://avatar.example/image.png"]').attributes('referrerpolicy')).toBe('no-referrer')
  })

  it('retries unavailable previews without sending any URL or replacing the draft', async () => {
    const original = resolution()
    vi.spyOn(accountClient, 'get').mockResolvedValue({
      ...original,
      actions: [...original.actions, 'retryAvatar'],
      pendingIdentity: { ...original.pendingIdentity, avatar: 'https://provider.example/avatar' }
    })
    const post = vi.spyOn(accountClient, 'post').mockResolvedValue({ ...original, version: 3 })
    const { wrapper, click } = await openPage()
    await click('Create a new account')
    expect(wrapper.find('img[src^="https://provider.example"]').exists()).toBe(false)
    await wrapper.get('form input').setValue('mine')
    await click('Retry avatar')
    expect(post).toHaveBeenCalledWith(
      '/interactions/test/actions',
      { action: 'retryAvatar', expectedVersion: 2 },
      { signal: expect.any(AbortSignal), timeout: 15000 }
    )
    expect(wrapper.get<HTMLInputElement>('form input').element.value).toBe('mine')
    expect(wrapper.find('input[value="provider"]').exists()).toBe(true)
    await click('Back to account options')
    await click('Link to another account')
    expect(post).toHaveBeenLastCalledWith(
      '/interactions/test/actions',
      { action: 'linkAccount', target: 'existing', expectedVersion: 3 },
      expect.anything()
    )
  })
})

describe('Password authentication', () => {
  it('checks the password byte limit without trimming the submitted password', async () => {
    vi.spyOn(accountClient, 'get').mockResolvedValue({ ...state(), providers: [] })
    const post = vi.spyOn(accountClient, 'post').mockResolvedValue({ ...state(), version: 3 })
    const { wrapper } = await openPage()
    await wrapper.get('input[autocomplete=username]').setValue('alex')
    const input = wrapper.get('input[type=password]')
    await input.setValue('密'.repeat(43))
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(post).not.toHaveBeenCalled()
    await input.setValue(' sample ')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledWith(
      '/interactions/test/actions',
      { action: 'signInWithPassword', username: 'alex', password: ' sample ', expectedVersion: 2 },
      expect.anything()
    )
  })

  it.each([true, false])(
    'submits only the inputs for the selected target and clears the password (fixed: %s)',
    async (fixed) => {
      const proof = {
        ...state(),
        step: 'proveAccountControl',
        providers: [],
        targetAccount: fixed ? account('casey') : undefined,
        actions: ['proveWithPassword', 'cancel']
      }
      vi.spyOn(accountClient, 'get').mockResolvedValue(proof)
      const post = vi
        .spyOn(accountClient, 'post')
        .mockResolvedValue({ ...proof, version: 3, resultCode: 'authenticationFailed' })
      const { wrapper } = await openPage()
      expect(wrapper.find('input[autocomplete=username]').exists()).toBe(!fixed)
      if (!fixed) await wrapper.get('input[autocomplete=username]').setValue('casey')
      else expect(wrapper.text()).toContain('@casey')
      const password = wrapper.get<HTMLInputElement>('input[type=password]')
      await password.setValue('not a real password')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(password.element.value).toBe('')
      expect(post).toHaveBeenCalledWith(
        '/interactions/test/actions',
        {
          action: 'proveWithPassword',
          expectedVersion: 2,
          password: 'not a real password',
          ...(fixed ? {} : { username: 'casey' })
        },
        expect.anything()
      )
      expect(wrapper.text()).toContain('Authentication failed')
    }
  )

  it('enforces Retry-After without retaining the submitted password', async () => {
    vi.useFakeTimers()
    vi.spyOn(accountClient, 'get').mockResolvedValue({ ...state(), providers: [] })
    const post = vi.spyOn(accountClient, 'post').mockRejectedValue(
      new ApiException(42900, 'limited', {
        req: new Request('https://example.test/'),
        meta: { retryAfter: Date.now() + 61_000 }
      })
    )
    const { wrapper } = await openPage()
    await wrapper.get('input[autocomplete=username]').setValue('alex')
    const password = wrapper.get<HTMLInputElement>('input[type=password]')
    await password.setValue('sample')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(password.element.value).toBe('')
    expect(wrapper.text()).toContain('01:01')
    await password.setValue('second try')
    await wrapper.get('form').trigger('submit')
    expect(post).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(61000)
    expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeUndefined()
  })
})

describe('Sign-in method management', () => {
  function binding(displayName: string, enabled = true): BoundIdentity {
    return {
      provider: provider(enabled),
      displayName,
      avatar: null,
      boundAt: '2026-07-08T10:06:00Z'
    }
  }

  function method(displayName: string, enabled = true): SignInMethod {
    return {
      ...binding(displayName, enabled),
      identityRef: 'ref-' + displayName,
      removable: true
    }
  }

  it('returns to the account from an expired management link and keeps controls after a start error', async () => {
    const failure = new ApiException(40400, 'missing', { req: new Request('https://example.test/') })
    vi.spyOn(accountClient, 'get')
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({ user: account() })
      .mockResolvedValueOnce({ total: 1, data: [method('Existing')] })
    const post = vi.spyOn(accountClient, 'post').mockRejectedValueOnce(failure)
    const { wrapper, click, router, button } = await openPage('/#interaction=expired')
    await click('Back to account')
    expect(router.currentRoute.value.fullPath).toBe('/')
    expect(wrapper.text()).toContain('Existing')
    expect(post).not.toHaveBeenCalled()
    await click('Add a sign-in method')
    expect(wrapper.text()).toContain('no longer available')
    expect(button('Add a sign-in method').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('Existing')
    expect(post).toHaveBeenCalledOnce()
  })

  it('loads methods only after local sign-in completes and replaces the handle with the home page', async () => {
    const get = vi
      .spyOn(accountClient, 'get')
      .mockRejectedValueOnce(new ApiException(40100, 'signed out', { req: new Request('https://example.test/') }))
      .mockResolvedValueOnce({ user: account() })
      .mockResolvedValueOnce({ total: 0, data: [] })
    vi.spyOn(accountClient, 'post')
      .mockResolvedValueOnce({ ...localSignIn(), providers: [] })
      .mockResolvedValueOnce(ended('signIn', 'completed', 3))
    const { wrapper, router } = await openPage('/')
    expect(router.currentRoute.value.fullPath).toBe('/sign-in#interaction=test')
    expect(get).toHaveBeenCalledOnce()
    await wrapper.get('input[autocomplete=username]').setValue('alex')
    await wrapper.get('input[type=password]').setValue('sample')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/'))
    expect(get.mock.calls.map(([path]) => path)).toEqual(['/session', '/session', '/user/identities'])
    expect(wrapper.text()).toContain('No third-party sign-in methods linked')
  })

  it('does not automatically restart a completed local sign-in if the new session is unavailable', async () => {
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce(ended('signIn', 'completed', 3))
      .mockRejectedValueOnce(new ApiException(40100, 'signed out', { req: new Request('https://example.test/') }))
    const post = vi.spyOn(accountClient, 'post').mockResolvedValue(localSignIn())
    const { wrapper, router, click } = await openPage()
    expect(router.currentRoute.value.fullPath).toBe('/')
    expect(get).toHaveBeenCalledTimes(2)
    expect(post).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Your sign-in session is unavailable')
    await click('Sign in again')
    expect(post).toHaveBeenCalledOnce()
  })

  it('resumes adding a sign-in method on the home page and reloads the session after linking', async () => {
    const verification = {
      ...progress(),
      type: 'addIdentity',
      status: 'active',
      version: 3,
      currentAccount: account(),
      targetAccount: account(),
      pendingIdentity: { provider: provider(), displayName: 'New identity', avatar: null },
      step: 'proveAccountControl',
      providers: [],
      actions: ['proveWithPassword', 'chooseProvider', 'cancel']
    } satisfies ActiveInteraction
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce(verification)
      .mockResolvedValueOnce({ user: account() })
      .mockResolvedValueOnce({ total: 1, data: [{ ...method('New identity'), removable: false }] })
    const post = vi
      .spyOn(accountClient, 'post')
      .mockResolvedValueOnce({
        ...verification,
        version: 4,
        step: 'confirmLink',
        actions: ['confirmLink', 'verifyAgain', 'chooseProvider', 'cancel']
      })
      .mockResolvedValueOnce(ended('addIdentity', 'completed', 5))

    const { wrapper, click, button, router } = await openPage('/#interaction=test')
    expect(wrapper.text()).toContain('New identity')
    expect(wrapper.find('input[autocomplete=username]').exists()).toBe(false)
    await wrapper.get('input[type=password]').setValue('sample')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledExactlyOnceWith(
      '/interactions/test/actions',
      { action: 'proveWithPassword', password: 'sample', expectedVersion: 3 },
      expect.anything()
    )
    expect(get).toHaveBeenCalledOnce()
    await click('Link sign-in method')
    expect(post).toHaveBeenLastCalledWith(
      '/interactions/test/actions',
      { action: 'confirmLink', expectedVersion: 4 },
      expect.anything()
    )
    expect(router.currentRoute.value.fullPath).toBe('/')
    expect(get.mock.calls.map(([path]) => path)).toEqual(['/interactions/test', '/session', '/user/identities'])
    expect(wrapper.text()).toContain('Sign-in method added')
    expect(button('Remove').attributes('disabled')).toBeDefined()
  })

  it('allows sign-out without waiting for a slow list and ignores the late result', async () => {
    const list = deferred()
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce({ user: account() })
      .mockReturnValueOnce(list.promise)
    const revoke = vi.spyOn(accountClient, 'delete').mockResolvedValue(null)
    const post = vi.spyOn(accountClient, 'post').mockResolvedValueOnce(localSignIn())
    const { wrapper, click, router } = await openPage('/')
    expect(wrapper.text()).toContain('@alex')
    expect(wrapper.text()).not.toContain('No third-party sign-in methods linked')
    await click('Sign out')
    expect(revoke).toHaveBeenCalledWith('/session')
    expect(get.mock.calls[1][2]?.signal?.aborted).toBe(true)
    list.resolve({ total: 1, data: [method('Old')] })
    await flushPromises()
    expect(post).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.fullPath).toBe('/sign-in#interaction=test')
    expect(wrapper.text()).not.toContain('Old')
  })

  it('keeps the account and sign-out available if the list fails and rechecks the session on retry', async () => {
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce({ user: account() })
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValueOnce({ user: account('casey') })
      .mockResolvedValueOnce({ total: 1, data: [method('Latest')] })
    const { click, wrapper, button } = await openPage('/')
    expect(wrapper.text()).toContain('@alex')
    expect(button('Sign out').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).not.toContain('No third-party sign-in methods linked')
    await click('Retry')
    expect(get.mock.calls.map(([path]) => path)).toEqual([
      '/session',
      '/user/identities',
      '/session',
      '/user/identities'
    ])
    expect(wrapper.text()).toContain('@casey')
    expect(wrapper.text()).not.toContain('@alex')
    expect(wrapper.text()).toContain('Latest')
  })

  it('returns to local sign-in if the session expires while loading sign-in methods', async () => {
    vi.spyOn(accountClient, 'get')
      .mockResolvedValueOnce({ user: account() })
      .mockRejectedValueOnce(new ApiException(40100, 'signed out', { req: new Request('https://example.test/') }))
    const post = vi.spyOn(accountClient, 'post').mockResolvedValueOnce(localSignIn())
    const { router, wrapper } = await openPage('/')
    expect(router.currentRoute.value.fullPath).toBe('/sign-in#interaction=test')
    expect(post).toHaveBeenCalledOnce()
    expect(wrapper.text()).not.toContain('@alex')
  })

  it('reloads the first page when the last page disappeared after a removal', async () => {
    const session = { user: account() }
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce(session)
      .mockResolvedValueOnce({ total: 6, data: [method('Old')] })
      .mockResolvedValueOnce(session)
      .mockResolvedValueOnce({ total: 1, data: [] })
      .mockResolvedValueOnce({ total: 1, data: [method('Latest')] })
    const { click, wrapper } = await openPage('/')
    await click('2')
    expect(get).toHaveBeenLastCalledWith('/user/identities', { pageIndex: 1, pageSize: 5 }, expect.anything())
    expect(wrapper.text()).toContain('Latest')
    expect(wrapper.text()).not.toContain('No third-party sign-in methods linked')
  })

  it('uses each session-scoped reference, honors removability and refreshes stale lists', async () => {
    const session = { user: account() }
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce(session)
      .mockResolvedValueOnce({ total: 6, data: [{ ...method('Only'), removable: false }] })
      .mockResolvedValueOnce(session)
      .mockResolvedValueOnce({ total: 6, data: [method('Old', false)] })
      .mockResolvedValueOnce(session)
      .mockResolvedValueOnce({ total: 1, data: [method('Latest')] })
    const post = vi.spyOn(accountClient, 'post').mockRejectedValueOnce(conflict())
    const { click, button, wrapper } = await openPage('/')
    expect(button('Remove').attributes('disabled')).toBeDefined()
    await click('2')
    expect(get).toHaveBeenLastCalledWith('/user/identities', { pageIndex: 2, pageSize: 5 }, expect.anything())
    expect(wrapper.text()).toContain('Disabled')
    await click('Remove')
    expect(post).toHaveBeenCalledWith(
      '/interactions',
      { type: 'removeIdentity', identityRef: 'ref-Old' },
      expect.anything()
    )
    expect(wrapper.text()).toContain('Latest')
    expect(wrapper.text()).toContain('Sign-in methods changed')
    expect(post).toHaveBeenCalledOnce()
  })

  it('shows only the confirmation snapshot, requires another confirmation after changes and reloads on completion', async () => {
    const confirmation = {
      ...progress(),
      type: 'removeIdentity',
      status: 'active',
      step: 'confirmRemoval',
      currentAccount: account(),
      actions: ['confirmRemoval', 'verifyAgain', 'cancel'],
      selectedIdentity: binding('Selected'),
      remainingIdentities: [binding('First')]
    } satisfies ActiveInteraction
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce(confirmation)
      .mockResolvedValueOnce({ user: account() })
      .mockResolvedValueOnce({ total: 1, data: [method('Latest')] })
    const post = vi
      .spyOn(accountClient, 'post')
      .mockResolvedValueOnce({
        ...confirmation,
        version: 3,
        remainingIdentities: [binding('Updated'), binding('Other', false)]
      })
      .mockResolvedValueOnce(ended('removeIdentity', 'completed', 4))
    const { click, wrapper, router } = await openPage('/#interaction=test')
    expect(wrapper.text()).toContain('First')
    await click('Remove sign-in method')
    expect(wrapper.text()).toContain('Updated')
    expect(wrapper.text()).toContain('Disabled')
    expect(wrapper.text()).toContain('Sign-in methods changed')
    expect(post).toHaveBeenCalledOnce()
    expect(get).toHaveBeenCalledOnce()
    await click('Remove sign-in method')
    expect(post).toHaveBeenLastCalledWith(
      '/interactions/test/actions',
      { action: 'confirmRemoval', expectedVersion: 3 },
      expect.anything()
    )
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/'))
    expect(wrapper.text()).toContain('Sign-in method removed')
    expect(wrapper.text()).toContain('Latest')
    expect(get).toHaveBeenCalledTimes(3)
  })
})

describe('Account decisions', () => {
  it('requires a separate confirmation after proving control and keeps the fixed target for reverification', async () => {
    const link = {
      ...authorization(),
      currentAccount: account(),
      step: 'confirmLink',
      actions: ['verifyAgain', 'chooseResolution', 'cancel'],
      pendingIdentity: { provider: provider(), displayName: 'Alex', avatar: null },
      targetAccount: account('casey')
    } satisfies ActiveInteraction
    vi.spyOn(accountClient, 'get').mockResolvedValue(link)
    const post = vi
      .spyOn(accountClient, 'post')
      .mockResolvedValueOnce({
        ...link,
        version: 3,
        step: 'proveAccountControl',
        providers: [],
        actions: ['proveWithPassword', 'cancel']
      })
      .mockResolvedValueOnce({ ...link, version: 4, actions: [...link.actions, 'confirmLink'] })
      .mockResolvedValueOnce({
        ...authorization(),
        version: 5,
        step: 'confirmAccess',
        currentAccount: account('casey'),
        actions: ['continueToApp', 'cancel']
      })
    const navigate = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    const { wrapper, click } = await openPage()
    expect(wrapper.text()).toContain('@alex')
    expect(wrapper.text()).toContain('@casey')
    expect(wrapper.text()).toContain('Account to link')
    expect(wrapper.text()).not.toContain('Link and sign in')
    await click('Verify again')
    expect(wrapper.find('input[autocomplete=username]').exists()).toBe(false)
    await wrapper.get('input[type=password]').setValue('sample')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledTimes(2)
    await click('Link and sign in')
    expect(post).toHaveBeenLastCalledWith(
      '/interactions/test/actions',
      { action: 'confirmLink', expectedVersion: 4 },
      expect.anything()
    )
    expect(navigate).not.toHaveBeenCalled()
    await click('Continue to app')
    expect(navigate).toHaveBeenCalledOnce()
  })
})
