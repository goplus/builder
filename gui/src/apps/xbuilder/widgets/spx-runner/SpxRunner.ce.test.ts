import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { fromConfig } from '@/models/common/file'
import { projectConfigFilePath } from '@/models/game/project'
import type { ProjectSerialized } from '@/models/project'
import { projectTemplates } from '@/components/project/game/templates'
import SpxRunner from './SpxRunner.ce.vue'

const load = vi.hoisted(() => vi.fn<() => Promise<ProjectSerialized>>())
vi.mock('@/models/common/cloud', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/models/common/cloud')>()),
  cloudHelpers: { load }
}))

enableAutoUnmount(afterEach)

describe('SpxRunner', () => {
  it.each(projectTemplates)('uses the default ratio until the $id viewport loads', async ({ viewportSize }) => {
    const config = { run: viewportSize, mapWidth: 960, mapHeight: 720 }
    load.mockResolvedValueOnce({
      metadata: {},
      files: { [projectConfigFilePath]: fromConfig(projectConfigFilePath, config) }
    })
    const wrapper = mount(SpxRunner, {
      props: { owner: 'alice', name: 'game' },
      global: { plugins: [createI18n({ lang: 'en' })], stubs: { ProjectRunner: true, 'transition-group': false } }
    })

    const frame = wrapper.get<HTMLDivElement>('[style*="aspect-ratio"]').element
    expect(frame.style.aspectRatio).toBe('480 / 360')
    await flushPromises()
    expect(wrapper.get('button').element.disabled).toBe(false)
    expect(frame.style.aspectRatio).toBe(`${viewportSize.width} / ${viewportSize.height}`)
  })
})
