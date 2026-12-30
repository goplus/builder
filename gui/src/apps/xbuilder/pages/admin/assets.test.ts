import { describe, expect, it, vi } from 'vitest'
import { mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test'

describe('asset review console', () => {
  setupPageTests()

  it('opens asset review for asset-only managers without granting access to audit logs', async () => {
    await signIn({ canManageAssets: true })
    const { wrapper, router } = await mountPages('/admin')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/admin/assets'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Starfish'))
    expect(wrapper.find('a[href="/admin/assets"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/admin/audit-logs"]').exists()).toBe(false)
    await router.push('/admin/audit-logs')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Access denied'))
  })

  it('hides the queue and denies direct access without asset management permission', async () => {
    await signIn({ canManageFeedback: true })
    const { wrapper } = await mountPages('/admin/assets')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Access denied'))
    expect(wrapper.find('a[href="/admin/assets"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Starfish')
  })

  it('allows sharing a flagged sound without automatically listing it', async () => {
    await signIn({ canManageAssets: true })
    const { wrapper } = await mountPages('/admin/assets')
    const button = (label: string) => wrapper.get<HTMLButtonElement>(`button[aria-label="${label}"]`)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Star pickup'))
    await wrapper.get("button[aria-label*='Star pickup']").trigger('click')
    expect(button('Allow sharing').element.disabled).toBe(true)
    await wrapper.get('audio').trigger('ended')
    await button('Allow sharing').trigger('click')
    expect(wrapper.get('article').text()).toContain('Public · Pending')
    expect(button('List in search').element.disabled).toBe(false)
    await button('Listed').trigger('click')
    expect(wrapper.text()).not.toContain('Star pickup')
  })

  it('checks each preview separately and keeps a history of the decision', async () => {
    await signIn({ canManageAssets: true })
    const { wrapper } = await mountPages('/admin/assets')
    const button = (label: string) => wrapper.get<HTMLButtonElement>(`button[aria-label="${label}"]`)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Starfish'))
    expect(button('List in search').element.disabled).toBe(true)
    vi.useFakeTimers()
    try {
      await button('Preview button').trigger('click')
      await vi.advanceTimersByTimeAsync(1500)
      expect(button('List in search').element.disabled).toBe(false)
      await button('List in search').trigger('click')
      expect(wrapper.get('article').text()).toContain('Sunset shore')
      expect(button('List in search').element.disabled).toBe(true)
      await button('Listed').trigger('click')
      expect(wrapper.get('article').text()).toContain('Review history')
      expect(wrapper.get('article').text()).toContain('alice')
    } finally {
      vi.useRealTimers()
    }
  })
})
