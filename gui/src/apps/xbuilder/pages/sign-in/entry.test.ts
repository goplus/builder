import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPendingOAuthAuthorizationStorage } from '@/utils/oauth'
import { accountOAuthApisForXBuilder as oauth } from '@/apis/account/oauth'
import { mountPages, setupPageTests } from '../test'

vi.mock('../editor/index.vue', () => ({ default: { template: '<main />' } }))

const pending = createPendingOAuthAuthorizationStorage('builder-pending-oauth-authorization')
const managementPaths = ['/admin/users?role=admin', '/course-management/space#courses']
const paths = [...managementPaths, '/editor/First%20flight?publish']

describe('XBuilder sign-in entry', () => {
  setupPageTests()

  beforeEach(() => {
    vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    vi.spyOn(oauth, 'buildAuthorizeUrl').mockReturnValue('https://account.example/authorize')
  })

  afterEach(() => {
    window.history.replaceState(null, '', '/')
    pending.clear()
  })

  it('abandons a pending sign-in when navigating within the community layout', async () => {
    let finish!: () => void
    const par = vi.spyOn(oauth, 'createPAR').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ request_uri: 'urn:late' })
        })
    )
    const { wrapper, router } = await mountPages('/explore')
    const button = wrapper.findAll('button').find((button) => button.text() === 'Sign in')!
    await button.trigger('click')
    await vi.waitFor(() => expect(par).toHaveBeenCalledOnce())
    await button.trigger('click')
    await flushPromises()
    expect(par).toHaveBeenCalledOnce()
    await router.push('/search?q=child')
    expect(par.mock.calls[0][1]?.aborted).toBe(true)
    finish()
    await flushPromises()
    expect(pending.read()).toBeNull()
    expect(window.location.assign).not.toHaveBeenCalled()
  })

  it('allows retry from the same sign-in button after PAR fails', async () => {
    const par = vi.spyOn(oauth, 'createPAR').mockRejectedValueOnce(new TypeError('offline'))
    par.mockResolvedValueOnce({ request_uri: 'urn:retry' })
    const { wrapper } = await mountPages('/explore')
    const button = wrapper.findAll('button').find((button) => button.text() === 'Sign in')!
    await button.trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Failed to start sign-in'))
    expect(pending.read()).toBeNull()
    expect(window.location.assign).not.toHaveBeenCalled()
    await button.trigger('click')
    await vi.waitFor(() => expect(window.location.assign).toHaveBeenCalledOnce())
    expect(par).toHaveBeenCalledTimes(2)
  })

  it.each(paths)('retries automatic sign-in at %s without losing the destination', async (path) => {
    window.history.replaceState(null, '', path)
    let fail!: () => void
    const par = vi.spyOn(oauth, 'createPAR').mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(new TypeError('offline'))
        })
    )
    par.mockResolvedValue({ request_uri: 'urn:retry' })
    const { wrapper } = await mountPages(path)
    await vi.waitFor(() => expect(par).toHaveBeenCalledOnce())
    if (managementPaths.includes(path)) {
      await wrapper
        .findAll('button')
        .find((button) => button.text() === 'Sign in')!
        .trigger('click')
      await flushPromises()
      expect(par).toHaveBeenCalledOnce()
    }
    fail()
    const retry = () => wrapper.findAll('button').find((button) => button.text() === 'Retry')
    await vi.waitFor(() => expect(retry()).toBeDefined())
    expect(pending.read()).toBeNull()
    expect(window.location.assign).not.toHaveBeenCalled()
    await retry()!.trigger('click')
    await vi.waitFor(() => expect(window.location.assign).toHaveBeenCalledOnce())
    expect(pending.read()?.data).toMatchObject({ returnTo: path, fallbackTo: '/' })
  })

  it('closes the sign-in prompt when leaving the following feed', async () => {
    const par = vi.spyOn(oauth, 'createPAR')
    const { router, wrapper } = await mountPages('/explore?o=following')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Please sign in'))
    await router.replace('/explore')
    await vi.waitFor(() => expect(wrapper.text()).not.toContain('Please sign in'))
    expect(par).not.toHaveBeenCalled()
  })

  it('keeps the sign-in prompt open for retry when PAR fails', async () => {
    const path = '/explore?o=following'
    window.history.replaceState(null, '', path)
    const par = vi.spyOn(oauth, 'createPAR').mockRejectedValueOnce(new TypeError('offline'))
    par.mockResolvedValueOnce({ request_uri: 'urn:retry' })
    const { wrapper } = await mountPages(path)
    const confirm = () =>
      wrapper
        .findAll('[role="dialog"]')
        .find((dialog) => dialog.text().includes('Please sign in'))!
        .findAll('button')
        .find((button) => button.text() === 'Sign in')!
    await vi.waitFor(() => expect(confirm()).toBeDefined())
    await confirm().trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Failed to start sign-in'))
    expect(pending.read()).toBeNull()
    expect(window.location.assign).not.toHaveBeenCalled()

    await confirm().trigger('click')
    await vi.waitFor(() => expect(window.location.assign).toHaveBeenCalledOnce())
    expect(par).toHaveBeenCalledTimes(2)
    expect(pending.read()?.data).toMatchObject({ returnTo: path })
  })

  it('restarts sign-in for the new destination when the admin layout is reused', async () => {
    let finish!: () => void
    const par = vi.spyOn(oauth, 'createPAR').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ request_uri: 'urn:late' })
        })
    )
    par.mockResolvedValueOnce({ request_uri: 'urn:current' })
    const { router } = await mountPages('/admin/users')
    await vi.waitFor(() => expect(par).toHaveBeenCalledOnce())
    await router.push('/admin/apps')
    await vi.waitFor(() => expect(window.location.assign).toHaveBeenCalledOnce())
    expect(par.mock.calls[0][1]?.aborted).toBe(true)
    finish()
    await flushPromises()
    expect(window.location.assign).toHaveBeenCalledOnce()
    expect(pending.read()?.data).toMatchObject({ returnTo: '/admin/apps' })
  })

  it.each(paths)('ignores a PAR response after leaving %s', async (path) => {
    let finish!: () => void
    const par = vi.spyOn(oauth, 'createPAR').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ request_uri: 'urn:late' })
        })
    )
    const { router } = await mountPages(path)
    await vi.waitFor(() => expect(par).toHaveBeenCalledOnce())
    const signal = par.mock.calls[0][1]!
    expect(signal.aborted).toBe(false)
    await router.push('/elsewhere')
    expect(signal.aborted).toBe(true)
    finish()
    await flushPromises()
    expect(pending.read()).toBeNull()
    expect(window.location.assign).not.toHaveBeenCalled()
  })
})
