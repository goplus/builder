import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { createResolvedQueryRet } from '@/utils/query'
import type { TutorialCourse } from '@/apis/course-series'
import { ProjectType } from '@/apis/project'
import { makeProject as makeProjectData } from '@/apis/project-test'
import { cloudHelpers } from '@/models/common/cloud'
import { fromConfig } from '@/models/common/file'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { provideCopilot } from '@/components/copilot/context'
import { Copilot, RoundState } from '@/components/copilot/copilot'
import DockedCopilotUI from '@/components/copilot/DockedCopilotUI.vue'
import { InMemorySkillRegistry } from '@/components/copilot/skills/registry'
import CoursePlayground from '@/components/tutorials/playground/CoursePlayground.vue'
import CoursePlaygroundCompletionModal from '@/components/tutorials/playground/CoursePlaygroundCompletionModal.vue'
import { UIError } from '@/components/ui'
import UIModalProvider from '@/components/ui/modal/UIModalProvider.vue'
import { createStarterCourseFiles } from './starter'
import PlaygroundCourseEditorPage from './PlaygroundCourseEditorPage.vue'

const { useCreateEditing, useSeries } = vi.hoisted(() => ({
  useCreateEditing: vi.fn(),
  useSeries: vi.fn()
}))
vi.mock('../common/editing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../common/editing')>()),
  useCreateEditing
}))
vi.mock('../common/editor-page-navigation', () => ({ useEditorPageNavigationGuard: vi.fn() }))
vi.mock('../common/course/course-editing', () => ({ useInvalidateSeriesCourses: vi.fn() }))
vi.mock('@/stores/course-series', async (original) => ({
  ...(await original<typeof import('@/stores/course-series')>()),
  useSeries
}))

vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: 'alice' }) }))

vi.mock('./code-editor', () => ({
  useCourseCodeEditor: () => ({ data: ref(null), isLoading: ref(false), error: ref(null) })
}))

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

function makeSeries(): TutorialCourse {
  const courseProjects = ['first', 'second'].map((name) => ({
    ...makeProjectData(name),
    type: ProjectType.PlaygroundCourse
  }))
  return {
    id: 'series',
    owner: 'alice',
    kind: 'playground',
    title: 'Series',
    description: '',
    thumbnail: '',
    order: 1,
    courses: courseProjects.map(({ owner, name }) => owner + '/' + name),
    units: courseProjects.map((item) => ({
      id: 'unit-' + item.id,
      title: item.displayName,
      courses: [item.owner + '/' + item.name]
    })),
    createdAt: '',
    updatedAt: ''
  }
}

/** A promise the test settles when it chooses, to make a request finish late. */
function deferred<T>() {
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((_, rej) => {
    reject = rej
  })
  return { promise, reject }
}

async function mountPreview(
  project: PlaygroundCourseProject,
  series?: TutorialCourse,
  copilot = new Copilot(new InMemorySkillRegistry())
) {
  useCreateEditing.mockReturnValue((workingProject: PlaygroundCourseProject) => ({
    loadProject: (projectData: Awaited<ReturnType<typeof cloudHelpers.load>>) => workingProject.load(projectData),
    startEditing: vi.fn(),
    dispose: vi.fn(),
    disposeOnSignal: vi.fn()
  }))
  useSeries.mockImplementation(() => createResolvedQueryRet(() => series ?? null))
  const { files: _, thumbnail: _thumbnail, ...metadata } = makeProjectData(project.name!)
  const projectData = {
    files: project.exportFiles(),
    metadata: {
      ...metadata,
      ...project.metadata,
      type: project.type,
      thumbnail: null,
      aiDescription: null,
      aiDescriptionHash: null
    }
  }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        name: 'editor',
        path: '/editor/:owner/:name/:inEditorPath*',
        component: PlaygroundCourseEditorPage,
        props: (route) => ({ projectData, inEditorPath: route.params.inEditorPath })
      },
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
          CourseEditorNavbar: true,
          CourseActivityBar: true,
          CourseConfigDoc: true,
          SpxProjectEditorHost: true,
          UIDetailedLoading: true,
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
  await vi.waitFor(() => expect(wrapper.text()).toContain('Back to editor'))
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

describe('PlaygroundCourseEditorPage Copilot restoration', () => {
  it('keeps the learner session when preview is re-entered before the queued author restoration', async () => {
    const copilot = new Copilot(new InMemorySkillRegistry())
    copilot.open()
    const authorTopic = { title: { en: 'Author', zh: '作者' }, description: 'Author session', reactToEvents: false }
    await copilot.startSession(authorTopic)
    const { router, click } = await mountPreview(await makeProject('first'), undefined, copilot)
    const previewRoute = router.currentRoute.value
    expect(document.title).toBe('first - Course preview - XBuilder')
    await click('Back to editor')
    const editingRoute = router.currentRoute.value
    expect(document.title).toBe('first - Course editor - XBuilder')
    await router.push(previewRoute.fullPath)
    await flushPromises()
    await copilot.startSession({ ...authorTopic, description: 'First learner session' })
    copilot.open()

    // Re-enter between the render flush that unmounts the preview and its nextTick restoration.
    router.currentRoute.value = editingRoute
    queueMicrotask(() => {
      router.currentRoute.value = previewRoute
      void copilot.startSession({ ...authorTopic, description: 'Second learner session' })
    })
    await flushPromises()

    expect(copilot.currentSession?.topic.description).toBe('Second learner session')
    expect(copilot.globalUIEnabled).toBe(false)
    expect(copilot.active).toBe(false)
    await click('Back to editor')
    expect(copilot.currentSession?.topic).toEqual(authorTopic)
    expect(copilot.active).toBe(true)
    copilot.close()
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
        await wrapper
          .getComponent(CoursePlaygroundCompletionModal)
          .findAll('button')
          .find((button) => button.text() === 'Back to editor')!
          .trigger('click')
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
})

describe('PlaygroundCourseEditorPage preview', () => {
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
    expect(load).toHaveBeenCalledWith('alice', 'second', expect.any(Function), expect.any(AbortSignal))
    const preferPublished = load.mock.calls[0][2]
    expect(typeof preferPublished === 'function' && preferPublished(makeProjectData('second'))).toBe(false)
    expect(preview.data.value!.courseCode).toBe(second.courseCode)
    expect(router.currentRoute.value.path).toBe(previewPath + '/stage')
    expect(initial.isDisposed).toBe(true)
    await click('Previous course')
    expect(preview.data.value!.courseCode).toBe(author.courseCode)
    expect(preview.data.value!.project.stage.code).toBe(author.project.stage.code)
    expect(router.currentRoute.value.path).toBe(previewPath)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('disposes a snapshot once the playground running it is gone', async () => {
    const author = await makeProject('first')
    const second = await makeProject('second')
    const load = vi
      .spyOn(cloudHelpers, 'load')
      .mockResolvedValue((await second.export()) as Awaited<ReturnType<typeof cloudHelpers.load>>)
    onTestFinished(() => load.mockRestore())
    const { playground, router, previewPath, click } = await mountPreview(author, makeSeries())
    /** For each snapshot disposed, whether a playground was still running it at that moment. */
    const stillRunning: boolean[] = []
    function watchDisposal() {
      const running = playground()
      const snapshot = running.props('projectQueryRet').data.value!
      const dispose = snapshot.dispose.bind(snapshot)
      vi.spyOn(snapshot, 'dispose').mockImplementation(() => {
        stillRunning.push(!running.vm.$.isUnmounted)
        dispose()
      })
    }

    // The walk moves on to the next course...
    watchDisposal()
    await click('Next course')
    expect(stillRunning).toEqual([false])
    // ...the author goes back to the editor...
    watchDisposal()
    await click('Back to editor')
    expect(stillRunning).toEqual([false, false])
    // ...and the editor closes while previewing.
    await router.push(previewPath)
    await flushPromises()
    watchDisposal()
    await router.push('/tutorials')
    await flushPromises()
    expect(stillRunning).toEqual([false, false, false])
  })
})

describe('PlaygroundCourseEditorPage preview, entered again', () => {
  it('keeps the running preview when a course it walked away from fails to load later', async () => {
    const first = await makeProject('first')
    const abandoned = deferred<Awaited<ReturnType<typeof cloudHelpers.load>>>()
    const load = vi.spyOn(cloudHelpers, 'load').mockReturnValueOnce(abandoned.promise)
    onTestFinished(() => load.mockRestore())
    const { wrapper, playground, router, previewPath, click } = await mountPreview(first, makeSeries())

    // Walking on to the next course starts loading it; the author goes back to the editor meanwhile, and in again.
    await click('Next course')
    await click('Back to editor')
    await router.push(previewPath)
    await flushPromises()
    const running = playground().props('projectQueryRet').data.value
    abandoned.reject(new Error('Network error'))
    await flushPromises()

    expect(wrapper.findComponent(UIError).exists()).toBe(false)
    expect(playground().props('projectQueryRet').data.value).toBe(running)
  })

  it('keeps the running preview when a snapshot it walked away from fails later', async () => {
    const first = await makeProject('first')
    const abandoned = deferred<Awaited<ReturnType<PlaygroundCourseProject['export']>>>()
    // The first preview's snapshot hangs; the one after it is taken as usual.
    const exportProject = vi.spyOn(PlaygroundCourseProject.prototype, 'export').mockReturnValueOnce(abandoned.promise)
    onTestFinished(() => exportProject.mockRestore())
    const { wrapper, playground, router, previewPath, click } = await mountPreview(first)
    await click('Back to editor')
    await router.push(previewPath)
    await flushPromises()
    const running = playground().props('projectQueryRet').data.value
    abandoned.reject(new Error('Export failed'))
    await flushPromises()

    expect(wrapper.findComponent(UIError).exists()).toBe(false)
    expect(playground().props('projectQueryRet').data.value).toBe(running)
  })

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
