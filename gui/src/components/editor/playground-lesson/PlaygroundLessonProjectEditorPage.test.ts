import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import * as video from '@/utils/video'
import { makeSignedInMock } from '@/stores/user/test'
import { promiseForSignal } from '@/utils/disposable'
import { createI18n } from '@/utils/i18n'
import { createResolvedQueryRet } from '@/utils/query'
import type { Course } from '@/apis/course'
import { ProjectType } from '@/apis/project'
import { makeProject as makeProjectRecordData } from '@/apis/project-test'
import type { CloudRecordWithLocalBackup } from '@/models/common/cloud/storage'
import { mockCloudRecord } from '@/models/common/cloud/test'
import { initCloudStorage, CloudStorage } from '@/stores/cloud'
import { Video } from '@/models/playground-lesson/video'
import { fromConfig, fromText } from '@/models/common/file'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { provideCopilot } from '@/components/copilot/context'
import { Copilot, RoundState } from '@/components/copilot/copilot'
import DockedCopilotUI from '@/components/copilot/DockedCopilotUI.vue'
import { InMemorySkillRegistry } from '@/components/copilot/skills/registry'
import LessonPlayground from '@/components/tutorials/playground/LessonPlayground.vue'
import LessonPlaygroundCompletionModal from '@/components/tutorials/playground/LessonPlaygroundCompletionModal.vue'
import { UIError } from '@/components/ui'
import UIModalProvider from '@/components/ui/modal/UIModalProvider.vue'
import { CloudEditing } from '../common/editing'
import { makeUIHelpers } from '../common/test'
import { createStarterLessonFiles } from './starter'
import PlaygroundLessonProjectEditorPage from './PlaygroundLessonProjectEditorPage.vue'

const { useCreateEditing, useCourse } = vi.hoisted(() => ({
  useCreateEditing: vi.fn(),
  useCourse: vi.fn()
}))
vi.mock('../common/editing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../common/editing')>()),
  useCreateEditing
}))
vi.mock('../common/editor-page-navigation', () => ({ useEditorPageNavigationGuard: vi.fn() }))
vi.mock('../common/lesson/lesson-editing', () => ({ useInvalidateCourseLessons: vi.fn() }))
vi.mock('@/stores/course', async (original) => ({
  ...(await original<typeof import('@/stores/course')>()),
  useCourse
}))

vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: 'alice' }) }))

vi.mock('./code-editor', () => ({
  useLessonCodeEditor: () => ({ data: ref(null), isLoading: ref(false), error: ref(null) })
}))

vi.mock('@/components/ui', async (original) => ({
  ...(await original<typeof import('@/components/ui')>()),
  useMessage: () => ({ error: vi.fn() })
}))

async function makeProject(id: string) {
  const project = new PlaygroundLessonProject()
  project.setDisplayName(id)
  await project.load({
    metadata: project.export().metadata,
    files: createStarterLessonFiles({ 'assets/index.json': fromConfig('index.json', {}) })
  })
  onTestFinished(() => project.dispose())
  return project
}

function makeCourse(): Course {
  const lessonProjects = ['first', 'second'].map((name) => ({
    ...makeProjectRecordData(name),
    type: ProjectType.PlaygroundLesson
  }))
  return {
    id: 'course',
    owner: 'alice',
    kind: 'playground',
    title: 'Course',
    description: '',
    thumbnail: '',
    order: 1,
    lessons: lessonProjects.map(({ owner, name }) => owner + '/' + name),
    units: lessonProjects.map((item) => ({
      id: 'unit-' + item.id,
      title: item.displayName,
      lessons: [item.owner + '/' + item.name]
    })),
    createdAt: '',
    updatedAt: ''
  }
}

/** A promise the test settles when it chooses, to make a request finish late. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function mountPreview(
  project: PlaygroundLessonProject,
  course?: Course,
  copilot = new Copilot(new InMemorySkillRegistry())
) {
  useCreateEditing.mockReturnValue(
    (project: PlaygroundLessonProject, cloudRecord: CloudRecordWithLocalBackup) =>
      new CloudEditing(project, () => true, makeUIHelpers(), cloudRecord)
  )
  useCourse.mockImplementation(() => createResolvedQueryRet(() => course ?? null))
  const id = project.displayName
  const cloudRecord = mockCloudRecord({ owner: 'alice', id, name: id })
  vi.spyOn(cloudRecord, 'read').mockResolvedValue(project.export())
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        name: 'editor',
        path: '/editor/:owner/:name/:inEditorPath*',
        component: PlaygroundLessonProjectEditorPage,
        props: (route) => ({ cloudRecord, inEditorPath: route.params.inEditorPath })
      },
      { path: '/tutorials', component: { render: () => null } }
    ]
  })
  const previewPath = `/editor/alice/${project.displayName}/preview`
  await router.push(previewPath)
  const wrapper = mount(
    defineComponent(() => {
      provideCopilot(copilot)
      return () => h(UIModalProvider, null, { default: () => h(RouterView) })
    }),
    {
      global: {
        plugins: [(app) => initCloudStorage(app, makeSignedInMock('alice')), router, createI18n({ lang: 'en' })],
        directives: { radar: {} },
        stubs: {
          LessonProjectEditorNavbar: true,
          LessonProjectActivityBar: true,
          LessonProjectConfigDoc: true,
          SpxProjectEditorHost: true,
          UIDetailedLoading: true,
          LessonPlayground: {
            props: ['projectQueryRet', 'router'],
            emits: ['lessonCompleted', 'lessonRestart'],
            render: () => h(DockedCopilotUI)
          },
          CopilotChat: true,
          CopilotTrigger: { template: '<button />' },
          UIModalDialog: { template: '<div><slot /></div>' },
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
  const playground = () => wrapper.getComponent(LessonPlayground)
  async function click(label: string) {
    await wrapper
      .findAll('button')
      .find((button) => button.text() === label)!
      .trigger('click')
    await flushPromises()
  }
  return { wrapper, router, previewPath, playground, click, copilot }
}

describe('PlaygroundLessonProjectEditorPage Copilot restoration', () => {
  it('keeps the learner session when preview is re-entered before the queued author restoration', async () => {
    const copilot = new Copilot(new InMemorySkillRegistry())
    copilot.open()
    const authorTopic = { title: { en: 'Author', zh: '作者' }, description: 'Author session', reactToEvents: false }
    await copilot.startSession(authorTopic)
    const { router, click } = await mountPreview(await makeProject('first'), undefined, copilot)
    const previewRoute = router.currentRoute.value
    expect(document.title).toBe('first - Lesson preview - XBuilder')
    await click('Back to editor')
    const editingRoute = router.currentRoute.value
    expect(document.title).toBe('first - Lesson editor - XBuilder')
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
        playground().vm.$emit('lessonCompleted', { feedback: null })
        await flushPromises()
        await wrapper
          .getComponent(LessonPlaygroundCompletionModal)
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

describe('PlaygroundLessonProjectEditorPage preview', () => {
  it('waits for video dimensions before copying the working lesson into preview', async () => {
    const author = await makeProject('lesson')
    author.addVideo(new Video('intro', fromText('intro.mp4', 'video')))
    const dimensions = deferred<{ width: number; height: number }>()
    const read = vi.spyOn(video, 'readVideoDimensions').mockReturnValue(dimensions.promise)
    onTestFinished(() => read.mockRestore())

    const { wrapper, playground } = await mountPreview(author)
    expect(read).toHaveBeenCalledOnce()
    expect(wrapper.findComponent(LessonPlayground).exists()).toBe(false)
    dimensions.resolve({ width: 640, height: 360 })
    await vi.waitFor(() =>
      expect(playground().props('projectQueryRet').data.value?.videos[0].aspectRatio).toBe(640 / 360)
    )
  })

  it('runs an isolated copy of the current program and embedded game and discards practice edits on retry', async () => {
    const author = await makeProject('lesson')
    author.setConfig({ inEditorPath: 'stage' })
    author.setLessonCode('showMessage "Unsaved instructions"')
    author.project.stage.setCode('println "Draft"')
    const { playground, router, previewPath } = await mountPreview(author)
    const preview = playground().props('projectQueryRet')
    const snapshot = preview.data.value!
    expect(router.currentRoute.value.path).toBe(previewPath + '/stage')
    expect(snapshot).toBeInstanceOf(PlaygroundLessonProject)
    expect(snapshot.lessonCode).toBe(author.lessonCode)
    expect(snapshot.project.stage.code).toBe('println "Draft"')
    snapshot.project.stage.setCode('println "Practice"')
    expect(author.project.stage.code).toBe('println "Draft"')
    playground().vm.$emit('lessonRestart')
    await flushPromises()
    expect(snapshot.isDisposed).toBe(true)
    expect(preview.data.value!.project.stage.code).toBe('println "Draft"')
  })

  it('previews the neighboring unit from its working project and returns to the original draft', async () => {
    const author = await makeProject('first')
    const second = await makeProject('second')
    author.setLessonCode('showMessage "In-memory draft"')
    second.setLessonCode('showMessage "Saved working project"')
    second.setConfig({ inEditorPath: 'stage' })
    const cloudRecord = mockCloudRecord({ id: 'second', owner: 'alice', name: 'second' })
    vi.spyOn(cloudRecord, 'read').mockResolvedValue(second.export())
    const load = vi.spyOn(CloudStorage.prototype, 'open').mockResolvedValue(cloudRecord)
    onTestFinished(() => load.mockRestore())
    const { router, previewPath, playground, click } = await mountPreview(author, makeCourse())
    const preview = playground().props('projectQueryRet')
    expect(load).not.toHaveBeenCalled()
    const initial = preview.data.value!
    initial.project.stage.setCode('println "Practice"')
    await click('Next lesson')
    expect(load).toHaveBeenCalledWith('alice', 'second', expect.any(AbortSignal))
    expect(cloudRecord.read).toHaveBeenCalledWith({ version: 'current' })
    expect(preview.data.value!.lessonCode).toBe(second.lessonCode)
    expect(router.currentRoute.value.path).toBe(previewPath + '/stage')
    expect(initial.isDisposed).toBe(true)
    await click('Previous lesson')
    expect(preview.data.value!.lessonCode).toBe(author.lessonCode)
    expect(preview.data.value!.project.stage.code).toBe(author.project.stage.code)
    expect(router.currentRoute.value.path).toBe(previewPath)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('disposes a snapshot once the playground running it is gone', async () => {
    const author = await makeProject('first')
    const second = await makeProject('second')
    const cloudRecord = mockCloudRecord({ id: 'second', owner: 'alice', name: 'second' })
    vi.spyOn(cloudRecord, 'read').mockResolvedValue(second.export())
    const load = vi.spyOn(CloudStorage.prototype, 'open').mockResolvedValue(cloudRecord)
    onTestFinished(() => load.mockRestore())
    const { playground, router, previewPath, click } = await mountPreview(author, makeCourse())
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

    // The walk moves on to the next lesson...
    watchDisposal()
    await click('Next lesson')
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

describe('PlaygroundLessonProjectEditorPage preview, entered again', () => {
  it('keeps the running preview when a lesson it walked away from fails to load later', async () => {
    const first = await makeProject('first')
    const abandoned = deferred<Awaited<ReturnType<typeof CloudStorage.prototype.open>>>()
    const load = vi.spyOn(CloudStorage.prototype, 'open').mockReturnValueOnce(abandoned.promise)
    onTestFinished(() => load.mockRestore())
    const { wrapper, playground, router, previewPath, click } = await mountPreview(first, makeCourse())

    // Walking on to the next lesson starts loading it; the author goes back to the editor meanwhile, and in again.
    await click('Next lesson')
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
    const abandoned = deferred<void>()
    const load = PlaygroundLessonProject.prototype.load
    let calls = 0
    // The page loads the author project first, then builds the first preview.
    const previewLoad = vi.spyOn(PlaygroundLessonProject.prototype, 'load').mockImplementation(function (
      this: PlaygroundLessonProject,
      data,
      signal
    ) {
      if (++calls === 2) return Promise.race([abandoned.promise, promiseForSignal(signal!)])
      return load.call(this, data, signal)
    })
    onTestFinished(() => previewLoad.mockRestore())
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
      const load = vi.spyOn(CloudStorage.prototype, 'open')
      onTestFinished(() => load.mockRestore())
      const { wrapper, playground, router, previewPath, copilot } = await mountPreview(author, makeCourse())
      playground().vm.$emit('lessonCompleted', { feedback: null })
      await flushPromises()
      const modal = wrapper.getComponent(LessonPlaygroundCompletionModal)
      expect(modal.props('visible')).toBe(true)

      await router.push('/editor/alice/first')
      await router.push(previewPath)
      await flushPromises()
      const running = playground().props('projectQueryRet').data.value!
      expect(running.displayName).toBe('first')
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
