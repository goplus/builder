import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import Sortable from 'sortablejs'
import type { QueryClient } from '@tanstack/vue-query'
import { isNavigationFailure } from 'vue-router'
// Register page-test mocks before loading modules that use them.
import { setupPageTests, mountPages, makeProject, signIn } from '@/apps/xbuilder/pages/test'
import { OAuthFlow } from '@/utils/oauth'
import * as projectApis from '@/apis/project'
import * as courseSeriesApis from '@/apis/course-series'
import type { TutorialCourse, TutorialCourseUnit, UpdateTutorialCourseParams } from '@/apis/course-series'
import * as cloud from '@/models/common/cloud'
import { toConfig } from '@/models/common/file'
import { GameProject } from '@/models/game/project'
import { defaultCourseThumbnail } from '@/components/project/common/default-course-thumbnail'
import * as defaultProject from '@/components/project/game/default-project'
import ThumbnailUploader from '@/components/course/management/ThumbnailUploader.vue'
import CourseCreateModal from '@/components/course/management/CourseCreateModal.vue'
import CourseSeriesDrawer from '@/components/course/management/CourseSeriesDrawer.vue'

// These tests verify which editor URL management opens; the editor itself has its own route tests.
vi.mock('../project/editor.vue', () => ({ default: { template: '<main />' } }))

function makeCourse(id: string, displayName: string): projectApis.ProjectData {
  return {
    ...makeProject(id),
    id,
    owner: 'alice',
    type: projectApis.ProjectType.GuidedCourse,
    name: id,
    displayName,
    thumbnail: 'data:image/png;base64,',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  }
}

/** A series in `units`, two by default, whose writes are answered when the test says. */
function serveSeries(
  units: TutorialCourseUnit[] = [
    { id: 'basics', title: 'Basics', courses: ['alice/first-flight'] },
    { id: 'arrival', title: 'Arrival', courses: ['alice/landing'] }
  ]
) {
  let series: TutorialCourse = {
    id: 'space',
    owner: 'alice',
    kind: 'guided',
    title: 'Space adventures',
    description: '',
    thumbnail: '',
    courses: units.length === 0 ? ['alice/first-flight', 'alice/landing'] : units.flatMap((unit) => unit.courses),
    units,
    order: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  }
  const courses = [
    makeCourse('first-flight', 'First flight'),
    makeCourse('landing', 'Landing'),
    makeCourse('new-project-id', 'New course'),
    makeCourse('splashdown', 'Splashdown')
  ]
  vi.mocked(courseSeriesApis.getTutorialCourse).mockImplementation(async () => series)
  vi.mocked(courseSeriesApis.listAllTutorialCourseLessons).mockImplementation(async () =>
    series.courses.map((fullName) => courses.find((course) => `${course.owner}/${course.name}` === fullName)!)
  )
  const writes: Array<{ params: UpdateTutorialCourseParams; answer: (ok?: boolean) => Promise<void> }> = []
  vi.mocked(courseSeriesApis.updateTutorialCourse).mockImplementation(
    (_id, params) =>
      new Promise((resolve, reject) => {
        writes.push({
          params,
          async answer(ok = true) {
            if (!ok) reject(new Error('write failed'))
            else {
              const units = params.units ?? series.units
              const courseFullNames = params.courses ?? series.courses
              if (units.length > 0 && units.flatMap((unit) => unit.courses).join() !== courseFullNames.join()) {
                reject(new Error('units do not match courses'))
              } else {
                series = { ...series, units, courses: courseFullNames }
                resolve(series)
              }
            }
            await flushPromises()
          }
        })
      })
  )
  return {
    writes,
    setSeries: (changes: Partial<TutorialCourse>) => {
      series = { ...series, ...changes }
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
  const resolveUrl = cloud.cloudHelpers.universalUrlToWebUrl.bind(cloud.cloudHelpers)
  vi.spyOn(cloud.cloudHelpers, 'universalUrlToWebUrl').mockImplementation((url) =>
    url === thumbnail ? previewUrl : resolveUrl(url)
  )
  return finish
}

async function mountSeriesPage() {
  await signIn({ canManageCourses: true })
  const mounted = await mountPages('/course-management/space')
  await vi.waitFor(() => expect(findByText('h3', 'Arrival')).toBeDefined())
  return mounted
}

describe('course management series page', () => {
  setupPageTests()

  it('shares the series and its ordered projects between the gallery and management', async () => {
    serveSeries()
    vi.mocked(courseSeriesApis.listAllTutorialCourseLessons).mockResolvedValue([
      makeCourse('first-flight', 'First flight'),
      { ...makeCourse('landing', 'Landing'), visibility: projectApis.Visibility.Private }
    ])
    await signIn({ canManageCourses: true })
    const { router, wrapper } = await mountPages('/tutorials/courses/space')
    await vi.waitFor(() => expect(findByText('h3', 'Basics')).toBeDefined())
    expect(wrapper.find('[role="img"][aria-label="Public"]').exists()).toBe(false)
    expect(wrapper.find('[role="img"][aria-label="Private"]').exists()).toBe(false)
    expect(courseSeriesApis.getTutorialCourse).toHaveBeenCalledOnce()
    await router.push('/course-management/space')
    await vi.waitFor(() => expect(findByText('h3', 'Arrival')).toBeDefined())
    expect(
      wrapper
        .get('[aria-label^="Course item"][aria-label*="First flight"]')
        .find('[role="img"][aria-label="Public"]')
        .exists()
    ).toBe(true)
    expect(
      wrapper
        .get('[aria-label^="Course item"][aria-label*="Landing"]')
        .find('[role="img"][aria-label="Private"]')
        .exists()
    ).toBe(true)
    expect(courseSeriesApis.getTutorialCourse).toHaveBeenCalledOnce()
    expect(courseSeriesApis.listAllTutorialCourseLessons).toHaveBeenCalledOnce()
  })

  it('keeps local edits independent of shared cache updates', async () => {
    const { writes, setSeries } = serveSeries()
    const { wrapper } = await mountSeriesPage()
    const queryClient = wrapper.vm.$.appContext.provides.VUE_QUERY_CLIENT as QueryClient
    const series = await courseSeriesApis.getTutorialCourse('space')
    const key = { courseID: 'space', username: 'alice' }
    queryClient.setQueryData(['course-series-courses', key], [makeCourse('splashdown', 'Splashdown')])
    queryClient.setQueryData(['course-series', key], {
      ...series,
      title: 'Shared cache update',
      courses: ['alice/splashdown'],
      units: [{ id: 'other', title: 'Other unit', courses: ['alice/splashdown'] }]
    })
    await flushPromises()
    expect(getByText('h1', 'Space adventures')).toBeDefined()
    expect(getByText('h3', 'Basics')).toBeDefined()
    expect(findByText('h3', 'Other unit')).toBeUndefined()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await writes[0].answer()
    expect(writes[0].params.courses).toEqual(['alice/landing', 'alice/first-flight'])
    expect(getByText('h3', 'Arrival')).toBeDefined()

    await click(getByText('button', 'Edit course'))
    await vi.waitFor(() => expect(wrapper.findComponent(CourseSeriesDrawer).exists()).toBe(true))
    setSeries({ title: 'Local title' })
    wrapper
      .findComponent(CourseSeriesDrawer)
      .vm.$emit('resolved', { ...series, title: 'Local title', ...writes[0].params })
    await flushPromises()
    expect(getByText('h1', 'Local title')).toBeDefined()
  })

  it.each([
    ['guided', 'default'],
    ['playground', 'default'],
    ['guided', 'custom'],
    ['playground', 'custom']
  ] as const)(
    'creates a private %s project with the %s thumbnail in the selected unit and opens its editor',
    async (kind, thumbnail) => {
      const { setSeries, writes } = serveSeries()
      setSeries({ kind })
      const type = kind === 'guided' ? projectApis.ProjectType.GuidedCourse : projectApis.ProjectType.PlaygroundCourse
      const saveFiles = vi.spyOn(cloud, 'saveFiles').mockImplementation(async (files) => ({
        fileCollection: Object.fromEntries(Object.keys(files).map((path) => [path, 'data:text/plain,saved'])),
        fileCollectionHash: 'hash'
      }))
      vi.spyOn(defaultProject, 'createDefaultProject').mockImplementation(async () => new GameProject())
      vi.mocked(projectApis.addProject).mockResolvedValue({ ...makeProject('splashdown'), type, id: 'new-project-id' })
      vi.spyOn(defaultCourseThumbnail, 'arrayBuffer').mockResolvedValue(new Uint8Array([1, 2, 3]).buffer)
      const { wrapper, router } = await mountSeriesPage()
      await click(getUnitHeader('Basics').querySelector('button')!)
      await vi.waitFor(() => expect(wrapper.findComponent(CourseCreateModal).exists()).toBe(true))
      const modal = wrapper.getComponent(CourseCreateModal)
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
                'main_course.gox': expect.any(String),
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
      expect(writes[0].params.units?.[0].courses).toEqual(['alice/first-flight', 'alice/splashdown'])
      await writes[0].answer()
      await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/editor/alice/splashdown?course=space'))
      await flushPromises()
    }
  )

  it('closes changed series and course forms on Cancel', async () => {
    const { writes } = serveSeries()
    vi.spyOn(defaultCourseThumbnail, 'arrayBuffer').mockResolvedValue(new ArrayBuffer(0))
    const { wrapper } = await mountSeriesPage()

    await click(getByText('button', 'Edit course'))
    await vi.waitFor(() => expect(wrapper.findComponent(CourseSeriesDrawer).exists()).toBe(true))
    await getInput('Title').setValue('Edited series title')
    await click(getByText('button', 'Cancel'))
    await vi.waitFor(() => expect(wrapper.findComponent(CourseSeriesDrawer).exists()).toBe(false))

    await click(getUnitHeader('Basics').querySelector('button')!)
    await vi.waitFor(() => expect(wrapper.findComponent(CourseCreateModal).exists()).toBe(true))
    await getInput('Title').setValue('Unsaved course title')
    await click(getByText('button', 'Cancel'))
    await vi.waitFor(() => expect(wrapper.findComponent(CourseCreateModal).exists()).toBe(false))

    expect(writes).toHaveLength(0)
    expect(projectApis.addProject).not.toHaveBeenCalled()
  })

  it('uploads a selected series thumbnail only when saving the series', async () => {
    const { setSeries, writes } = serveSeries()
    setSeries({ thumbnail: 'data:image/jpeg;base64,AQ==' })
    const { wrapper } = await mountSeriesPage()
    const thumbnail = 'kodo://test/series.jpeg'
    const saveFile = vi.spyOn(cloud, 'saveFile').mockResolvedValue(thumbnail)
    vi.spyOn(cloud, 'selectFileWithUploadLimit').mockResolvedValue(new File(['new cover'], 'series.jpeg'))

    await click(getByText('button', 'Edit course'))
    const input = wrapper.getComponent(CourseSeriesDrawer).getComponent(ThumbnailUploader)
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
    expect(saveFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'series.jpeg' }))
    expect(writes[0].params.thumbnail).toBe(thumbnail)
    await writes[0].answer()
  })

  it('opens an existing project in its series editor while course thumbnails are still loading', async () => {
    serveSeries()
    const thumbnail = makeCourse('first-flight', 'First flight').thumbnail
    const finish = delayThumbnail(thumbnail)
    const { router } = await mountSeriesPage()
    expect(cloud.cloudHelpers.universalUrlToWebUrl).toHaveBeenCalledWith(thumbnail)
    await click(document.querySelector('[aria-label^="Course item"]')!)
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/editor/alice/first-flight?course=space'))
    finish()
    await flushPromises()
  })

  it('deletes the project by its owner and name and reloads the series', async () => {
    const { setSeries } = serveSeries()
    vi.mocked(projectApis.deleteProject).mockImplementation(async () => {
      setSeries({
        courses: ['alice/landing'],
        units: [{ id: 'arrival', title: 'Arrival', courses: ['alice/landing'] }]
      })
    })
    await mountSeriesPage()
    const item = document.querySelector('[aria-label^="Course item"]')!
    await click(item.querySelector('.corner-menu')!)
    await click(getByText('.ui-menu-item', 'Delete'))
    await click(getByText('button', 'Delete'))
    await vi.waitFor(() => expect(document.body.textContent).toContain('Lessons (1)'))
    expect(projectApis.deleteProject).toHaveBeenCalledWith('alice', 'first-flight')
    expect(document.body.textContent).not.toContain('First flight')
  })

  it('deletes the unit asked about when an edit fails while deleting it is being confirmed', async () => {
    const { writes } = serveSeries()
    await mountSeriesPage()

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
      { id: 'basics', title: 'Basics', courses: ['alice/first-flight', 'alice/landing'] }
    ])
  })

  it('does not merge a deleted unit into another unit than the one asked about, as an edit failing may make it', async () => {
    const { writes } = serveSeries([
      { id: 'basics', title: 'Basics', courses: ['alice/first-flight'] },
      { id: 'arrival', title: 'Arrival', courses: ['alice/landing'] },
      { id: 'homecoming', title: 'Homecoming', courses: ['alice/splashdown'] }
    ])
    await mountSeriesPage()

    await openUnitMenu('Homecoming')
    await click(getByText('.ui-menu-item', 'Move up'))
    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Delete unit'))
    await vi.waitFor(() => expect(document.body.textContent).toContain('will join the unit before'))
    // The units are back in their order, and the unit before "Arrival" is now "Basics", not "Homecoming".
    await writes[0].answer(false)
    await click(getByText('button', 'Delete'))

    await vi.waitFor(() => expect(document.body.textContent).toContain('The units have changed meanwhile'))
    expect(writes).toHaveLength(1)
    expect(getByText('h3', 'Arrival')).toBeDefined()
  })

  it('writes the courses of the series with its units', async () => {
    const { writes } = serveSeries()
    await mountSeriesPage()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await writes[0].answer()

    expect(writes[0].params.courses).toEqual(['alice/landing', 'alice/first-flight'])
    const headings = [...document.querySelectorAll('h3')].map((h3) => h3.textContent?.trim())
    expect(headings.filter((title) => title === 'Arrival' || title === 'Basics')).toEqual(['Arrival', 'Basics'])
  })

  it('preserves a new flat reorder while removing the final unit is still being saved', async () => {
    const { writes } = serveSeries([
      { id: 'only', title: 'Only unit', courses: ['alice/first-flight', 'alice/landing'] }
    ])
    await signIn({ canManageCourses: true })
    await mountPages('/course-management/space')
    await vi.waitFor(() => expect(findByText('h3', 'Only unit')).toBeDefined())
    const unitList = document.querySelector<HTMLElement>('ul[aria-label="Unit list"]')!
    const sortable = Sortable.get(unitList)!
    sortable.option('onEnd')!.call(sortable, { oldDraggableIndex: 2, newDraggableIndex: 1 } as Sortable.SortableEvent)
    await flushPromises()
    await writes[0].answer()
    expect(writes[0].params.courses).toEqual(['alice/landing', 'alice/first-flight'])
    await openUnitMenu('Only unit')
    await click(getByText('.ui-menu-item', 'Delete unit'))
    await click(getByText('button', 'Delete'))
    expect(writes[1].params).toEqual({ units: [], courses: ['alice/landing', 'alice/first-flight'] })
    const list = document.querySelector<HTMLElement>('ul[aria-label="Course list"]')!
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
    expect(writes[2].params.courses).toEqual(['alice/first-flight', 'alice/landing'])
    await writes[2].answer()
    expect(titles()).toEqual(['First flight', 'Landing'])
  })

  it('leaves the page without waiting for the edits being written', async () => {
    serveSeries()
    const { router } = await mountSeriesPage()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await router.push('/elsewhere')

    expect(router.currentRoute.value.path).toBe('/elsewhere')
  })

  it('keeps the page while a course is created after the edits are written', async () => {
    const { writes } = serveSeries()
    const { router } = await mountSeriesPage()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await click(getUnitHeader('Arrival').querySelector('button')!)
    const left = router.push('/elsewhere')
    await writes[0].answer()

    expect(isNavigationFailure(await left)).toBe(true)
    expect(router.currentRoute.value.path).toBe('/course-management/space')
    await vi.waitFor(() => expect(document.querySelector('input[placeholder="Enter lesson title"]')).not.toBeNull())
  })

  it('opens no creation modal once the page is gone, though it was not left', async () => {
    const { writes } = serveSeries()
    await mountSeriesPage()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await click(getUnitHeader('Arrival').querySelector('button')!)
    // Signing out elsewhere takes the page away without leaving it; the page asked to sign in again stays put.
    vi.spyOn(OAuthFlow.prototype, 'createAuthorization').mockReturnValue(new Promise(() => {}))
    localStorage.removeItem('builder-user')
    window.dispatchEvent(new StorageEvent('storage', { key: 'builder-user' }))
    await vi.waitFor(() => expect(findByText('h3', 'Arrival')).toBeUndefined())
    await writes[0].answer()
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(document.querySelector('input[placeholder="Enter lesson title"]')).toBeNull()
  })
})
