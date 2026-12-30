import { describe, expect, it, vi } from 'vitest'
// Register page-test mocks before loading modules that use them.
import { makeProject, mountPages, setupPageTests, signIn } from '../test'

import { stringifyDataUrl } from '@/utils/universal-url'
import { XGoExecutor } from '@/utils/xgoexec'
import { getCourse, listAllCourseLessons } from '@/apis/course'
import { getProject, ProjectType, type ProjectRecordData } from '@/apis/project'
import { CloudStorage } from '@/stores/cloud'
import { EditingMode } from '@/components/editor/common/editing'
import GameEditorStateProvider from '@/components/editor/game/GameEditorStateProvider.vue'
import { Tutorial } from '@/components/tutorials/tutorial'
import LessonPlayground from '@/components/tutorials/playground/LessonPlayground.vue'

const projectPath = '/project/alice/lesson'

function makeFiles(version: string) {
  return {
    'index.json': stringifyDataUrl(
      'application/json',
      JSON.stringify({ project: { type: 'spx', root: 'practice' }, inEditorPath: 'stage/code', copilotContext: '' })
    ),
    'main_lesson.gox': stringifyDataUrl('text/plain', `showMessage "${version}"`),
    'practice/main.spx': stringifyDataUrl('text/plain', `println "${version}"`),
    'practice/assets/index.json': stringifyDataUrl('application/json', '{}')
  }
}

function makeLesson(): ProjectRecordData {
  return {
    ...makeProject('lesson'),
    type: ProjectType.PlaygroundLesson,
    displayName: 'First lesson',
    files: makeFiles('A')
  }
}

function publish(project: ProjectRecordData, name: string) {
  project.latestRelease = {
    id: name,
    name,
    projectFullName: 'alice/lesson',
    createdAt: project.updatedAt,
    updatedAt: project.updatedAt,
    description: '',
    files: project.files,
    thumbnail: '',
    remixCount: 0
  }
}

async function mockPlaygroundLesson() {
  const course = await getCourse('space')
  vi.mocked(getCourse).mockResolvedValue({ ...course, kind: 'playground', lessons: ['alice/lesson'] })
}

describe('lesson Playground', () => {
  setupPageTests()

  it('starts the selected program and exercise on the same learning URL across publications', async () => {
    const lesson = makeLesson()
    vi.mocked(getProject).mockResolvedValue(lesson)
    const run = vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    await signIn()
    await mockPlaygroundLesson()
    const start = projectPath + '/start?course=space'
    const { router, wrapper } = await mountPages(start, { showTutorialsEntry: false })

    async function checkSession(visit: number, version: string) {
      await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(visit), { timeout: 4000 })
      expect(run).toHaveBeenLastCalledWith({ 'main_lesson.gox': `showMessage "${version}"` })
      expect(router.currentRoute.value.path).toBe(projectPath + '/playground/stage/code')
      const editor = wrapper.getComponent(GameEditorStateProvider)
      expect(editor.props('state').project.stage.code).toBe(`println "${version}"`)
    }

    await checkSession(1, 'A')
    expect(wrapper.find('[aria-label="Tutorials entry"]').exists()).toBe(true)
    publish(lesson, '1.0.0')
    await router.push(start)
    await checkSession(2, 'A')
    lesson.files = makeFiles('B')
    lesson.displayName = 'New lesson title'
    await router.push(start)
    await checkSession(3, 'A')
    expect(document.title).toBe('New lesson title - Lesson - XBuilder')
    publish(lesson, '1.1.0')
    await router.push(start)
    await checkSession(4, 'B')
  })

  it('leaves the Save As name empty for an embedded game without a cloud record', async () => {
    await signIn()
    await mockPlaygroundLesson()
    vi.mocked(getProject).mockResolvedValue(makeLesson())
    vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    const { wrapper } = await mountPages(projectPath + '/playground?course=space')
    await vi.waitFor(() => expect(wrapper.findComponent(GameEditorStateProvider).exists()).toBe(true), {
      timeout: 4000
    })
    wrapper.getComponent(GameEditorStateProvider).props('state').project.setDisplayName('Exercise')
    await wrapper.get('[aria-label="Project menu"]').trigger('click')
    const saveItem = () => wrapper.findAll('.ui-menu-item').find((item) => item.text() === 'Save as my project...')
    await vi.waitFor(() => expect(saveItem()).toBeDefined())
    await saveItem()!.trigger('click')
    await vi.waitFor(() =>
      expect(wrapper.get('[aria-label="Create project modal"]').get('input').element.value).toBe('')
    )
  })

  it('starts a renamed Playground lesson from its old link', async () => {
    await signIn()
    await mockPlaygroundLesson()
    vi.mocked(getProject).mockResolvedValue(makeLesson())
    const run = vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    await mountPages('/project/alice/old-name/start?course=space')
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
  })

  it('keeps edits local to the learner and honors a direct editor subpath', async () => {
    const lesson = makeLesson()
    vi.mocked(getProject).mockResolvedValue(lesson)
    vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    await signIn()
    await mockPlaygroundLesson()
    const path = projectPath + '/playground/stage/widgets?course=space'
    const first = await mountPages(path)
    await vi.waitFor(() => expect(first.wrapper.findComponent(GameEditorStateProvider).exists()).toBe(true))
    const firstEditor = first.wrapper.getComponent(GameEditorStateProvider)
    const exercise = firstEditor.props('state').project
    expect(firstEditor.props('state').editing.mode).toBe(EditingMode.EffectFree)
    exercise.stage.setCode('println "my answer"')

    const second = await mountPages(path)
    await vi.waitFor(() => expect(second.wrapper.findComponent(GameEditorStateProvider).exists()).toBe(true))
    expect(second.router.currentRoute.value.fullPath).toBe(path)
    expect(second.wrapper.getComponent(GameEditorStateProvider).props('state').project.stage.code).toBe('println "A"')
    expect(exercise.stage.code).toBe('println "my answer"')
    expect(lesson.files['practice/main.spx']).toBe(stringifyDataUrl('text/plain', 'println "A"'))
  })

  it('keeps course context on editor subpaths and starts the next project across a unit boundary', async () => {
    await signIn()
    const first = makeLesson()
    const second = { ...first, id: 'next-id', name: 'second', displayName: 'Second lesson' }
    vi.mocked(getProject).mockImplementation(async (_owner, name) => (name === first.name ? first : second))
    const loadProject = vi.spyOn(CloudStorage.prototype, 'open')
    const course = await getCourse('space')
    vi.mocked(listAllCourseLessons).mockResolvedValue([first, second])
    vi.mocked(getCourse).mockResolvedValue({
      ...course,
      kind: 'playground',
      lessons: [first, second].map(({ owner, name }) => owner + '/' + name),
      units: [
        { id: 'a', title: 'First unit', lessons: [first.owner + '/' + first.name] },
        { id: 'b', title: 'Second unit', lessons: [second.owner + '/' + second.name] }
      ]
    })
    vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    const { wrapper, router } = await mountPages(projectPath + '/start?course=space')
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe(projectPath + '/playground/stage/code?course=space')
    )
    await vi.waitFor(() => expect(wrapper.findComponent(GameEditorStateProvider).exists()).toBe(true))
    expect(loadProject).toHaveBeenCalledExactlyOnceWith('alice', 'lesson', expect.any(AbortSignal))
    wrapper.getComponent(LessonPlayground).vm.$emit('lessonCompleted', { feedback: null })
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Lesson next"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Lesson next"]').trigger('click')
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/project/alice/second/playground/stage/code?course=space')
    )
    await vi.waitFor(() => expect(wrapper.findComponent(GameEditorStateProvider).exists()).toBe(true))
    expect(loadProject).toHaveBeenCalledTimes(2)
    expect(loadProject).toHaveBeenLastCalledWith('alice', 'second', expect.any(AbortSignal))
    wrapper.getComponent(LessonPlayground).vm.$emit('lessonCompleted', { feedback: null })
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Lesson exit"]').exists()).toBe(true))
    expect(wrapper.find('[aria-label="Lesson next"]').exists()).toBe(false)
    await wrapper.get('[aria-label="Lesson exit"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/space?unit=2'))
  })

  it('reports a failed return to the course after completion', async () => {
    await signIn()
    await mockPlaygroundLesson()
    vi.mocked(getProject).mockResolvedValue(makeLesson())
    const run = vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    const { wrapper } = await mountPages(projectPath + '/playground?course=space')
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
    vi.spyOn(Tutorial.prototype, 'endCurrentLesson').mockRejectedValueOnce(new Error('navigation failed'))
    wrapper.getComponent(LessonPlayground).vm.$emit('lessonCompleted', { feedback: null })
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Lesson exit"]').exists()).toBe(true))
    expect(wrapper.text()).toContain('Restart lesson')
    await wrapper.get('[aria-label="Lesson exit"]').trigger('click')
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('You completed this lesson, but you couldn’t return to the course')
    )
    expect(document.body.textContent).not.toContain('the next action failed')
  })

  it('rechecks membership when the same Playground URL switches course context', async () => {
    await signIn()
    vi.mocked(getProject).mockResolvedValue(makeLesson())
    const run = vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    const course = await getCourse('space')
    vi.mocked(getCourse).mockImplementation(async (id) => ({
      ...course,
      id,
      kind: 'playground',
      lessons: id === 'space' ? ['alice/lesson'] : ['alice/other']
    }))
    const { wrapper, router } = await mountPages(projectPath + '/playground?course=space')
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
    await router.push({ query: { course: 'other' } })
    await vi.waitFor(() => expect(wrapper.text()).toContain('This lesson does not belong to the selected course.'))
    expect(wrapper.findComponent(GameEditorStateProvider).exists()).toBe(false)
    expect(run).toHaveBeenCalledOnce()
  })

  it('requires a course before loading the project', async () => {
    await signIn()
    const path = projectPath + '/playground'
    const { router, wrapper } = await mountPages(path)
    await vi.waitFor(() => expect(wrapper.text()).toContain('open this lesson from its course'))
    expect(router.currentRoute.value.fullPath).toBe(path)
    expect(getProject).not.toHaveBeenCalled()
  })
})
