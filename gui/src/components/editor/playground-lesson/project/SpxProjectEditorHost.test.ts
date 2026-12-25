import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, markRaw, shallowRef } from 'vue'

import { useQueryV2 } from '@/utils/query'
import { createReadinessScope, useProvideReadiness } from '@/utils/readiness'
import { createI18n } from '@/utils/i18n'
import { makeChildScopedRouter, type IScopedRouter, type PathSegments } from '@/utils/route'
import type { GameProject } from '@/models/game/project'
import type { Editing } from '@/components/editor/common/editing'
import type { History } from '@/components/editor/common/history'
import { useCreateGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import SpxProjectEditorHost from './SpxProjectEditorHost.vue'

const { FakeEditorState, initializeEditor } = vi.hoisted(() => ({
  initializeEditor: vi.fn(async () => ({})),
  FakeEditorState: class {
    router: IScopedRouter | null = null
    syncWithRouter(router: IScopedRouter) {
      this.router = router
    }
    dispose = vi.fn()
    editing = { startEditing: vi.fn() }
    constructor(
      readonly project: GameProject,
      readonly history: History
    ) {}
  }
}))
vi.mock('@/components/editor/game/GameEditorStateProvider.vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/editor/game/GameEditorStateProvider.vue')>()),
  useCreateGameEditorState: vi.fn(
    () =>
      (project: GameProject, { history }: { history: History }) =>
        new FakeEditorState(project, history)
  )
}))
vi.mock('@/components/editor/game/GameEditorView.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/editor/game/spx-code-editor', () => ({
  CodeEditorProvider: {
    setup: () => ({
      initQuery: useQueryV2({
        queryFn: initializeEditor,
        failureSummaryMessage: { en: 'Failed to initialize code editor', zh: '初始化代码编辑器失败' }
      })
    }),
    render: () => null
  }
}))
enableAutoUnmount(afterEach)

async function mountHost(path: PathSegments) {
  const currentPath = shallowRef(path)
  const push = vi.fn(async (path: PathSegments) => {
    currentPath.value = path
  })
  const router = makeChildScopedRouter({ currentPath, push }, ['project'])
  const history = markRaw({}) as History
  const project = markRaw({}) as GameProject
  const readiness = createReadinessScope()
  const Host = defineComponent(() => {
    useProvideReadiness(readiness)
    const active = computed(() => currentPath.value[0] === 'project')
    return () =>
      h(SpxProjectEditorHost, {
        project,
        router,
        active: active.value,
        editing: markRaw({}) as Editing,
        history
      })
  })
  const wrapper = mount(Host, {
    global: {
      plugins: [createI18n({ lang: 'en' })],
      directives: { radar: {} },
      stubs: {
        GameEditorStateProvider: { template: '<slot />' },
        UIError: { props: ['retry'], template: '<button @click="retry()"><slot /></button>' }
      }
    }
  })
  await flushPromises()
  const { initQuery } = wrapper.getComponent(SpxProjectEditorHost).vm
  const state = computed(() => initQuery.data.value as unknown as InstanceType<typeof FakeEditorState> | null)
  return { wrapper, currentPath, push, state, history, readiness }
}

describe('SpxProjectEditorHost retained navigation', () => {
  it('retains a local path while inactive and restores it on a bare project route', async () => {
    const { currentPath, state } = await mountHost(['project', 'stage'])
    const editor = state.value!
    currentPath.value = ['program']
    await flushPromises()
    expect(editor.router!.currentPath.value).toEqual(['stage'])
    await editor.router!.push(['sprites', 'Bird', 'code'])
    expect(currentPath.value).toEqual(['program'])
    currentPath.value = ['project']
    await flushPromises()
    expect(currentPath.value).toEqual(['project', 'sprites', 'Bird', 'code'])
    expect(state.value).toBe(editor)
  })

  it('prefers an explicit route over the retained selection', async () => {
    const { currentPath, state } = await mountHost(['project', 'stage'])
    currentPath.value = ['program']
    await flushPromises()
    currentPath.value = ['project', 'sprites', 'Lita', 'code']
    await flushPromises()
    expect(state.value!.router!.currentPath.value).toEqual(['sprites', 'Lita', 'code'])
  })

  it('keeps initial project navigation local when opened on another view', async () => {
    const syncWithRouter = vi.spyOn(FakeEditorState.prototype, 'syncWithRouter')
    try {
      const { currentPath, state, history } = await mountHost(['program'])
      const editor = syncWithRouter.mock.contexts[0] as InstanceType<typeof FakeEditorState>
      expect(state.value).toBeNull()
      await editor.router!.push(['sprites', 'Lita', 'code'])
      expect(currentPath.value).toEqual(['program'])
      expect(editor.history).toBe(history)
      currentPath.value = ['project']
      await flushPromises()
      expect(state.value).toBe(editor)
      expect(currentPath.value).toEqual(['project', 'sprites', 'Lita', 'code'])
    } finally {
      syncWithRouter.mockRestore()
    }
  })
})

it('releases readiness when the embedded game editor fails to load', async () => {
  initializeEditor.mockRejectedValueOnce(new Error('Monaco unavailable'))
  const { wrapper, readiness, state } = await mountHost(['project'])
  expect(wrapper.text()).toContain('Failed to initialize code editor')
  expect(state.value).toBeNull()
  expect(readiness.ready.value).toBe(true)
})

it('retries state construction and publishes the recovered state', async () => {
  const create = vi.mocked(useCreateGameEditorState).getMockImplementation()!()
  vi.mocked(useCreateGameEditorState).mockReturnValueOnce(
    vi.fn(create).mockImplementationOnce(() => {
      throw new Error('State creation failed')
    })
  )
  const { wrapper, readiness, state } = await mountHost(['project'])
  expect(state.value).toBeNull()
  expect(readiness.ready.value).toBe(true)
  const retry = wrapper.get('button')
  expect(retry.text()).toContain('Failed to initialize project editor')
  await retry.trigger('click')
  await flushPromises()
  expect(state.value).not.toBeNull()
  expect(wrapper.find('button').exists()).toBe(false)
})
