import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectIdentifier } from '@/utils/project-route'
import { ProjectType, type ProjectData } from '@/apis/project'
import { makeProject } from '@/apis/project-test'
import type { SeriesWithCourses } from '@/stores/course-series'
import { EditingMode } from '@/components/editor/common/editing'
import { CourseState, type LessonIdentifier } from './tutorial'
import TutorialControlPanel from './TutorialControlPanel.vue'
import TutorialStatusCourseRow from './TutorialStatusCourseRow.vue'

const mocks = vi.hoisted(() => ({
  tutorial: {} as any,
  series: {} as any,
  seriesSource: null as (() => string | null) | null,
  confirm: vi.fn(),
  setVisible: vi.fn(),
  scrollIntoView: vi.fn(),
  push: vi.fn(),
  editorCtx: null as any
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ currentRoute: ref({ fullPath: '/editor/test' }), push: mocks.push }),
  isNavigationFailure: (value: unknown) => value instanceof Error
}))
vi.mock('@/apps/xbuilder/router', () => ({
  getTutorialCoursePageRoute: (id: string, course: ProjectIdentifier | null = null) =>
    course == null ? `/tutorials/courses/${id}` : `/tutorials/courses/${id}#lesson-${course.owner}/${course.name}`,
  getCourseManagementRoute: (id: string) => `/course-management/${id}`,
  getLessonEditorRoute: ({ owner, name, courseID }: LessonIdentifier) => ({
    path: `/editor/${owner}/${name}`,
    query: { course: courseID }
  })
}))
vi.mock('@/stores/course-series', () => ({
  useSeriesWithCourses: (source: () => string | null) => {
    mocks.seriesSource = source
    return mocks.series
  }
}))
vi.mock('./tutorial', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./tutorial')>()),
  useTutorial: () => mocks.tutorial
}))
vi.mock('@/components/editor/game/EditorContextProvider.vue', () => ({
  useEditorCtxRef: () => ({
    get value() {
      return mocks.editorCtx
    }
  })
}))
vi.mock('@/components/ui/UIDropdown.vue', () => ({ useDropdown: () => ({ setVisible: mocks.setVisible }) }))
vi.mock('@/utils/i18n', () => ({ useI18n: () => ({ t: (message: { en: string }) => message.en }) }))
vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/exception')>()),
  useMessageHandle: (fn: unknown) => ({ fn })
}))
vi.mock('@/components/ui', () => ({
  UIButton: { template: '<button><slot /></button>' },
  UILoading: { template: '<div>Loading</div>' },
  UIError: { template: '<div><slot /></div>' },
  UIImg: { template: '<img />' },
  useConfirmDialogWithResult: () => mocks.confirm
}))

enableAutoUnmount(afterEach)

function makeCourse(id: string): ProjectData {
  return { ...makeProject(`project-${id}`), id, displayName: `Course ${id}`, type: ProjectType.GuidedCourse }
}

function mountPanel(editingCourse: LessonIdentifier | null = null) {
  return mount(TutorialControlPanel, {
    props: { editingCourse },
    global: {
      mocks: { $t: (message: { en: string }) => message.en },
      directives: { radar: {} }
    }
  })
}

describe('tutorial course dropdown', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(mocks.scrollIntoView)
    mocks.series = {
      data: ref({
        series: {
          id: 'series',
          owner: 'alice',
          kind: 'guided',
          title: 'Learning to code',
          thumbnail: '',
          description: '',
          courses: ['alice/project-a', 'alice/project-b', 'alice/project-c'],
          units: [
            { id: 'u1', title: 'Basics', courses: ['alice/project-a', 'alice/project-b'] },
            { id: 'u2', title: 'Advanced', courses: ['alice/project-c'] }
          ],
          order: 0,
          createdAt: '',
          updatedAt: ''
        },
        courses: ['a', 'b', 'c'].map(makeCourse)
      } satisfies SeriesWithCourses),
      isLoading: ref(false),
      error: ref(null)
    }
    mocks.tutorial = reactive({
      currentLesson: {
        owner: 'alice',
        name: 'project-b',
        courseID: 'series',
        kind: 'guided',
        state: CourseState.InProgress
      },
      startLesson: vi.fn(),
      endCurrentLesson: vi.fn(),
      isCurrentLessonInInitialState: vi.fn().mockReturnValue(false)
    })
    mocks.editorCtx = { state: { editing: { mode: EditingMode.EffectFree, resetDirty: vi.fn() } } }
    mocks.confirm.mockResolvedValue(true)
    mocks.push.mockResolvedValue(undefined)
  })

  it('shows the course series title in the heading and tooltip and updates both after renaming', async () => {
    const wrapper = mountPanel()
    const heading = wrapper.get('header span')
    expect(heading.text()).toBe('Learning to code')
    expect(heading.attributes('title')).toBe('Learning to code')

    mocks.series.data.value.series = { ...mocks.series.data.value.series, title: 'Renamed series' }
    await nextTick()
    expect(heading.text()).toBe('Renamed series')
    expect(heading.attributes('title')).toBe('Renamed series')
  })

  it('shows all units and courses in order, retaining active state and restart', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    expect(wrapper.findAll('h3').map((heading) => heading.text())).toEqual(['Unit 1: Basics', 'Unit 2: Advanced'])
    expect(wrapper.findAll('ul').map((list) => list.findAll('li').length)).toEqual([2, 1])
    expect(
      wrapper.findAllComponents(TutorialStatusCourseRow).map((row) => [row.props('course').id, row.props('sequence')])
    ).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3]
    ])
    expect(wrapper.get('[aria-current="step"]').text()).toContain('Course b')
    expect(wrapper.get('[aria-current="step"]').text()).toContain('in progress')
    expect(mocks.scrollIntoView).toHaveBeenCalled()
    await wrapper.get('[aria-current="step"] button').trigger('click')
    await flushPromises()
    expect(mocks.tutorial.startLesson).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ owner: 'alice', name: 'project-b', courseID: 'series' })
    )
  })

  it('restarts the selected course when the current course changes during confirmation', async () => {
    mocks.confirm.mockImplementationOnce(async () => {
      mocks.tutorial.currentLesson = { ...mocks.tutorial.currentLesson, name: 'project-c' }
      return true
    })
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.get('[aria-current="step"] button').trigger('click')
    await flushPromises()
    expect(mocks.tutorial.startLesson).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ owner: 'alice', name: 'project-b', courseID: 'series' })
    )
  })

  it('follows the current series and accepts the course being cleared before unmount', async () => {
    mountPanel()
    await flushPromises()
    const source = mocks.seriesSource!
    expect(source()).toBe('series')
    mocks.tutorial.currentLesson = {
      ...mocks.tutorial.currentLesson,
      courseID: 'other-series'
    }
    expect(source()).toBe('other-series')
    mocks.tutorial.currentLesson = null
    expect(source()).toBeNull()
    await flushPromises()
  })

  it('switches across units and highlights the newly active course on reopening', async () => {
    let wrapper = mountPanel()
    await wrapper.findAll('li')[2].trigger('click')
    await flushPromises()
    expect(mocks.tutorial.startLesson).toHaveBeenCalledWith({ owner: 'alice', name: 'project-c', courseID: 'series' })
    expect(mocks.setVisible).toHaveBeenCalledWith(false)
    mocks.tutorial.currentLesson = { ...mocks.tutorial.currentLesson, name: 'project-c', state: CourseState.Completed }
    wrapper.unmount()
    wrapper = mountPanel()
    await flushPromises()
    expect(wrapper.get('[aria-current="step"]').text()).toContain('Course c')
    expect(wrapper.get('[aria-current="step"]').text()).toContain('completed')
    expect(wrapper.findAll('li')).toHaveLength(3)
  })

  it('switches within the current unit after confirmation', async () => {
    const wrapper = mountPanel()
    await wrapper.findAll('li')[0].trigger('click')
    await flushPromises()
    expect(mocks.tutorial.startLesson).toHaveBeenCalledWith({ owner: 'alice', name: 'project-a', courseID: 'series' })
  })

  it('follows the latest units and series order without changing the active session', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    const session = mocks.tutorial.currentLesson
    mocks.series.data.value.series = {
      ...mocks.series.data.value.series,
      courses: ['alice/project-c', 'alice/project-a', 'alice/project-b'],
      units: [
        { id: 'u2', title: 'Advanced revised', courses: ['alice/project-c', 'alice/project-a'] },
        { id: 'u1', title: 'Basics revised', courses: ['alice/project-b'] }
      ]
    }
    mocks.series.data.value.courses = ['c', 'a', 'b'].map(makeCourse)
    await flushPromises()
    expect(wrapper.findAll('h3').map((heading) => heading.text())).toEqual([
      'Unit 1: Advanced revised',
      'Unit 2: Basics revised'
    ])
    expect(
      wrapper.findAllComponents(TutorialStatusCourseRow).map((row) => [row.props('course').id, row.props('sequence')])
    ).toEqual([
      ['c', 1],
      ['a', 2],
      ['b', 3]
    ])
    expect(mocks.tutorial.currentLesson).toBe(session)
    expect(wrapper.get('[aria-current="step"]').text()).toContain('Course b')
    expect(mocks.tutorial.startLesson).not.toHaveBeenCalled()
  })

  it.each(['Exit course', 'Back to series courses'])(
    '%s does not need series metadata to end the course',
    async (action) => {
      mocks.series.data.value = null
      mocks.series.isLoading.value = true
      const wrapper = mountPanel()
      const button = wrapper.findAll('button').find((button) => button.text() === action)!
      await button.trigger('click')
      await flushPromises()
      expect(mocks.tutorial.endCurrentLesson).toHaveBeenCalledExactlyOnceWith()
      if (action === 'Back to series courses') {
        expect(mocks.push).toHaveBeenCalledWith('/tutorials/courses/series#lesson-alice/project-b')
      }
    }
  )

  it('keeps a series without units as one course list', () => {
    mocks.series.data.value.series = { ...mocks.series.data.value.series, units: [] }
    const wrapper = mountPanel()
    expect(wrapper.findAll('ul')).toHaveLength(1)
    expect(wrapper.findAllComponents(TutorialStatusCourseRow).map((row) => row.props('course').id)).toEqual([
      'a',
      'b',
      'c'
    ])
  })

  it('locates the edited course independently of the learner session and omits learning actions', async () => {
    const wrapper = mountPanel({ owner: 'alice', name: 'project-c', courseID: 'author-series' })
    await flushPromises()
    expect(mocks.seriesSource!()).toBe('author-series')
    expect(wrapper.get('[aria-current="page"]').text()).toContain('Course c')
    expect(wrapper.findAll('li')).toHaveLength(3)
    expect(wrapper.findAll('h3').map((heading) => heading.text())).toEqual(['Unit 1: Basics', 'Unit 2: Advanced'])
    expect(wrapper.text()).not.toContain('Exit course')
    expect(wrapper.text()).not.toContain('Restart course')
    expect(wrapper.get('[aria-current="page"]').text()).toContain('editing')
    expect(wrapper.findAllComponents(TutorialStatusCourseRow).every((row) => row.props('editing'))).toBe(true)
    expect(wrapper.findAll('li').filter((row) => row.text().includes('editing'))).toHaveLength(1)
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('in progress')
    expect(mocks.scrollIntoView).toHaveBeenCalled()
    expect(mocks.tutorial.currentLesson.name).toBe('project-b')
  })

  it('switches between editors through the router and leaves unsaved confirmation to its guard', async () => {
    const wrapper = mountPanel({ owner: 'alice', name: 'project-a', courseID: 'series' })
    await wrapper.get('[aria-current="page"]').trigger('click')
    expect(mocks.push).not.toHaveBeenCalled()
    await wrapper.findAll('li')[2].trigger('click')
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith({ path: '/editor/alice/project-c', query: { course: 'series' } })
    expect(mocks.setVisible).toHaveBeenCalledWith(false)
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.tutorial.startLesson).not.toHaveBeenCalled()
    expect(mocks.tutorial.endCurrentLesson).not.toHaveBeenCalled()
  })

  it('scrolls to the edited lesson at the end of a 72-course series', async () => {
    const courseIDs = Array.from({ length: 72 }, (_, index) => String(index + 1))
    mocks.series.data.value.series = {
      ...mocks.series.data.value.series,
      courses: courseIDs.map((id) => `alice/project-${id}`),
      units: Array.from({ length: 6 }, (_, index) => ({
        id: `unit-${index + 1}`,
        title: `Unit ${index + 1}`,
        courses: courseIDs.slice(index * 12, (index + 1) * 12).map((id) => `alice/project-${id}`)
      }))
    }
    mocks.series.data.value.courses = courseIDs.map(makeCourse)
    mocks.tutorial.currentLesson = null
    const wrapper = mountPanel({ owner: 'alice', name: 'project-72', courseID: 'series' })
    await flushPromises()
    expect(wrapper.findAll('li')).toHaveLength(72)
    expect(wrapper.findAll('h3')).toHaveLength(6)
    expect(mocks.scrollIntoView.mock.contexts.at(-1)).toBe(wrapper.get('[aria-current="page"]').element)
  })

  it.each(['Enter', ' '])('selects a course with the %j key through the parent panel', async (key) => {
    const wrapper = mountPanel({ owner: 'alice', name: 'project-b', courseID: 'series' })
    const row = wrapper.findAll('li')[2]
    expect(row.attributes('role')).toBe('button')
    expect(row.attributes('tabindex')).toBe('0')
    await row.trigger('keydown', { key })
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith({ path: '/editor/alice/project-c', query: { course: 'series' } })
    expect(mocks.tutorial.startLesson).not.toHaveBeenCalled()
  })

  it('returns authors to series management', async () => {
    const wrapper = mountPanel({ owner: 'alice', name: 'project-b', courseID: 'series' })
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Back to series courses')!
      .trigger('click')
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/course-management/series')
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.tutorial.endCurrentLesson).not.toHaveBeenCalled()
  })

  const courseActions = [
    {
      name: 'exit',
      leavesPage: false,
      trigger: (wrapper: ReturnType<typeof mountPanel>) =>
        wrapper
          .findAll('button')
          .find((button) => button.text() === 'Exit course')!
          .trigger('click'),
      done: () => expect(mocks.tutorial.endCurrentLesson).toHaveBeenCalledOnce()
    },
    {
      name: 'return to series',
      leavesPage: true,
      trigger: (wrapper: ReturnType<typeof mountPanel>) =>
        wrapper
          .findAll('button')
          .find((button) => button.text() === 'Back to series courses')!
          .trigger('click'),
      done: () => {
        expect(mocks.push).toHaveBeenCalledWith('/tutorials/courses/series#lesson-alice/project-b')
        expect(mocks.tutorial.endCurrentLesson).toHaveBeenCalledOnce()
      }
    },
    {
      name: 'switch',
      leavesPage: true,
      trigger: (wrapper: ReturnType<typeof mountPanel>) => wrapper.findAll('li')[0].trigger('click'),
      done: () =>
        expect(mocks.tutorial.startLesson).toHaveBeenCalledWith({
          owner: 'alice',
          name: 'project-a',
          courseID: 'series'
        })
    },
    {
      name: 'restart',
      leavesPage: true,
      trigger: (wrapper: ReturnType<typeof mountPanel>) => wrapper.get('[aria-current="step"] button').trigger('click'),
      done: () =>
        expect(mocks.tutorial.startLesson).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ owner: 'alice', name: 'project-b', courseID: 'series' })
        )
    }
  ]

  it.each(courseActions)(
    'runs $name without confirmation while the course is in its initial state, keeping editor edits guarded',
    async (action) => {
      mocks.tutorial.isCurrentLessonInInitialState.mockReturnValue(true)
      const wrapper = mountPanel()
      await flushPromises()
      await action.trigger(wrapper)
      await flushPromises()
      expect(mocks.confirm).not.toHaveBeenCalled()
      expect(mocks.editorCtx.state.editing.resetDirty).not.toHaveBeenCalled()
      action.done()
    }
  )

  it.each(courseActions)('asks before $name once the course has progress', async (action) => {
    mocks.confirm.mockResolvedValue(false)
    const wrapper = mountPanel()
    await flushPromises()
    await action.trigger(wrapper)
    await flushPromises()
    expect(mocks.confirm).toHaveBeenCalledOnce()
    expect(mocks.tutorial.endCurrentLesson).not.toHaveBeenCalled()
    expect(mocks.tutorial.startLesson).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
    expect(mocks.editorCtx.state.editing.resetDirty).not.toHaveBeenCalled()

    mocks.confirm.mockResolvedValue(true)
    await action.trigger(wrapper)
    await flushPromises()
    action.done()
    expect(mocks.editorCtx.state.editing.resetDirty).toHaveBeenCalledTimes(action.leavesPage ? 1 : 0)
  })

  it('keeps the course when leaving for its series page is blocked', async () => {
    mocks.tutorial.isCurrentLessonInInitialState.mockReturnValue(true)
    mocks.push.mockResolvedValue(new Error('blocked by the editor'))
    const wrapper = mountPanel()
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Back to series courses')!
      .trigger('click')
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledWith('/tutorials/courses/series#lesson-alice/project-b')
    expect(mocks.tutorial.endCurrentLesson).not.toHaveBeenCalled()
  })
})
