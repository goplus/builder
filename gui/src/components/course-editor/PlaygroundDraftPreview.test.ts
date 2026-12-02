import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { CourseSeriesDetail } from '@/apis/course-series'
import { ProjectType } from '@/apis/project'
import { createI18n } from '@/utils/i18n'
import { makeChildScopedRouter, useScopedRouterWithPathParam } from '@/utils/route'
import { cloudHelpers } from '@/models/common/cloud'
import { fromConfig } from '@/models/common/file'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { provideCopilot } from '@/components/copilot/context'
import { Copilot, RoundState } from '@/components/copilot/copilot'
import DockedCopilotUI from '@/components/copilot/DockedCopilotUI.vue'
import { InMemorySkillRegistry } from '@/components/copilot/skills/registry'
import CoursePlayground from '@/components/tutorials/playground/CoursePlayground.vue'
import CoursePlaygroundCompletionModal from '@/components/tutorials/playground/CoursePlaygroundCompletionModal.vue'
import UIModalProvider from '@/components/ui/modal/UIModalProvider.vue'
import { createStarterCourseFiles } from './starter'
import PlaygroundDraftPreview from './PlaygroundDraftPreview.vue'

vi.mock('@/components/ui', async (original) => ({
  ...(await original<typeof import('@/components/ui')>()),
  useMessage: () => ({ error: vi.fn() })
}))

async function makeProject(id: string) {
  const project = new PlaygroundCourseProject()
  project.setMetadata({ id, name: id, displayName: id, owner: 'alice' })
  await project.loadFiles(createStarterCourseFiles({ 'assets/index.json': fromConfig('index.json', {}) }))
  onTestFinished(() => project.dispose())
  return project
}

function makeSeries(): CourseSeriesDetail {
  const courses = ['first', 'second'].map((id) => ({
    id,
    owner: 'alice',
    name: id,
    displayName: id,
    thumbnail: '',
    type: ProjectType.PlaygroundCourse as const,
    createdAt: '',
    updatedAt: ''
  }))
  return {
    id: 'series',
    owner: 'alice',
    kind: 'playground',
    title: 'Series',
    description: '',
    thumbnail: '',
    order: 1,
    courseIDs: courses.map((item) => item.id),
    courses,
    units: courses.map((item) => ({ id: 'unit-' + item.id, title: item.displayName, courseIDs: [item.id] })),
    createdAt: '',
    updatedAt: ''
  }
}

async function mountPreview(
  project: PlaygroundCourseProject,
  series?: CourseSeriesDetail,
  copilot = new Copilot(new InMemorySkillRegistry())
) {
  const Editor = defineComponent(() => {
    const editor = useScopedRouterWithPathParam('inEditorPath')
    const preview = makeChildScopedRouter(editor, ['preview'])
    return () =>
      editor.currentPath.value[0] === 'preview'
        ? h(PlaygroundDraftPreview, { project, router: preview, series, onExit: () => editor.push([]) })
        : null
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { name: 'editor', path: '/editor/:owner/:name/:inEditorPath*', component: Editor },
      { path: '/tutorials', component: { render: () => null } }
    ]
  })
  const previewPath = `/editor/alice/${project.metadata.name}/preview`
  await router.push(previewPath)
  const wrapper = mount(
    defineComponent(() => {
      provideCopilot(copilot)
      return () => h(UIModalProvider, null, { default: () => h(RouterView) })
    }),
    {
      global: {
        plugins: [router, createI18n({ lang: 'en' })],
        directives: { radar: {} },
        stubs: {
          CoursePlayground: {
            props: ['projectQueryRet', 'router'],
            emits: ['courseCompleted', 'courseRestart'],
            render: () => h(DockedCopilotUI)
          },
          CopilotChat: true,
          CopilotTrigger: { template: '<button />' },
          UIModal: { template: '<div><slot /></div>' },
          UIButton: { template: '<button><slot /></button>' }
        }
      }
    }
  )
  onTestFinished(() => {
    wrapper.unmount()
    copilot.dispose()
  })
  await flushPromises()
  const playground = () => wrapper.getComponent(CoursePlayground)
  async function click(label: string) {
    await wrapper
      .findAll('button')
      .find((button) => button.text() === label)!
      .trigger('click')
    await flushPromises()
  }
  return { wrapper, router, previewPath, playground, click, copilot }
}

describe('Playground draft preview', () => {
  it('runs an isolated copy of the current program and embedded game and discards practice edits on retry', async () => {
    const author = await makeProject('lesson')
    author.setConfig({ inEditorPath: 'stage' })
    author.setCourseCode('showMessage "Unsaved instructions"')
    author.project.stage.setCode('println "Draft"')
    const { playground, router, previewPath } = await mountPreview(author)
    const preview = playground().props('projectQueryRet')
    const snapshot = preview.data.value!
    expect(router.currentRoute.value.path).toBe(previewPath + '/stage')
    expect(snapshot).toBeInstanceOf(PlaygroundCourseProject)
    expect(snapshot.courseCode).toBe(author.courseCode)
    expect(snapshot.project.stage.code).toBe('println "Draft"')
    snapshot.project.stage.setCode('println "Practice"')
    expect(author.project.stage.code).toBe('println "Draft"')
    playground().vm.$emit('courseRestart')
    await flushPromises()
    expect(snapshot.isDisposed).toBe(true)
    expect(preview.data.value!.project.stage.code).toBe('println "Draft"')
  })

  it('previews the neighboring unit from its working project and returns to the original draft', async () => {
    const author = await makeProject('first')
    const second = await makeProject('second')
    author.setCourseCode('showMessage "In-memory draft"')
    second.setCourseCode('showMessage "Saved working project"')
    second.setConfig({ inEditorPath: 'stage' })
    const load = vi
      .spyOn(cloudHelpers, 'load')
      .mockResolvedValue((await second.export()) as Awaited<ReturnType<typeof cloudHelpers.load>>)
    onTestFinished(() => load.mockRestore())
    const { router, previewPath, playground, click } = await mountPreview(author, makeSeries())
    const preview = playground().props('projectQueryRet')
    expect(load).not.toHaveBeenCalled()
    const initial = preview.data.value!
    initial.project.stage.setCode('println "Practice"')
    await click('Next course')
    expect(load).toHaveBeenCalledWith('alice', 'second', false, expect.any(AbortSignal))
    expect(preview.data.value!.courseCode).toBe(second.courseCode)
    expect(router.currentRoute.value.path).toBe(previewPath + '/stage')
    expect(initial.isDisposed).toBe(true)
    await click('Previous course')
    expect(preview.data.value!.courseCode).toBe(author.courseCode)
    expect(preview.data.value!.project.stage.code).toBe(author.project.stage.code)
    expect(router.currentRoute.value.path).toBe(previewPath)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it.each([
    { initiallyOpen: false, exit: 'back' },
    { initiallyOpen: true, exit: 'back' },
    { initiallyOpen: false, exit: 'completion' },
    { initiallyOpen: true, exit: 'completion' },
    { initiallyOpen: false, exit: 'leave editor' },
    { initiallyOpen: true, exit: 'leave editor' }
  ])(
    'restores the author’s Copilot conversation and panel (initially open=$initiallyOpen) on $exit',
    async ({ initiallyOpen, exit }) => {
      const copilot = new Copilot(new InMemorySkillRegistry())
      if (initiallyOpen) copilot.open()
      else copilot.close()
      const topic = { title: { en: 'Author', zh: '作者' }, description: 'Author conversation', reactToEvents: false }
      copilot.restoreSession({
        topic,
        rounds: [
          {
            userMessage: { type: 'text', role: 'user', content: 'How do I show the intro video?' },
            resultMessages: [{ role: 'copilot', content: 'Use showVideo "intro".' }],
            inProgressCopilotMessageContent: null,
            error: null,
            state: RoundState.Completed
          }
        ]
      })
      const authorSession = copilot.exportCurrentSession()
      const { wrapper, click, playground, router, previewPath } = await mountPreview(
        await makeProject('first'),
        undefined,
        copilot
      )
      expect(copilot.globalUIEnabled).toBe(false)
      expect(copilot.active).toBe(false)
      await copilot.startSession({ ...topic, description: 'Practice conversation' })
      await wrapper.getComponent(DockedCopilotUI).get('button').trigger('click')
      expect(copilot.active).toBe(true)

      if (exit === 'back') {
        await click('Back to editor')
      } else if (exit === 'completion') {
        playground().vm.$emit('courseCompleted', { feedback: null })
        await flushPromises()
        wrapper.getComponent(CoursePlaygroundCompletionModal).vm.$emit('resolved', 'exit')
        await flushPromises()
      } else {
        await router.push('/tutorials')
      }

      expect(router.currentRoute.value.path).toBe(exit === 'leave editor' ? '/tutorials' : '/editor/alice/first')
      expect(copilot.globalUIEnabled).toBe(true)
      expect(copilot.active).toBe(initiallyOpen)
      expect(copilot.exportCurrentSession()).toEqual(authorSession)
      await router.push(previewPath)
      await flushPromises()
      expect(copilot.active).toBe(false)
    }
  )

  it.each(['exit', 'next', 'retry'] as const)(
    'ignores a late completion action (%s) after leaving and reopening the preview',
    async (action) => {
      const author = await makeProject('first')
      const load = vi.spyOn(cloudHelpers, 'load')
      onTestFinished(() => load.mockRestore())
      const { wrapper, playground, router, previewPath, copilot } = await mountPreview(author, makeSeries())
      playground().vm.$emit('courseCompleted', { feedback: null })
      await flushPromises()
      const modal = wrapper.getComponent(CoursePlaygroundCompletionModal)
      expect(modal.props('visible')).toBe(true)

      await router.push('/editor/alice/first')
      await router.push(previewPath)
      await flushPromises()
      const running = playground().props('projectQueryRet').data.value!
      expect(running.metadata.id).toBe('first')
      const topic = { title: { en: 'Practice', zh: '练习' }, description: 'New practice session', reactToEvents: false }
      await copilot.startSession(topic)
      expect(modal.props('visible')).toBe(false)
      // The provider keeps a closed modal mounted during its leave transition.
      modal.vm.$emit('resolved', action)
      await flushPromises()

      expect(router.currentRoute.value.path).toBe(previewPath)
      expect(playground().props('projectQueryRet').data.value).toBe(running)
      expect(copilot.currentSession?.topic).toEqual(topic)
      expect(load).not.toHaveBeenCalled()
    }
  )
})
