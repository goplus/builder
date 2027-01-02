import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { onTestFinished, describe, expect, it, vi } from 'vitest'
import Sortable from 'sortablejs'
import type { QueryClient } from '@tanstack/vue-query'
import { isNavigationFailure } from 'vue-router'
import { FS } from '@/models/common/fs'
// Register page-test mocks before loading modules that use them.
import { setupPageTests, mountPages, makeProject, signIn } from '@/apps/xbuilder/pages/test'
import { OAuthFlow } from '@/utils/oauth'
import * as projectApis from '@/apis/project'
import * as courseApis from '@/apis/course'
import type { Course, CourseUnit, UpdateCourseParams } from '@/apis/course'
import * as cloud from '@/models/common/cloud/file'
import { toConfig } from '@/models/common/file'
import { GameProject } from '@/models/game/project'
import { defaultCourseThumbnail } from '@/components/project/common/default-course-thumbnail'
import * as defaultProject from '@/components/project/game/default-project'
import ThumbnailUploader from '@/components/course/management/ThumbnailUploader.vue'
import LessonCreateModal from '@/components/course/management/LessonCreateModal.vue'
import CourseDrawer from '@/components/course/management/CourseDrawer.vue'

// These tests verify which editor URL management opens; the editor itself has its own route tests.
vi.mock('../project/editor.vue', () => ({ default: { template: '<main />' } }))

function makeLesson(id: string, displayName: string): projectApis.ProjectRecordData {
  return {
    ...makeProject(id),
    id,
    owner: 'alice',
    type: projectApis.ProjectType.GuidedLesson,
    name: id,
    displayName,
    thumbnail: 'data:image/png;base64,',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  }
}

/** A course in `units`, two by default, whose writes are answered when the test says. */
function serveCourse(
  units: CourseUnit[] = [
    { id: 'basics', title: 'Basics', lessons: ['alice/first-flight'] },
    { id: 'arrival', title: 'Arrival', lessons: ['alice/landing'] }
  ]
) {
  let course: Course = {
    id: 'space',
    owner: 'alice',
    kind: 'guided',
    title: 'Space adventures',
    description: '',
    thumbnail: '',
    lessons: units.length === 0 ? ['alice/first-flight', 'alice/landing'] : units.flatMap((unit) => unit.lessons),
    units,
    order: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  }
  const lessons = [
    makeLesson('first-flight', 'First flight'),
    makeLesson('landing', 'Landing'),
    makeLesson('new-project-id', 'New lesson'),
    makeLesson('splashdown', 'Splashdown')
  ]
  vi.mocked(projectApis.isProjectNameTaken).mockResolvedValue(false)
  vi.mocked(courseApis.getCourse).mockImplementation(async () => course)
  vi.mocked(courseApis.listAllCourseLessons).mockImplementation(async () =>
    course.lessons.map((fullName) => lessons.find((lesson) => `${lesson.owner}/${lesson.name}` === fullName)!)
  )
  const writes: Array<{ params: UpdateCourseParams; answer: (ok?: boolean) => Promise<void> }> = []
  vi.mocked(courseApis.updateCourse).mockImplementation(
    (_id, params) =>
      new Promise((resolve, reject) => {
        writes.push({
          params,
          async answer(ok = true) {
            if (!ok) reject(new Error('write failed'))
            else {
              const units = params.units ?? course.units
              const lessonFullNames = params.lessons ?? course.lessons
              if (units.length > 0 && units.flatMap((unit) => unit.lessons).join() !== lessonFullNames.join()) {
                reject(new Error('units do not match lessons'))
              } else {
                course = { ...course, units, lessons: lessonFullNames }
                resolve(course)
              }
            }
            await flushPromises()
          }
        })
      })
  )
  return {
    lessons,
    writes,
    setCourse: (changes: Partial<Course>) => {
      course = { ...course, ...changes }
    }
  }
}

function findByText<E extends Element = HTMLElement>(selector: string, text: string) {
  return [...document.body.querySelectorAll<E>(selector)].find((element) => element.textContent?.trim() === text)
}

function getByText<E extends Element = HTMLElement>(selector: string, text: string) {
  const element = findByText<E>(selector, text)
  if (element == null) throw new Error(`No ${selector} reads "${text}"`)
  return element
}

function getInput(label: string) {
  const labelID = getByText('div[id]', label).id
  return new DOMWrapper(document.querySelector<HTMLInputElement>(`input[aria-labelledby="${labelID}"]`)!)
}

function getUnitHeader(title: string) {
  return getByText('h3', title).closest('li')!
}

async function click(element: Element) {
  ;(element as HTMLElement).click()
  await flushPromises()
}

async function openUnitMenu(title: string) {
  const buttons = getUnitHeader(title).querySelectorAll('button')
  await click(buttons[buttons.length - 1])
}

/** Hold a thumbnail response until its course card has left the page. */
function delayThumbnail(thumbnail: string) {
  let finish!: () => void
  const previewUrl = new Promise<string>((resolve) => {
    finish = () => resolve('data:image/jpeg;base64,AA==')
  })
  const resolveUrl = cloud.cloudFileHelpers.universalUrlToWebUrl.bind(cloud.cloudFileHelpers)
  vi.spyOn(cloud.cloudFileHelpers, 'universalUrlToWebUrl').mockImplementation((url) =>
    url === thumbnail ? previewUrl : resolveUrl(url)
  )
  return finish
}

async function mountCoursePage() {
  await signIn({ canManageCourses: true })
  const mounted = await mountPages('/course-management/space')
  await vi.waitFor(() => expect(findByText('h3', 'Arrival')).toBeDefined())
  return mounted
}

describe('course management course page', () => {
  setupPageTests()

  it('shares the course and its ordered projects between the gallery and management', async () => {
    serveCourse()
    vi.mocked(courseApis.listAllCourseLessons).mockResolvedValue([
      makeLesson('first-flight', 'First flight'),
      { ...makeLesson('landing', 'Landing'), visibility: projectApis.Visibility.Private }
    ])
    await signIn({ canManageCourses: true })
    const { router, wrapper } = await mountPages('/tutorials/courses/space')
    await vi.waitFor(() => expect(findByText('h3', 'Basics')).toBeDefined())
    expect(wrapper.find('[role="img"][aria-label="Public"]').exists()).toBe(false)
    expect(wrapper.find('[role="img"][aria-label="Private"]').exists()).toBe(false)
    expect(courseApis.getCourse).toHaveBeenCalledOnce()
    await router.push('/course-management/space')
    await vi.waitFor(() => expect(findByText('h3', 'Arrival')).toBeDefined())
    expect(
      wrapper
        .get('[aria-label^="Lesson item"][aria-label*="First flight"]')
        .find('[role="img"][aria-label="Public"]')
        .exists()
    ).toBe(true)
    expect(
      wrapper
        .get('[aria-label^="Lesson item"][aria-label*="Landing"]')
        .find('[role="img"][aria-label="Private"]')
        .exists()
    ).toBe(true)
    expect(courseApis.getCourse).toHaveBeenCalledOnce()
    expect(courseApis.listAllCourseLessons).toHaveBeenCalledOnce()
  })

  it('keeps local edits independent of shared cache updates', async () => {
    const { writes, setCourse } = serveCourse()
    const { wrapper } = await mountCoursePage()
    const queryClient = wrapper.vm.$.appContext.provides.VUE_QUERY_CLIENT as QueryClient
    const course = await courseApis.getCourse('space')
    const key = { courseID: 'space', username: 'alice' }
    queryClient.setQueryData(['course-lessons', key], [makeLesson('splashdown', 'Splashdown')])
    queryClient.setQueryData(['course', key], {
      ...course,
      title: 'Shared cache update',
      lessons: ['alice/splashdown'],
      units: [{ id: 'other', title: 'Other unit', lessons: ['alice/splashdown'] }]
    })
    await flushPromises()
    expect(getByText('h1', 'Space adventures')).toBeDefined()
    expect(getByText('h3', 'Basics')).toBeDefined()
    expect(findByText('h3', 'Other unit')).toBeUndefined()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await writes[0].answer()
    expect(writes[0].params.lessons).toEqual(['alice/landing', 'alice/first-flight'])
    expect(getByText('h3', 'Arrival')).toBeDefined()

    await click(getByText('button', 'Edit course'))
    await vi.waitFor(() => expect(wrapper.findComponent(CourseDrawer).exists()).toBe(true))
    setCourse({ title: 'Local title' })
    wrapper.findComponent(CourseDrawer).vm.$emit('resolved', { ...course, title: 'Local title', ...writes[0].params })
    await flushPromises()
    expect(getByText('h1', 'Local title')).toBeDefined()
  })

  it('checks a prefilled name against all owner projects on submit and reuses the project on retry', async () => {
    const { writes } = serveCourse()
    vi.mocked(projectApis.isProjectNameTaken).mockImplementation(async (_, name) => name === 'first-flight2')
    vi.mocked(projectApis.addProject).mockResolvedValue(makeLesson('splashdown', 'First flight2'))
    const { wrapper } = await mountCoursePage()
    const item = document.querySelector('[aria-label^="Lesson item"]')!
    await click(item.querySelector('.corner-menu')!)
    await click(getByText('.ui-menu-item', 'Duplicate...'))
    await vi.waitFor(() => expect(wrapper.findComponent(LessonCreateModal).exists()).toBe(true))
    expect(projectApis.isProjectNameTaken).not.toHaveBeenCalled()
    await click(getByText('button', 'Create'))
    expect(projectApis.isProjectNameTaken).toHaveBeenCalledWith('alice', 'first-flight2')
    expect(document.body.textContent).toContain('Project first-flight2 already exists')
    expect(projectApis.addProject).not.toHaveBeenCalled()

    await getInput('Project name').setValue('splashdown')
    await click(getByText('button', 'Create'))
    await vi.waitFor(() => expect(writes).toHaveLength(1))
    await writes[0].answer(false)
    expect(getInput('Project name').element.disabled).toBe(true)
    expect(getInput('Title').element.disabled).toBe(true)
    expect(wrapper.getComponent(ThumbnailUploader).props('disabled')).toBe(true)
    expect(getByText<HTMLButtonElement>('button', 'Cancel').disabled).toBe(false)
    vi.mocked(projectApis.isProjectNameTaken).mockResolvedValue(true)
    await click(getByText('button', 'Retry'))
    await vi.waitFor(() => expect(writes).toHaveLength(2))
    expect(projectApis.addProject).toHaveBeenCalledTimes(1)
    await writes[1].answer()
  })

  it('duplicates the listed lesson with available names and keeps its empty cover', async () => {
    const { lessons, writes } = serveCourse()
    const source = lessons[0]
    source.thumbnail = ''
    source.files = { 'prompt.md': 'data:text/plain,hello' }
    lessons[1].displayName = 'First flight2'
    vi.mocked(projectApis.addProject).mockResolvedValue(makeLesson('splashdown', 'First flight3'))
    const { wrapper } = await mountCoursePage()
    const item = document.querySelector('[aria-label^="Lesson item"]')!
    await click(item.querySelector('.corner-menu')!)
    await click(getByText('.ui-menu-item', 'Duplicate...'))
    await vi.waitFor(() => expect(wrapper.findComponent(LessonCreateModal).exists()).toBe(true))
    expect(getInput('Project name').element.value).toBe('first-flight2')
    expect(getInput('Title').element.value).toBe('First flight3')
    expect(wrapper.getComponent(ThumbnailUploader).props('thumbnail')).toBeNull()
    await getInput('Project name').setValue('splashdown')
    await click(getByText('button', 'Create'))
    await vi.waitFor(() => expect(writes).toHaveLength(1))
    expect(projectApis.addProject).toHaveBeenCalledWith({
      type: source.type,
      name: 'splashdown',
      displayName: 'First flight3',
      visibility: projectApis.Visibility.Private,
      files: source.files,
      thumbnail: '',
      description: source.description,
      instructions: source.instructions,
      extraSettings: source.extraSettings
    })
    await writes[0].answer()
  })

  it.each([
    ['guided', 'default'],
    ['playground', 'default'],
    ['guided', 'custom'],
    ['playground', 'custom']
  ] as const)(
    'creates a private %s project with the %s thumbnail in the selected unit and opens its editor',
    async (kind, thumbnail) => {
      const { setCourse, writes } = serveCourse()
      setCourse({ kind })
      const type = kind === 'guided' ? projectApis.ProjectType.GuidedLesson : projectApis.ProjectType.PlaygroundLesson
      const saveFiles = vi.spyOn(cloud, 'saveFiles').mockImplementation(async (files) => ({
        fileCollection: Object.fromEntries(Object.keys(files).map((path) => [path, 'data:text/plain,saved'])),
        fileCollectionHash: 'hash'
      }))
      vi.spyOn(defaultProject, 'createDefaultProject').mockImplementation(async () => new GameProject(new FS()))
      vi.mocked(projectApis.addProject).mockResolvedValue({ ...makeProject('splashdown'), type, id: 'new-project-id' })
      vi.spyOn(defaultCourseThumbnail, 'arrayBuffer').mockResolvedValue(new Uint8Array([1, 2, 3]).buffer)
      const { wrapper, router } = await mountCoursePage()
      await click(getUnitHeader('Basics').querySelector('button')!)
      await vi.waitFor(() => expect(wrapper.findComponent(LessonCreateModal).exists()).toBe(true))
      const modal = wrapper.getComponent(LessonCreateModal)
      await getInput('Project name').setValue('splashdown')
      await getInput('Title').setValue('Splashdown')
      expect(findByText('div[id]', 'Entrypoint')).toBeUndefined()
      const input = modal.getComponent(ThumbnailUploader)
      const previewUrl = () => input.get('img').attributes('src')
      await vi.waitFor(() => expect(previewUrl()).toMatch(/^blob:/))
      const defaultPreview = previewUrl()
      const savedUrl = 'kodo://test/cover.jpeg'
      const saveFile = vi.spyOn(cloud, 'saveFile').mockResolvedValue(savedUrl)
      if (thumbnail === 'custom') {
        vi.spyOn(cloud, 'selectFileWithUploadLimit').mockResolvedValue(new File(['custom cover'], 'upload.jpeg'))
        await click(input.element)
        await vi.waitFor(() => {
          expect(previewUrl()).toMatch(/^blob:/)
          expect(previewUrl()).not.toBe(defaultPreview)
        })
      }
      expect(saveFile).not.toHaveBeenCalled()
      await click(getByText('button', 'Create'))
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      expect(projectApis.isProjectNameTaken).toHaveBeenCalledWith('alice', 'splashdown')
      expect(projectApis.addProject).toHaveBeenCalledWith({
        type,
        name: 'splashdown',
        displayName: 'Splashdown',
        visibility: projectApis.Visibility.Private,
        files: expect.objectContaining(
          kind === 'guided'
            ? { 'index.json': expect.any(String), 'prompt.md': expect.any(String) }
            : {
                'index.json': expect.any(String),
                'main_lesson.gox': expect.any(String),
                'project/assets/index.json': expect.any(String)
              }
        ),
        thumbnail: savedUrl
      })
      expect(saveFile).toHaveBeenCalledExactlyOnceWith(
        thumbnail === 'default' ? defaultCourseThumbnail : expect.objectContaining({ name: 'upload.jpeg' })
      )
      if (kind === 'guided')
        expect(await toConfig(saveFiles.mock.calls[0][0]['index.json']!)).toEqual({
          entrypoint: '/'
        })
      expect(writes[0].params.units?.[0].lessons).toEqual(['alice/first-flight', 'alice/splashdown'])
      await writes[0].answer()
      await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/editor/alice/splashdown?course=space'))
      await flushPromises()
    }
  )

  it('closes changed course and lesson forms on Cancel', async () => {
    const { writes } = serveCourse()
    vi.spyOn(defaultCourseThumbnail, 'arrayBuffer').mockResolvedValue(new ArrayBuffer(0))
    const { wrapper } = await mountCoursePage()

    await click(getByText('button', 'Edit course'))
    await vi.waitFor(() => expect(wrapper.findComponent(CourseDrawer).exists()).toBe(true))
    await getInput('Title').setValue('Edited course title')
    await click(getByText('button', 'Cancel'))
    await vi.waitFor(() => expect(wrapper.findComponent(CourseDrawer).exists()).toBe(false))

    await click(getUnitHeader('Basics').querySelector('button')!)
    await vi.waitFor(() => expect(wrapper.findComponent(LessonCreateModal).exists()).toBe(true))
    await getInput('Title').setValue('Unsaved course title')
    await click(getByText('button', 'Cancel'))
    await vi.waitFor(() => expect(wrapper.findComponent(LessonCreateModal).exists()).toBe(false))

    expect(writes).toHaveLength(0)
    expect(projectApis.addProject).not.toHaveBeenCalled()
  })

  it('uploads a selected course thumbnail only when saving the course', async () => {
    const { setCourse, writes } = serveCourse()
    setCourse({ thumbnail: 'data:image/jpeg;base64,AQ==' })
    const { wrapper } = await mountCoursePage()
    const thumbnail = 'kodo://test/course.jpeg'
    const saveFile = vi.spyOn(cloud, 'saveFile').mockResolvedValue(thumbnail)
    vi.spyOn(cloud, 'selectFileWithUploadLimit').mockResolvedValue(new File(['new cover'], 'course.jpeg'))

    await click(getByText('button', 'Edit course'))
    const input = wrapper.getComponent(CourseDrawer).getComponent(ThumbnailUploader)
    const previewUrl = () => input.get('img').attributes('src')
    await vi.waitFor(() => expect(previewUrl()).toMatch(/^blob:/))
    const initialPreview = previewUrl()
    await click(input.element)
    await vi.waitFor(() => {
      expect(previewUrl()).toMatch(/^blob:/)
      expect(previewUrl()).not.toBe(initialPreview)
    })
    expect(saveFile).not.toHaveBeenCalled()
    expect(writes).toHaveLength(0)

    await click(getByText('button', 'Save'))
    await vi.waitFor(() => expect(writes).toHaveLength(1))
    expect(saveFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'course.jpeg' }))
    expect(writes[0].params.thumbnail).toBe(thumbnail)
    await writes[0].answer()
  })

  it('opens an existing project in its lesson editor while course thumbnails are still loading', async () => {
    serveCourse()
    const thumbnail = makeLesson('first-flight', 'First flight').thumbnail
    const finish = delayThumbnail(thumbnail)
    const { router } = await mountCoursePage()
    expect(cloud.cloudFileHelpers.universalUrlToWebUrl).toHaveBeenCalledWith(thumbnail)
    await click(document.querySelector('[aria-label^="Lesson item"]')!)
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/editor/alice/first-flight?course=space'))
    finish()
    await flushPromises()
  })

  it('deletes the project by its owner and name and reloads the course', async () => {
    const { setCourse } = serveCourse()
    vi.mocked(projectApis.deleteProject).mockImplementation(async () => {
      setCourse({
        lessons: ['alice/landing'],
        units: [{ id: 'arrival', title: 'Arrival', lessons: ['alice/landing'] }]
      })
    })
    await mountCoursePage()
    const item = document.querySelector('[aria-label^="Lesson item"]')!
    await click(item.querySelector('.corner-menu')!)
    await click(getByText('.ui-menu-item', 'Delete'))
    await click(getByText('button', 'Delete'))
    await vi.waitFor(() => expect(document.body.textContent).toContain('Lessons (1)'))
    expect(projectApis.deleteProject).toHaveBeenCalledWith('alice', 'first-flight')
    expect(document.body.textContent).not.toContain('First flight')
  })

  it('deletes the unit asked about when an edit fails while deleting it is being confirmed', async () => {
    const { writes } = serveCourse()
    await mountCoursePage()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Delete unit'))
    await vi.waitFor(() => expect(document.body.textContent).toContain('will join the next unit'))
    // "Arrival" is back after "Basics", whose place it took; its course still joins "Basics", now the unit before it.
    await writes[0].answer(false)
    await click(getByText('button', 'Delete'))

    await vi.waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].params.units).toEqual([
      { id: 'basics', title: 'Basics', lessons: ['alice/first-flight', 'alice/landing'] }
    ])
  })

  it('does not merge a deleted unit into another unit than the one asked about, as an edit failing may make it', async () => {
    const { writes } = serveCourse([
      { id: 'basics', title: 'Basics', lessons: ['alice/first-flight'] },
      { id: 'arrival', title: 'Arrival', lessons: ['alice/landing'] },
      { id: 'homecoming', title: 'Homecoming', lessons: ['alice/splashdown'] }
    ])
    await mountCoursePage()

    await openUnitMenu('Homecoming')
    await click(getByText('.ui-menu-item', 'Move up'))
    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Delete unit'))
    await vi.waitFor(() => expect(document.body.textContent).toContain('will join the unit before'))
    // The units are back in their order, and the unit before "Arrival" is now "Basics", not "Homecoming".
    await writes[0].answer(false)
    await click(getByText('button', 'Delete'))

    await vi.waitFor(() => expect(document.body.textContent).toContain('the units have changed, please try again'))
    expect(writes).toHaveLength(1)
    expect(getByText('h3', 'Arrival')).toBeDefined()
  })

  it('writes the lessons in the course with its units', async () => {
    const { writes } = serveCourse()
    await mountCoursePage()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await writes[0].answer()

    expect(writes[0].params.lessons).toEqual(['alice/landing', 'alice/first-flight'])
    const headings = [...document.querySelectorAll('h3')].map((h3) => h3.textContent?.trim())
    expect(headings.filter((title) => title === 'Arrival' || title === 'Basics')).toEqual(['Arrival', 'Basics'])
  })

  it('preserves a new flat reorder while removing the final unit is still being saved', async () => {
    const { writes } = serveCourse([
      { id: 'only', title: 'Only unit', lessons: ['alice/first-flight', 'alice/landing'] }
    ])
    await signIn({ canManageCourses: true })
    await mountPages('/course-management/space')
    await vi.waitFor(() => expect(findByText('h3', 'Only unit')).toBeDefined())
    const unitList = document.querySelector<HTMLElement>('ul[aria-label="Unit list"]')!
    const sortable = Sortable.get(unitList)!
    sortable.option('onEnd')!.call(sortable, { oldDraggableIndex: 2, newDraggableIndex: 1 } as Sortable.SortableEvent)
    await flushPromises()
    await writes[0].answer()
    expect(writes[0].params.lessons).toEqual(['alice/landing', 'alice/first-flight'])
    await openUnitMenu('Only unit')
    await click(getByText('.ui-menu-item', 'Delete unit'))
    await click(getByText('button', 'Delete'))
    expect(writes[1].params).toEqual({ units: [], lessons: ['alice/landing', 'alice/first-flight'] })
    const list = document.querySelector<HTMLElement>('ul[aria-label="Lesson list"]')!
    const titles = () => [...list.children].map((item) => item.textContent?.trim())
    expect(titles()).toEqual(['Landing', 'First flight'])
    const flatSortable = Sortable.get(list)!
    flatSortable.option('onEnd')!.call(flatSortable, {
      oldDraggableIndex: 0,
      newDraggableIndex: 1
    } as Sortable.SortableEvent)
    await flushPromises()
    expect(titles()).toEqual(['First flight', 'Landing'])
    await writes[1].answer()
    expect(titles()).toEqual(['First flight', 'Landing'])
    expect(writes[2].params.lessons).toEqual(['alice/first-flight', 'alice/landing'])
    await writes[2].answer()
    expect(titles()).toEqual(['First flight', 'Landing'])
  })

  it('leaves the page without waiting for the edits being written', async () => {
    serveCourse()
    const { router } = await mountCoursePage()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await router.push('/elsewhere')

    expect(router.currentRoute.value.path).toBe('/elsewhere')
  })

  it('keeps the page while a lesson is created after the edits are written', async () => {
    const { writes } = serveCourse()
    const { router } = await mountCoursePage()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await click(getUnitHeader('Arrival').querySelector('button')!)
    const left = router.push('/elsewhere')
    await writes[0].answer()

    expect(isNavigationFailure(await left)).toBe(true)
    expect(router.currentRoute.value.path).toBe('/course-management/space')
    await vi.waitFor(() => expect(document.querySelector('input[placeholder="Enter the lesson title"]')).not.toBeNull())
  })

  it('opens no creation modal once the page is gone, though it was not left', async () => {
    const { writes } = serveCourse()
    await mountCoursePage()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await click(getUnitHeader('Arrival').querySelector('button')!)
    // Signing out elsewhere takes the page away without leaving it; the page asked to sign in again stays put.
    vi.spyOn(OAuthFlow.prototype, 'createAuthorization').mockReturnValue(new Promise(() => {}))
    localStorage.removeItem('builder-user')
    window.dispatchEvent(new StorageEvent('storage', { key: 'builder-user' }))
    await vi.waitFor(() => expect(findByText('h3', 'Arrival')).toBeUndefined())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    await writes[0].answer()
    await vi.advanceTimersByTimeAsync(100)

    expect(document.querySelector('input[placeholder="Enter the lesson title"]')).toBeNull()
  })
})
