import { describe, expect, it, vi } from 'vitest'

import { makeProject, mountPages, setupPageTests, signIn } from '../test'
import { stringifyDataUrl } from '@/utils/universal-url'
import { XGoExecutor } from '@/utils/xgoexec'
import { getCourseSeries, listAllCourseSeriesCourses } from '@/apis/course-series'
import { getProject, ProjectType, type ProjectData } from '@/apis/project'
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
    type: ProjectType.PlaygroundCourse,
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

describe('standalone course Playground', () => {
  setupPageTests()

  it('starts the selected program and exercise on the same learning URL across publications', async () => {
    const course = makeLesson()
    vi.mocked(getProject).mockResolvedValue(course)
    const run = vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    await signIn()
    const start = projectPath + '/start'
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

  it('keeps edits local to the learner and honors a direct editor subpath', async () => {
    const course = makeLesson()
    vi.mocked(getProject).mockResolvedValue(course)
    vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    await signIn()
    const path = projectPath + '/playground/stage/widgets'
    const first = await mountPages(path)
    await vi.waitFor(() => expect(first.wrapper.findComponent(EditorContextProvider).exists()).toBe(true))
    const firstEditor = first.wrapper.getComponent(EditorContextProvider)
    const exercise = firstEditor.props('project')
    expect(firstEditor.props('state').editing.mode).toBe(EditingMode.EffectFree)
    exercise.stage.setCode('println "my answer"')

    const second = await mountPages(path)
    await vi.waitFor(() => expect(second.wrapper.findComponent(EditorContextProvider).exists()).toBe(true))
    expect(second.router.currentRoute.value.path).toBe(path)
    expect(second.wrapper.getComponent(EditorContextProvider).props('project').stage.code).toBe('println "A"')
    expect(exercise.stage.code).toBe('println "my answer"')
    expect(course.files['practice/main.spx']).toBe(stringifyDataUrl('text/plain', 'println "A"'))
  })

  it('keeps series context on editor subpaths and starts the next project across a unit boundary', async () => {
    await signIn()
    const first = makeLesson()
    const second = { ...first, id: 'next-id', name: 'second', displayName: 'Second lesson' }
    vi.mocked(getProject).mockImplementation(async (_owner, name) => (name === first.name ? first : second))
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
    wrapper.getComponent(CoursePlayground).vm.$emit('courseCompleted', { feedback: null })
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Course next"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Course next"]').trigger('click')
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/project/alice/second/playground/stage/code?series=space')
    )
    await vi.waitFor(() => expect(wrapper.findComponent(EditorContextProvider).exists()).toBe(true))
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
    const { wrapper, router } = await mountPages(projectPath + '/playground')
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
    await router.push({ query: { series: 'space' } })
    await vi.waitFor(() => expect(wrapper.text()).toContain('This course does not belong to the selected series.'))
    expect(wrapper.findComponent(EditorContextProvider).exists()).toBe(false)
    expect(run).toHaveBeenCalledOnce()
  })

  it('returns from a completed standalone lesson to its project details', async () => {
    vi.mocked(getProject).mockResolvedValue(makeLesson())
    vi.spyOn(XGoExecutor.prototype, 'run').mockResolvedValue()
    await signIn()
    const { wrapper, router } = await mountPages(projectPath + '/playground')
    await vi.waitFor(() => expect(wrapper.findComponent(EditorContextProvider).exists()).toBe(true))
    wrapper.getComponent(CoursePlayground).vm.$emit('courseCompleted', { feedback: 'Done' })
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Course completion"]').exists()).toBe(true))
    const modal = wrapper.get('[aria-label="Course completion"]')
    expect(modal.text()).toContain('Done')
    expect(modal.findAll('button').map((button) => button.text())).toEqual(['Try again', 'Back to course'])
    await modal.get('[aria-label="Course exit"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe(projectPath))
  })
})
