import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectIdentifier } from '@/utils/project-route'
import { ProjectType, type ProjectRecordData } from '@/apis/project'
import { makeProject } from '@/apis/project-test'
import type { CourseWithLessons } from '@/stores/course'
import { EditingMode } from '@/components/editor/common/editing'
import { LessonState, type LessonIdentifier } from './tutorial'
import TutorialControlPanel from './TutorialControlPanel.vue'
import TutorialStatusLessonRow from './TutorialStatusLessonRow.vue'

const mocks = vi.hoisted(() => ({
  tutorial: {} as any,
  course: {} as any,
  courseSource: null as (() => string | null) | null,
  confirm: vi.fn(),
  setVisible: vi.fn(),
  scrollIntoView: vi.fn(),
  push: vi.fn(),
  editorState: null as any
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ currentRoute: ref({ fullPath: '/editor/test' }), push: mocks.push }),
  isNavigationFailure: (value: unknown) => value instanceof Error
}))
vi.mock('@/apps/xbuilder/router', () => ({
  getCoursePageRoute: (id: string, lesson: ProjectIdentifier | null = null) =>
    lesson == null ? `/tutorials/courses/${id}` : `/tutorials/courses/${id}#lesson-${lesson.owner}/${lesson.name}`,
  getCourseManagementRoute: (id: string) => `/course-management/${id}`,
  getLessonEditorRoute: ({ owner, name, courseID }: LessonIdentifier) => ({
    path: `/editor/${owner}/${name}`,
    query: { course: courseID }
  })
}))
vi.mock('@/stores/course', () => ({
  useCourseWithLessons: (source: () => string | null) => {
    mocks.courseSource = source
    return mocks.course
  }
}))
vi.mock('./tutorial', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./tutorial')>()),
  useTutorial: () => mocks.tutorial
}))
vi.mock('@/components/editor/common/EditorStateProvider.vue', () => ({
  useOptionalEditorState: () => mocks.editorState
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

function makeLesson(id: string): ProjectRecordData {
  return { ...makeProject(`project-${id}`), id, displayName: `Lesson ${id}`, type: ProjectType.GuidedLesson }
}

function mountPanel(editingLesson: LessonIdentifier | null = null) {
  return mount(TutorialControlPanel, {
    props: { editingLesson },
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
    mocks.course = {
      data: ref({
        course: {
          id: 'course',
          owner: 'alice',
          kind: 'guided',
          title: 'Learning to code',
          thumbnail: '',
          description: '',
          lessons: ['alice/project-a', 'alice/project-b', 'alice/project-c'],
          units: [
            { id: 'u1', title: 'Basics', lessons: ['alice/project-a', 'alice/project-b'] },
            { id: 'u2', title: 'Advanced', lessons: ['alice/project-c'] }
          ],
          order: 0,
          createdAt: '',
          updatedAt: ''
        },
        lessons: ['a', 'b', 'c'].map(makeLesson)
      } satisfies CourseWithLessons),
      isLoading: ref(false),
      error: ref(null)
    }
    mocks.tutorial = reactive({
      currentLesson: {
        owner: 'alice',
        name: 'project-b',
        courseID: 'course',
        kind: 'guided',
        state: LessonState.InProgress
      },
      startLesson: vi.fn(),
      endCurrentLesson: vi.fn(),
      isCurrentLessonInInitialState: vi.fn().mockReturnValue(false)
    })
    mocks.editorState = { editing: { mode: EditingMode.EffectFree, resetDirty: vi.fn() } }
    mocks.confirm.mockResolvedValue(true)
    mocks.push.mockResolvedValue(undefined)
  })

  it('shows the course title in the heading and tooltip and updates both after renaming', async () => {
    const wrapper = mountPanel()
    const heading = wrapper.get('header span')
    expect(heading.text()).toBe('Learning to code')
    expect(heading.attributes('title')).toBe('Learning to code')

    mocks.course.data.value.course = {
      ...mocks.course.data.value.course,
      title: 'Renamed course'
    }
    await nextTick()
    expect(heading.text()).toBe('Renamed course')
    expect(heading.attributes('title')).toBe('Renamed course')
  })

  it('shows all units and lessons in order, retaining active state and restart', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    expect(wrapper.findAll('h3').map((heading) => heading.text())).toEqual(['Unit 1: Basics', 'Unit 2: Advanced'])
    expect(wrapper.findAll('ul').map((list) => list.findAll('li').length)).toEqual([2, 1])
    expect(
      wrapper.findAllComponents(TutorialStatusLessonRow).map((row) => [row.props('lesson').id, row.props('sequence')])
    ).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3]
    ])
    expect(wrapper.get('[aria-current="step"]').text()).toContain('Lesson b')
    expect(wrapper.get('[aria-current="step"]').text()).toContain('in progress')
    expect(mocks.scrollIntoView).toHaveBeenCalled()
    await wrapper.get('[aria-current="step"] button').trigger('click')
    await flushPromises()
    expect(mocks.tutorial.startLesson).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ owner: 'alice', name: 'project-b', courseID: 'course' })
    )
  })

  it('restarts the selected lesson when the current lesson changes during confirmation', async () => {
    mocks.confirm.mockImplementationOnce(async () => {
      mocks.tutorial.currentLesson = { ...mocks.tutorial.currentLesson, name: 'project-c' }
      return true
    })
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.get('[aria-current="step"] button').trigger('click')
    await flushPromises()
    expect(mocks.tutorial.startLesson).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ owner: 'alice', name: 'project-b', courseID: 'course' })
    )
  })

  it('follows the current course and accepts the course being cleared before unmount', async () => {
    mountPanel()
    await flushPromises()
    const source = mocks.courseSource!
    expect(source()).toBe('course')
    mocks.tutorial.currentLesson = {
      ...mocks.tutorial.currentLesson,
      courseID: 'other-course'
    }
    expect(source()).toBe('other-course')
    mocks.tutorial.currentLesson = null
    expect(source()).toBeNull()
    await flushPromises()
  })

  it('switches across units and highlights the newly active lesson on reopening', async () => {
    let wrapper = mountPanel()
    await wrapper.findAll('li')[2].trigger('click')
    await flushPromises()
    expect(mocks.tutorial.startLesson).toHaveBeenCalledWith({ owner: 'alice', name: 'project-c', courseID: 'course' })
    expect(mocks.setVisible).toHaveBeenCalledWith(false)
    mocks.tutorial.currentLesson = { ...mocks.tutorial.currentLesson, name: 'project-c', state: LessonState.Completed }
    wrapper.unmount()
    wrapper = mountPanel()
    await flushPromises()
    expect(wrapper.get('[aria-current="step"]').text()).toContain('Lesson c')
    expect(wrapper.get('[aria-current="step"]').text()).toContain('completed')
    expect(wrapper.findAll('li')).toHaveLength(3)
  })

  it('switches within the current unit after confirmation', async () => {
    const wrapper = mountPanel()
    await wrapper.findAll('li')[0].trigger('click')
    await flushPromises()
    expect(mocks.tutorial.startLesson).toHaveBeenCalledWith({ owner: 'alice', name: 'project-a', courseID: 'course' })
  })

  it('follows the latest units and lesson order without changing the active session', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    const session = mocks.tutorial.currentLesson
    mocks.course.data.value.course = {
      ...mocks.course.data.value.course,
      lessons: ['alice/project-c', 'alice/project-a', 'alice/project-b'],
      units: [
        { id: 'u2', title: 'Advanced revised', lessons: ['alice/project-c', 'alice/project-a'] },
        { id: 'u1', title: 'Basics revised', lessons: ['alice/project-b'] }
      ]
    }
    mocks.course.data.value.lessons = ['c', 'a', 'b'].map(makeLesson)
    await flushPromises()
    expect(wrapper.findAll('h3').map((heading) => heading.text())).toEqual([
      'Unit 1: Advanced revised',
      'Unit 2: Basics revised'
    ])
    expect(
      wrapper.findAllComponents(TutorialStatusLessonRow).map((row) => [row.props('lesson').id, row.props('sequence')])
    ).toEqual([
      ['c', 1],
      ['a', 2],
      ['b', 3]
    ])
    expect(mocks.tutorial.currentLesson).toBe(session)
    expect(wrapper.get('[aria-current="step"]').text()).toContain('Lesson b')
    expect(mocks.tutorial.startLesson).not.toHaveBeenCalled()
  })

  it.each(['Exit lesson', 'Back to course'])(
    '%s does not need course metadata or an editor to end the lesson',
    async (action) => {
      mocks.editorState = null
      mocks.course.data.value = null
      mocks.course.isLoading.value = true
      const wrapper = mountPanel()
      const button = wrapper.findAll('button').find((button) => button.text() === action)!
      await button.trigger('click')
      await flushPromises()
      expect(mocks.tutorial.endCurrentLesson).toHaveBeenCalledExactlyOnceWith()
      if (action === 'Back to course') {
        expect(mocks.push).toHaveBeenCalledWith('/tutorials/courses/course#lesson-alice/project-b')
      }
    }
  )

  it('keeps a course without units as one lesson list', () => {
    mocks.course.data.value.course = { ...mocks.course.data.value.course, units: [] }
    const wrapper = mountPanel()
    expect(wrapper.findAll('ul')).toHaveLength(1)
    expect(wrapper.findAllComponents(TutorialStatusLessonRow).map((row) => row.props('lesson').id)).toEqual([
      'a',
      'b',
      'c'
    ])
  })

  it('locates the edited lesson independently of the learner session and omits learning actions', async () => {
    const wrapper = mountPanel({ owner: 'alice', name: 'project-c', courseID: 'author-course' })
    await flushPromises()
    expect(mocks.courseSource!()).toBe('author-course')
    expect(wrapper.get('[aria-current="page"]').text()).toContain('Lesson c')
    expect(wrapper.findAll('li')).toHaveLength(3)
    expect(wrapper.findAll('h3').map((heading) => heading.text())).toEqual(['Unit 1: Basics', 'Unit 2: Advanced'])
    expect(wrapper.text()).not.toContain('Exit lesson')
    expect(wrapper.text()).not.toContain('Restart lesson')
    expect(wrapper.get('[aria-current="page"]').text()).toContain('editing')
    expect(wrapper.findAllComponents(TutorialStatusLessonRow).every((row) => row.props('editing'))).toBe(true)
    expect(wrapper.findAll('li').filter((row) => row.text().includes('editing'))).toHaveLength(1)
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('in progress')
    expect(mocks.scrollIntoView).toHaveBeenCalled()
    expect(mocks.tutorial.currentLesson.name).toBe('project-b')
  })

  it('switches between editors through the router and leaves unsaved confirmation to its guard', async () => {
    const wrapper = mountPanel({ owner: 'alice', name: 'project-a', courseID: 'course' })
    await wrapper.get('[aria-current="page"]').trigger('click')
    expect(mocks.push).not.toHaveBeenCalled()
    await wrapper.findAll('li')[2].trigger('click')
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith({ path: '/editor/alice/project-c', query: { course: 'course' } })
    expect(mocks.setVisible).toHaveBeenCalledWith(false)
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.tutorial.startLesson).not.toHaveBeenCalled()
    expect(mocks.tutorial.endCurrentLesson).not.toHaveBeenCalled()
  })

  it('scrolls to the edited lesson at the end of a 72-lesson course', async () => {
    const lessonIDs = Array.from({ length: 72 }, (_, index) => String(index + 1))
    mocks.course.data.value.course = {
      ...mocks.course.data.value.course,
      lessons: lessonIDs.map((id) => `alice/project-${id}`),
      units: Array.from({ length: 6 }, (_, index) => ({
        id: `unit-${index + 1}`,
        title: `Unit ${index + 1}`,
        lessons: lessonIDs.slice(index * 12, (index + 1) * 12).map((id) => `alice/project-${id}`)
      }))
    }
    mocks.course.data.value.lessons = lessonIDs.map(makeLesson)
    mocks.tutorial.currentLesson = null
    const wrapper = mountPanel({ owner: 'alice', name: 'project-72', courseID: 'course' })
    await flushPromises()
    expect(wrapper.findAll('li')).toHaveLength(72)
    expect(wrapper.findAll('h3')).toHaveLength(6)
    expect(mocks.scrollIntoView.mock.contexts.at(-1)).toBe(wrapper.get('[aria-current="page"]').element)
  })

  it.each(['Enter', ' '])('selects a lesson with the %j key through the parent panel', async (key) => {
    const wrapper = mountPanel({ owner: 'alice', name: 'project-b', courseID: 'course' })
    const row = wrapper.findAll('li')[2]
    expect(row.attributes('role')).toBe('button')
    expect(row.attributes('tabindex')).toBe('0')
    await row.trigger('keydown', { key })
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith({ path: '/editor/alice/project-c', query: { course: 'course' } })
    expect(mocks.tutorial.startLesson).not.toHaveBeenCalled()
  })

  it('returns authors to course management', async () => {
    const wrapper = mountPanel({ owner: 'alice', name: 'project-b', courseID: 'course' })
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Back to course')!
      .trigger('click')
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/course-management/course')
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.tutorial.endCurrentLesson).not.toHaveBeenCalled()
  })

  const lessonActions = [
    {
      name: 'exit',
      leavesPage: false,
      trigger: (wrapper: ReturnType<typeof mountPanel>) =>
        wrapper
          .findAll('button')
          .find((button) => button.text() === 'Exit lesson')!
          .trigger('click'),
      done: () => expect(mocks.tutorial.endCurrentLesson).toHaveBeenCalledOnce()
    },
    {
      name: 'return to course',
      leavesPage: true,
      trigger: (wrapper: ReturnType<typeof mountPanel>) =>
        wrapper
          .findAll('button')
          .find((button) => button.text() === 'Back to course')!
          .trigger('click'),
      done: () => {
        expect(mocks.push).toHaveBeenCalledWith('/tutorials/courses/course#lesson-alice/project-b')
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
          courseID: 'course'
        })
    },
    {
      name: 'restart',
      leavesPage: true,
      trigger: (wrapper: ReturnType<typeof mountPanel>) => wrapper.get('[aria-current="step"] button').trigger('click'),
      done: () =>
        expect(mocks.tutorial.startLesson).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ owner: 'alice', name: 'project-b', courseID: 'course' })
        )
    }
  ]

  it.each(lessonActions)(
    'runs $name without confirmation while the lesson is in its initial state, keeping editor edits guarded',
    async (action) => {
      mocks.tutorial.isCurrentLessonInInitialState.mockReturnValue(true)
      const wrapper = mountPanel()
      await flushPromises()
      await action.trigger(wrapper)
      await flushPromises()
      expect(mocks.confirm).not.toHaveBeenCalled()
      expect(mocks.editorState.editing.resetDirty).not.toHaveBeenCalled()
      action.done()
    }
  )

  it.each(lessonActions)('asks before $name once the lesson has progress', async (action) => {
    mocks.confirm.mockResolvedValue(false)
    const wrapper = mountPanel()
    await flushPromises()
    await action.trigger(wrapper)
    await flushPromises()
    expect(mocks.confirm).toHaveBeenCalledOnce()
    expect(mocks.tutorial.endCurrentLesson).not.toHaveBeenCalled()
    expect(mocks.tutorial.startLesson).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
    expect(mocks.editorState.editing.resetDirty).not.toHaveBeenCalled()

    mocks.confirm.mockResolvedValue(true)
    await action.trigger(wrapper)
    await flushPromises()
    action.done()
    expect(mocks.editorState.editing.resetDirty).toHaveBeenCalledTimes(action.leavesPage ? 1 : 0)
  })

  it('keeps the lesson when leaving for its course page is blocked', async () => {
    mocks.tutorial.isCurrentLessonInInitialState.mockReturnValue(true)
    mocks.push.mockResolvedValue(new Error('blocked by the editor'))
    const wrapper = mountPanel()
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Back to course')!
      .trigger('click')
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledWith('/tutorials/courses/course#lesson-alice/project-b')
    expect(mocks.tutorial.endCurrentLesson).not.toHaveBeenCalled()
  })
})
