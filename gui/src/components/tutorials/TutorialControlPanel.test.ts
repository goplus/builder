import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CourseSeries } from '@/apis/course-series'
import type { Course } from '@/apis/course'
import { EditingMode } from '@/components/editor/common/editing'
import { CourseState } from './tutorial'
import TutorialControlPanel from './TutorialControlPanel.vue'
import TutorialStatusCourseRow from './TutorialStatusCourseRow.vue'

const mocks = vi.hoisted(() => ({
  tutorial: {} as any,
  courses: {} as any,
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
  getCourseSeriesPageRoute: (id: string, courseID: string) => `/course-series/${id}#course-${courseID}`,
  getCourseManagementRoute: (id: string) => `/course-management/${id}`,
  getCourseEditorRoute: (id: string, courseID: string) => `/course-editor/${id}/${courseID}/edit`
}))
vi.mock('@/stores/course-series', () => ({
  useSeriesWithCourses: (source: () => string | null) => {
    mocks.seriesSource = source
    return {
      data: computed(() => ({ series: mocks.series.data.value, courses: mocks.courses.data.value ?? [] })),
      isLoading: computed(() => mocks.series.isLoading.value || mocks.courses.isLoading.value),
      error: computed(() => mocks.series.error.value ?? mocks.courses.error.value),
      refetch: vi.fn()
    }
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

function makeCourse(id: string): Course {
  return {
    id,
    title: `Course ${id}`,
    owner: 'alice',
    kind: 'guided',
    thumbnail: '',
    createdAt: '',
    updatedAt: '',
    content: { entrypoint: `/editor/alice/${id}`, prompt: '' }
  }
}

function mountPanel(editingCourse: { id: string; seriesID: string } | null = null) {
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
    const courses = ['a', 'b', 'c'].map(makeCourse)
    mocks.courses = { data: ref(courses), isLoading: ref(false), error: ref(null) }
    mocks.series = {
      data: ref({
        id: 'series',
        owner: 'alice',
        kind: 'guided',
        title: 'Learning to code',
        thumbnail: '',
        description: '',
        courseIDs: ['a', 'b', 'c'],
        units: [
          { id: 'u1', title: 'Basics', courseIDs: ['a', 'b'] },
          { id: 'u2', title: 'Advanced', courseIDs: ['c'] }
        ],
        order: 0,
        createdAt: '',
        updatedAt: ''
      } satisfies CourseSeries),
      isLoading: ref(false),
      error: ref(null)
    }
    mocks.tutorial = reactive({
      currentCourse: { id: 'b', seriesID: 'series', kind: 'guided', state: CourseState.InProgress },
      startCourse: vi.fn(),
      endCurrentCourse: vi.fn(),
      isCurrentCourseInInitialState: vi.fn().mockReturnValue(false)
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

    mocks.series.data.value = { ...mocks.series.data.value, title: 'Renamed series' }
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
    expect(mocks.tutorial.startCourse).toHaveBeenCalledWith('series', 'b')
  })

  it('follows the current series and accepts the course being cleared before unmount', async () => {
    mountPanel()
    await flushPromises()
    const source = mocks.seriesSource!
    expect(source()).toBe('series')
    mocks.tutorial.currentCourse = {
      ...mocks.tutorial.currentCourse,
      seriesID: 'other-series'
    }
    expect(source()).toBe('other-series')
    mocks.tutorial.currentCourse = null
    expect(source()).toBeNull()
    await flushPromises()
  })

  it('switches across units and highlights the newly active course on reopening', async () => {
    let wrapper = mountPanel()
    await wrapper.findAll('li')[2].trigger('click')
    await flushPromises()
    expect(mocks.tutorial.startCourse).toHaveBeenCalledWith('series', 'c')
    expect(mocks.setVisible).toHaveBeenCalledWith(false)
    mocks.tutorial.currentCourse = { ...mocks.tutorial.currentCourse, id: 'c', state: CourseState.Completed }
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
    expect(mocks.tutorial.startCourse).toHaveBeenCalledWith('series', 'a')
  })

  it('follows the latest units and series order without changing the active session', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    const session = mocks.tutorial.currentCourse
    mocks.series.data.value = {
      ...mocks.series.data.value,
      courseIDs: ['c', 'a', 'b'],
      units: [
        { id: 'u2', title: 'Advanced revised', courseIDs: ['c', 'a'] },
        { id: 'u1', title: 'Basics revised', courseIDs: ['b'] }
      ]
    }
    mocks.courses.data.value = ['c', 'a', 'b'].map(makeCourse)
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
    expect(mocks.tutorial.currentCourse).toBe(session)
    expect(wrapper.get('[aria-current="step"]').text()).toContain('Course b')
    expect(mocks.tutorial.startCourse).not.toHaveBeenCalled()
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
      expect(mocks.tutorial.endCurrentCourse).toHaveBeenCalledExactlyOnceWith()
      if (action === 'Back to series courses') {
        expect(mocks.push).toHaveBeenCalledWith('/course-series/series#course-b')
      }
    }
  )

  it('keeps a series without units as one course list', () => {
    mocks.series.data.value = { ...mocks.series.data.value, units: [] }
    const wrapper = mountPanel()
    expect(wrapper.findAll('ul')).toHaveLength(1)
    expect(wrapper.findAllComponents(TutorialStatusCourseRow).map((row) => row.props('course').id)).toEqual([
      'a',
      'b',
      'c'
    ])
  })

  it('locates the edited course independently of the learner session and omits learning actions', async () => {
    const wrapper = mountPanel({ id: 'c', seriesID: 'author-series' })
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
    expect(mocks.tutorial.currentCourse.id).toBe('b')
  })

  it('switches between editors through the router and leaves unsaved confirmation to its guard', async () => {
    const wrapper = mountPanel({ id: 'a', seriesID: 'series' })
    await wrapper.get('[aria-current="page"]').trigger('click')
    expect(mocks.push).not.toHaveBeenCalled()
    await wrapper.findAll('li')[2].trigger('click')
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/course-editor/series/c/edit')
    expect(mocks.setVisible).toHaveBeenCalledWith(false)
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.tutorial.startCourse).not.toHaveBeenCalled()
    expect(mocks.tutorial.endCurrentCourse).not.toHaveBeenCalled()
  })

  it('scrolls to the edited lesson at the end of a 72-course series', async () => {
    const courseIDs = Array.from({ length: 72 }, (_, index) => String(index + 1))
    mocks.series.data.value = {
      ...mocks.series.data.value,
      courseIDs,
      units: Array.from({ length: 6 }, (_, index) => ({
        id: `unit-${index + 1}`,
        title: `Unit ${index + 1}`,
        courseIDs: courseIDs.slice(index * 12, (index + 1) * 12)
      }))
    }
    mocks.courses.data.value = courseIDs.map(makeCourse)
    mocks.tutorial.currentCourse = null
    const wrapper = mountPanel({ id: '72', seriesID: 'series' })
    await flushPromises()
    expect(wrapper.findAll('li')).toHaveLength(72)
    expect(wrapper.findAll('h3')).toHaveLength(6)
    expect(mocks.scrollIntoView.mock.contexts.at(-1)).toBe(wrapper.get('[aria-current="page"]').element)
  })

  it.each(['Enter', ' '])('selects a course with the %j key through the parent panel', async (key) => {
    const wrapper = mountPanel({ id: 'b', seriesID: 'series' })
    const row = wrapper.findAll('li')[2]
    expect(row.attributes('role')).toBe('button')
    expect(row.attributes('tabindex')).toBe('0')
    await row.trigger('keydown', { key })
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/course-editor/series/c/edit')
    expect(mocks.tutorial.startCourse).not.toHaveBeenCalled()
  })

  it('returns authors to series management', async () => {
    const wrapper = mountPanel({ id: 'b', seriesID: 'series' })
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Back to series courses')!
      .trigger('click')
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/course-management/series')
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.tutorial.endCurrentCourse).not.toHaveBeenCalled()
  })

  it('includes session-local copies in the author course switcher without requesting server data', async () => {
    const copy = makeCourse('demo-copy')
    const series: CourseSeries = {
      ...mocks.series.data.value,
      courseIDs: ['a', copy.id, 'b', 'c'],
      units: [
        { id: 'u1', title: 'Basics', courseIDs: ['a', copy.id, 'b'] },
        { id: 'u2', title: 'Advanced', courseIDs: ['c'] }
      ]
    }
    mocks.series.isLoading.value = true
    const wrapper = mountPanel({ id: copy.id, seriesID: series.id })
    await wrapper.setProps({ authoredSeries: { series, courses: ['a', copy.id, 'b', 'c'].map(makeCourse) } })
    await flushPromises()
    expect(mocks.seriesSource?.()).toBeNull()
    expect(wrapper.findAllComponents(TutorialStatusCourseRow).map((row) => row.props('course').id)).toEqual([
      'a',
      copy.id,
      'b',
      'c'
    ])
    expect(wrapper.get('[aria-current="page"]').text()).toContain(copy.title)
    await wrapper.findAll('li')[0].trigger('click')
    expect(mocks.push).toHaveBeenCalledWith('/course-editor/series/a/edit')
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
      done: () => expect(mocks.tutorial.endCurrentCourse).toHaveBeenCalledOnce()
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
        expect(mocks.push).toHaveBeenCalledWith('/course-series/series#course-b')
        expect(mocks.tutorial.endCurrentCourse).toHaveBeenCalledOnce()
      }
    },
    {
      name: 'switch',
      leavesPage: true,
      trigger: (wrapper: ReturnType<typeof mountPanel>) => wrapper.findAll('li')[0].trigger('click'),
      done: () => expect(mocks.tutorial.startCourse).toHaveBeenCalledWith('series', 'a')
    },
    {
      name: 'restart',
      leavesPage: true,
      trigger: (wrapper: ReturnType<typeof mountPanel>) => wrapper.get('[aria-current="step"] button').trigger('click'),
      done: () => expect(mocks.tutorial.startCourse).toHaveBeenCalledWith('series', 'b')
    }
  ]

  it.each(courseActions)(
    'runs $name without confirmation while the course is in its initial state, keeping editor edits guarded',
    async (action) => {
      mocks.tutorial.isCurrentCourseInInitialState.mockReturnValue(true)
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
    expect(mocks.tutorial.endCurrentCourse).not.toHaveBeenCalled()
    expect(mocks.tutorial.startCourse).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
    expect(mocks.editorCtx.state.editing.resetDirty).not.toHaveBeenCalled()

    mocks.confirm.mockResolvedValue(true)
    await action.trigger(wrapper)
    await flushPromises()
    action.done()
    expect(mocks.editorCtx.state.editing.resetDirty).toHaveBeenCalledTimes(action.leavesPage ? 1 : 0)
  })

  it('keeps the course when leaving for its series page is blocked', async () => {
    mocks.tutorial.isCurrentCourseInInitialState.mockReturnValue(true)
    mocks.push.mockResolvedValue(new Error('blocked by the editor'))
    const wrapper = mountPanel()
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Back to series courses')!
      .trigger('click')
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledWith('/course-series/series#course-b')
    expect(mocks.tutorial.endCurrentCourse).not.toHaveBeenCalled()
  })
})
