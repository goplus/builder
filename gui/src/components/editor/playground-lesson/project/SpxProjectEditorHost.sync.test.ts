import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, shallowRef } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { createResolvedQueryRet } from '@/utils/query'
import { createI18n } from '@/utils/i18n'
import { makeChildScopedRouter, useScopedRouterWithPathParam } from '@/utils/route'
import { FS } from '@/models/common/fs'
import { mockFile } from '@/models/common/test'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { Sprite } from '@/models/game/sprite'
import { UIModalProvider } from '@/components/ui'
import { EditMode, GameEditorState } from '@/components/editor/game/editor-state'
import { useCreateEditing } from '@/components/editor/common/editing'
import { getProjectEditorRoute } from '@/apps/xbuilder/router'

import SpxProjectEditorHost from './SpxProjectEditorHost.vue'

// These use a real editor state: shown a route, it selects what the route names and then navigates to wherever its
// selection says, so a route the host lets through can overtake a navigation of the host's own. Only the editor's UI
// and Monaco are stood in for. Tests only move the route, as the activity bar does.
vi.mock('@/components/editor/game/GameEditor.vue', () => ({
  default: {
    setup: () => ({ initQuery: createResolvedQueryRet(shallowRef({})) }),
    render: () => null
  }
}))
vi.mock('@/utils/network', async () => {
  const { ref } = await import('vue')
  return { useNetwork: () => ({ isOnline: ref(true) }) }
})
vi.mock('@/stores/user', async (importOriginal) => {
  const { makeSignedInMock, makeSignedInUser, makeSignedInUserQuery } = await import('@/stores/user/test')
  return {
    ...(await importOriginal<typeof import('@/stores/user')>()),
    useSignedIn: () => makeSignedInMock(makeSignedInUserQuery(makeSignedInUser('user')))
  }
})

/** A Lesson Editor path, e.g. `('project', 'stage')`. */
function lessonPath(...segments: string[]) {
  return [getProjectEditorRoute('curator', 'first-lesson'), ...segments.map(encodeURIComponent)].join('/')
}

/** A learner project with no owner, as a lesson embeds it: two sprites and a stage. */
function makeLesson() {
  const lesson = new PlaygroundLessonProject(new FS())
  const project = lesson.project
  for (const name of ['Lita', 'Bird']) {
    const sprite = new Sprite(new FS(), name)
    sprite.addCostume(new Costume(new FS(), 'default', mockFile()))
    project.addSprite(sprite)
  }
  project.stage.addBackdrop(new Backdrop(new FS(), 'grass', mockFile()))
  return lesson
}

async function mountInLessonEditor(at: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/editor/:owner/:name/:inEditorPath*', component: { render: () => null } }]
  })
  await router.push(at)
  await router.isReady()
  const lesson = makeLesson()
  const project = lesson.project
  // The Playground Lesson Editor opens the project while the route's path is inside its root.
  const LessonProjectEditorStandIn = defineComponent({
    setup() {
      const editing = useCreateEditing()(lesson)
      editing.disposeOnSignal(lesson.getSignal())
      const inEditorRouter = useScopedRouterWithPathParam('inEditorPath')
      const projectRouter = makeChildScopedRouter(inEditorRouter, ['project'])
      const active = computed(() => inEditorRouter.currentPath.value[0] === 'project')
      return () =>
        h(SpxProjectEditorHost, {
          project,
          router: projectRouter,
          editing,
          active: active.value
        })
    }
  })
  const wrapper = mount(UIModalProvider, {
    slots: { default: () => h(LessonProjectEditorStandIn) },
    global: {
      plugins: [createI18n({ lang: 'en' }), router],
      directives: { radar: {} },
      stubs: { UIDetailedLoading: true, UIError: true }
    }
  })
  await flushPromises()
  const { initQuery } = wrapper.getComponent(SpxProjectEditorHost).vm
  return { wrapper, router, lesson, state: initQuery.data }
}

/** Where the activity bar takes the author: `router.push`, then whatever the host and the state do about it. */
async function go(router: Awaited<ReturnType<typeof mountInLessonEditor>>['router'], path: string) {
  await router.push(path)
  await flushPromises()
}

describe('SpxProjectEditorHost with a real editor state', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('opens a new author editor at its default selection', async () => {
    const syncWithRouter = vi.spyOn(GameEditorState.prototype, 'syncWithRouter')
    const { wrapper, router, state, lesson } = await mountInLessonEditor(lessonPath('program'))
    const editor = syncWithRouter.mock.contexts[0] as GameEditorState
    expect(state.value).toBeNull()
    expect(router.currentRoute.value.path).toBe(lessonPath('program'))
    await go(router, lessonPath('project'))
    expect(router.currentRoute.value.path).toBe(lessonPath('project', 'sprites', 'Lita', 'code'))
    expect(state.value).toBe(editor)
    expect(editor.project).toBe(lesson.project)
    expect(editor.cloudRecord).toBeNull()
    expect(editor.history).toBe(editor.editing.history)
    expect(state.value?.selectedEditMode).toBe(EditMode.Default)
    const signal = editor.getSignal()
    const disposeEditing = vi.spyOn(editor.editing, 'dispose')
    expect(signal.aborted).toBe(false)
    wrapper.unmount()
    expect(signal.aborted).toBe(true)
    expect(disposeEditing).not.toHaveBeenCalled()
    lesson.dispose()
    expect(disposeEditing).toHaveBeenCalled()
  })

  it('uses explicit history paths after another view is opened', async () => {
    const { wrapper, router, state } = await mountInLessonEditor(lessonPath('project', 'sprites', 'Lita', 'code'))
    await go(router, lessonPath('project', 'stage', 'code'))
    await go(router, lessonPath('program'))
    router.back()
    await flushPromises()
    expect(state.value?.selected.type).toBe('stage')
    router.back()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe(lessonPath('project', 'sprites', 'Lita', 'code'))
    expect(state.value?.selected.type).toBe('sprite')
    wrapper.unmount()
  })

  it('keeps project selection while a learner preview navigates', async () => {
    const { wrapper, router, state } = await mountInLessonEditor(lessonPath('project', 'stage', 'code'))
    const editor = state.value
    await go(router, '/editor/curator/first-lesson/preview/sprites/Bird/code')
    expect(state.value).toBeNull()
    expect(editor?.selected.type).toBe('stage')
    await go(router, '/editor/curator/first-lesson/preview/map/sprites/Lita/code')
    await go(router, lessonPath('project'))
    expect(router.currentRoute.value.path).toBe(lessonPath('project', 'stage', 'code'))
    expect(state.value).toBe(editor)
    wrapper.unmount()
  })

  it('comes back to the stage it was left on, not to the first sprite', async () => {
    const { wrapper, router, state } = await mountInLessonEditor(lessonPath('project', 'sprites', 'Lita', 'code'))
    await go(router, lessonPath('project', 'stage'))
    const left = router.currentRoute.value.fullPath
    expect(state.value?.selected.type).toBe('stage')

    await go(router, lessonPath('program'))
    // The activity bar's project button addresses the project itself, with no path of its own.
    await go(router, lessonPath('project'))

    expect(router.currentRoute.value.fullPath).toBe(left)
    expect(state.value?.selected.type).toBe('stage')
    wrapper.unmount()
  })

  it('comes back to the map it was left on', async () => {
    const { wrapper, router, state } = await mountInLessonEditor(lessonPath('project', 'sprites', 'Lita', 'code'))
    await go(router, lessonPath('project', 'map', 'sprites', 'Bird'))
    const left = router.currentRoute.value.fullPath
    expect(state.value?.selectedEditMode).toBe('map')

    await go(router, lessonPath('program'))
    await go(router, lessonPath('project'))

    expect(router.currentRoute.value.fullPath).toBe(left)
    expect(state.value?.selectedEditMode).toBe('map')
    wrapper.unmount()
  })

  it('stays where it is when the project button is clicked while the project is already open', async () => {
    const { wrapper, router, state } = await mountInLessonEditor(lessonPath('project', 'sprites', 'Lita', 'code'))
    await go(router, lessonPath('project', 'stage'))
    const at = router.currentRoute.value.fullPath

    await go(router, lessonPath('project'))

    expect(router.currentRoute.value.fullPath).toBe(at)
    expect(state.value?.selected.type).toBe('stage')
    wrapper.unmount()
  })
})
