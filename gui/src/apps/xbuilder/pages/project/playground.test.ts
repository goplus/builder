import { describe, expect, it, vi } from 'vitest'
// Register page-test mocks before loading modules that use them.
import { makeProject, mountPages, setupPageTests, signIn } from '../test'

import { stringifyDataUrl } from '@/utils/universal-url'
import { XGoExecutor } from '@/utils/xgoexec'
import { getCourseSeries, listAllCourseSeriesCourses } from '@/apis/course-series'
import { getProject, ProjectType, type ProjectData } from '@/apis/project'
import { cloudHelpers } from '@/models/common/cloud'
import { EditingMode } from '@/components/editor/common/editing'
import EditorContextProvider from '@/components/editor/game/EditorContextProvider.vue'
import CoursePlayground from '@/components/tutorials/playground/CoursePlayground.vue'

const projectPath = '/project/alice/lesson'

function makeFiles(version: string) {
  return {
    'index.json': stringifyDataUrl(
      'application/json',
      JSON.stringify({ project: { type: 'spx', root: 'practice' }, inEditorPath: 'stage/code', copilotContext: '' })
    ),
    'main_course.gox': stringifyDataUrl('text/plain', `showMessage "${version}"`),
    'practice/main.spx': stringifyDataUrl('text/plain', `println "${version}"`),
    'practice/assets/index.json': stringifyDataUrl('application/json', '{}')
  }
}

function makeLesson(): ProjectData {
  return {
    ...makeProject('lesson'),
    type: ProjectType.PlaygroundLesson,
    displayName: 'First lesson',
    files: makeFiles('A')
  }
}

function publish(project: ProjectData, name: string) {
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

async function mockPlaygroundSeries() {
  const series = await getCourseSeries('space')
  vi.mocked(getCourseSeries).mockResolvedValue({ ...series, kind: 'playground', courses: ['alice/lesson'] })
}

describe('course Playground', () => {
  setupPageTests()

  it('starts the selected program and exercise on the same learning URL across publications', async () => {
    const course = makeLesson()
    vi.mocked(getProject).mockResolvedValue(course)
    const run = vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    await signIn()
    await mockPlaygroundSeries()
    const start = projectPath + '/start?series=space'
    const { router, wrapper } = await mountPages(start, { showTutorialsEntry: false })

    async function checkSession(visit: number, version: string) {
      await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(visit), { timeout: 4000 })
      expect(run).toHaveBeenLastCalledWith({ 'main_course.gox': `showMessage "${version}"` })
      expect(router.currentRoute.value.path).toBe(projectPath + '/playground/stage/code')
      const editor = wrapper.getComponent(EditorContextProvider)
      expect(editor.props('project').stage.code).toBe(`println "${version}"`)
    }

    await checkSession(1, 'A')
    expect(wrapper.find('[aria-label="Tutorial course entry"]').exists()).toBe(true)
    publish(course, '1.0.0')
    await router.push(start)
    await checkSession(2, 'A')
    course.files = makeFiles('B')
    course.displayName = 'New lesson title'
    await router.push(start)
    await checkSession(3, 'A')
    expect(document.title).toBe('New lesson title - Course - XBuilder')
    publish(course, '1.1.0')
    await router.push(start)
    await checkSession(4, 'B')
  })

  it('starts a renamed Playground course from its old link', async () => {
    await signIn()
    await mockPlaygroundSeries()
    vi.mocked(getProject).mockResolvedValue(makeLesson())
    const run = vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    await mountPages('/project/alice/old-name/start?series=space')
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
  })

  it('keeps edits local to the learner and honors a direct editor subpath', async () => {
    const course = makeLesson()
    vi.mocked(getProject).mockResolvedValue(course)
    vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    await signIn()
    await mockPlaygroundSeries()
    const path = projectPath + '/playground/stage/widgets?series=space'
    const first = await mountPages(path)
    await vi.waitFor(() => expect(first.wrapper.findComponent(EditorContextProvider).exists()).toBe(true))
    const firstEditor = first.wrapper.getComponent(EditorContextProvider)
    const exercise = firstEditor.props('project')
    expect(firstEditor.props('state').editing.mode).toBe(EditingMode.EffectFree)
    exercise.stage.setCode('println "my answer"')

    const second = await mountPages(path)
    await vi.waitFor(() => expect(second.wrapper.findComponent(EditorContextProvider).exists()).toBe(true))
    expect(second.router.currentRoute.value.fullPath).toBe(path)
    expect(second.wrapper.getComponent(EditorContextProvider).props('project').stage.code).toBe('println "A"')
    expect(exercise.stage.code).toBe('println "my answer"')
    expect(course.files['practice/main.spx']).toBe(stringifyDataUrl('text/plain', 'println "A"'))
  })

  it('keeps series context on editor subpaths and starts the next project across a unit boundary', async () => {
    await signIn()
    const first = makeLesson()
    const second = { ...first, id: 'next-id', name: 'second', displayName: 'Second lesson' }
    vi.mocked(getProject).mockImplementation(async (_owner, name) => (name === first.name ? first : second))
    const loadProject = vi.spyOn(cloudHelpers, 'load')
    const series = await getCourseSeries('space')
    vi.mocked(listAllCourseSeriesCourses).mockResolvedValue([first, second])
    vi.mocked(getCourseSeries).mockResolvedValue({
      ...series,
      kind: 'playground',
      courses: [first, second].map(({ owner, name }) => owner + '/' + name),
      units: [
        { id: 'a', title: 'First unit', courses: [first.owner + '/' + first.name] },
        { id: 'b', title: 'Second unit', courses: [second.owner + '/' + second.name] }
      ]
    })
    vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    const { wrapper, router } = await mountPages(projectPath + '/start?series=space')
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe(projectPath + '/playground/stage/code?series=space')
    )
    await vi.waitFor(() => expect(wrapper.findComponent(EditorContextProvider).exists()).toBe(true))
    expect(loadProject).toHaveBeenCalledExactlyOnceWith('alice', 'lesson', true, expect.any(AbortSignal))
    wrapper.getComponent(CoursePlayground).vm.$emit('courseCompleted', { feedback: null })
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Course next"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Course next"]').trigger('click')
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/project/alice/second/playground/stage/code?series=space')
    )
    await vi.waitFor(() => expect(wrapper.findComponent(EditorContextProvider).exists()).toBe(true))
    expect(loadProject).toHaveBeenCalledTimes(2)
    expect(loadProject).toHaveBeenLastCalledWith('alice', 'second', true, expect.any(AbortSignal))
    wrapper.getComponent(CoursePlayground).vm.$emit('courseCompleted', { feedback: null })
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Course exit"]').exists()).toBe(true))
    expect(wrapper.find('[aria-label="Course next"]').exists()).toBe(false)
    await wrapper.get('[aria-label="Course exit"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/course-series/space?unit=2'))
  })

  it('rechecks membership when the same Playground URL switches series context', async () => {
    await signIn()
    vi.mocked(getProject).mockResolvedValue(makeLesson())
    const run = vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    const series = await getCourseSeries('space')
    vi.mocked(getCourseSeries).mockImplementation(async (id) => ({
      ...series,
      id,
      kind: 'playground',
      courses: id === 'space' ? ['alice/lesson'] : ['alice/other']
    }))
    const { wrapper, router } = await mountPages(projectPath + '/playground?series=space')
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
    await router.push({ query: { series: 'other' } })
    await vi.waitFor(() => expect(wrapper.text()).toContain('This course does not belong to the selected series.'))
    expect(wrapper.findComponent(EditorContextProvider).exists()).toBe(false)
    expect(run).toHaveBeenCalledOnce()
  })

  it('requires a series before loading the project', async () => {
    await signIn()
    const path = projectPath + '/playground'
    const { router, wrapper } = await mountPages(path)
    await vi.waitFor(() => expect(wrapper.text()).toContain('open this course from its course series'))
    expect(router.currentRoute.value.fullPath).toBe(path)
    expect(getProject).not.toHaveBeenCalled()
  })
})
