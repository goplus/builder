import { flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import Sortable from 'sortablejs'
import type { QueryClient } from '@tanstack/vue-query'
import { isNavigationFailure } from 'vue-router'
import { OAuthFlow } from '@/utils/oauth'
import { setupPageTests, mountPages, makeProject, signIn } from '@/apps/xbuilder/pages/test'
import * as cloud from '@/models/common/cloud'
import { toConfig } from '@/models/common/file'
import { SpxProject } from '@/models/spx/project'
import * as defaultProject from '@/components/project/default-project'
import ThumbnailUploader from '@/components/course/management/ThumbnailUploader.vue'
import * as projectApis from '@/apis/project'
import * as courseSeriesApis from '@/apis/course-series'
import type {
  CourseSeries,
  CourseSeriesProject,
  CourseSeriesUnit,
  UpdateCourseSeriesParams
} from '@/apis/course-series'
import CourseDrawer from '@/components/course/management/CourseDrawer.vue'
import CourseSeriesDrawer from '@/components/course/management/CourseSeriesDrawer.vue'

// These tests verify which editor URL management opens; the editor itself has its own route tests.
vi.mock('../editor/index.vue', () => ({ default: { template: '<main />' } }))

function makeCourse(id: string, displayName: string): CourseSeriesProject {
  return {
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
  units: CourseSeriesUnit[] = [
    { id: 'basics', title: 'Basics', courseIDs: ['first-flight'] },
    { id: 'arrival', title: 'Arrival', courseIDs: ['landing'] }
  ]
) {
  let series: CourseSeries = {
    id: 'space',
    owner: 'alice',
    kind: 'guided',
    title: 'Space adventures',
    description: '',
    thumbnail: '',
    courseIDs: units.length === 0 ? ['first-flight', 'landing'] : units.flatMap((unit) => unit.courseIDs),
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
  vi.mocked(courseSeriesApis.getCourseSeries).mockImplementation(async () => ({
    ...series,
    courses: series.courseIDs.map((id) => courses.find((course) => course.id === id)!)
  }))
  const writes: Array<{ params: UpdateCourseSeriesParams; answer: (ok?: boolean) => Promise<void> }> = []
  vi.mocked(courseSeriesApis.updateCourseSeries).mockImplementation(
    (_id, params) =>
      new Promise((resolve, reject) => {
        writes.push({
          params,
          async answer(ok = true) {
            if (!ok) reject(new Error('write failed'))
            else {
              const units = params.units ?? series.units
              const courseIDs = params.courseIDs ?? series.courseIDs
              if (units.length > 0 && units.flatMap((unit) => unit.courseIDs).join() !== courseIDs.join()) {
                reject(new Error('units do not match courseIDs'))
              } else {
                series = { ...series, units, courseIDs }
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
    setSeries: (changes: Partial<CourseSeries>) => {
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

async function mountSeriesPage() {
  await signIn({ canManageCourses: true })
  const mounted = await mountPages('/course-management/space')
  await vi.waitFor(() => expect(findByText('h3', 'Arrival')).toBeDefined())
  return mounted
}

describe('course management series page', () => {
  setupPageTests()

  it('reads the ordered projects alongside the series when entering management', async () => {
    serveSeries()
    await signIn({ canManageCourses: true })
    const { router } = await mountPages('/course-series/space')
    await vi.waitFor(() => expect(findByText('h3', 'Basics')).toBeDefined())
    expect(courseSeriesApis.getCourseSeries).toHaveBeenCalledOnce()
    await router.push('/course-management/space')
    await vi.waitFor(() => expect(findByText('h3', 'Arrival')).toBeDefined())
    expect(courseSeriesApis.getCourseSeries).toHaveBeenCalledTimes(2)
  })

  it('keeps local edits independent of shared cache updates', async () => {
    const { writes, setSeries } = serveSeries()
    const { wrapper } = await mountSeriesPage()
    const queryClient = wrapper.vm.$.appContext.provides.VUE_QUERY_CLIENT as QueryClient
    const series = await courseSeriesApis.getCourseSeries('space')
    queryClient.setQueryData(['course-series', 'space', 'alice'], {
      ...series,
      title: 'Shared cache update',
      courses: [makeCourse('splashdown', 'Splashdown')],
      courseIDs: ['splashdown'],
      units: [{ id: 'other', title: 'Other unit', courseIDs: ['splashdown'] }]
    })
    await flushPromises()
    expect(getByText('h1', 'Space adventures')).toBeDefined()
    expect(getByText('h3', 'Basics')).toBeDefined()
    expect(findByText('h3', 'Other unit')).toBeUndefined()

    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await writes[0].answer()
    expect(writes[0].params.courseIDs).toEqual(['landing', 'first-flight'])
    expect(getByText('h3', 'Arrival')).toBeDefined()

    await click(getByText('button', 'Edit series'))
    await vi.waitFor(() => expect(wrapper.findComponent(CourseSeriesDrawer).exists()).toBe(true))
    setSeries({ title: 'Local title' })
    wrapper
      .findComponent(CourseSeriesDrawer)
      .vm.$emit('resolved', { ...series, title: 'Local title', ...writes[0].params })
    await flushPromises()
    expect(getByText('h1', 'Local title')).toBeDefined()
  })

  it.each(['guided', 'playground'] as const)(
    'creates a private %s project in the selected unit and opens its editor',
    async (kind) => {
      const { setSeries, writes } = serveSeries()
      setSeries({ kind })
      const type = kind === 'guided' ? projectApis.ProjectType.GuidedCourse : projectApis.ProjectType.PlaygroundCourse
      const saveFiles = vi.spyOn(cloud, 'saveFiles').mockImplementation(async (files) => ({
        fileCollection: Object.fromEntries(Object.keys(files).map((path) => [path, 'data:text/plain,saved'])),
        fileCollectionHash: 'hash'
      }))
      vi.spyOn(defaultProject, 'createDefaultProject').mockImplementation(async () => new SpxProject())
      vi.mocked(projectApis.addProject).mockResolvedValue({ ...makeProject('splashdown'), type, id: 'new-project-id' })
      const { wrapper, router } = await mountSeriesPage()
      await click(getUnitHeader('Basics').querySelector('button')!)
      await vi.waitFor(() => expect(wrapper.findComponent(CourseDrawer).exists()).toBe(true))
      const drawer = wrapper.getComponent(CourseDrawer)
      const setInput = async (label: string, value: string) => {
        const labelID = getByText('div[id]', label).id
        const input = document.querySelector<HTMLInputElement>(`input[aria-labelledby="${labelID}"]`)!
        input.value = value
        input.dispatchEvent(new Event('input'))
        await flushPromises()
      }
      await setInput('Project name', 'splashdown')
      await setInput('Title', 'Splashdown')
      if (kind === 'guided') await setInput('Entrypoint', '/editor/alice/sample')
      drawer.getComponent(ThumbnailUploader).vm.$emit('update:thumbnail', 'data:image/png;base64,')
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
        thumbnail: 'data:image/png;base64,'
      })
      if (kind === 'guided')
        expect(await toConfig(saveFiles.mock.calls[0][0]['index.json']!)).toEqual({
          entrypoint: '/editor/alice/sample'
        })
      expect(writes[0].params.units?.[0].courseIDs).toEqual(['first-flight', 'new-project-id'])
      await writes[0].answer()
      await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/editor/alice/splashdown?series=space'))
    }
  )

  it('opens an existing project in its series editor', async () => {
    serveSeries()
    const { router } = await mountSeriesPage()
    await click(document.querySelector('[aria-label^="Course item"]')!)
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/editor/alice/first-flight?series=space'))
  })

  it('deletes the project by its owner and name and reloads the series', async () => {
    const { setSeries } = serveSeries()
    vi.mocked(projectApis.deleteProject).mockImplementation(async () => {
      setSeries({ courseIDs: ['landing'], units: [{ id: 'arrival', title: 'Arrival', courseIDs: ['landing'] }] })
    })
    await mountSeriesPage()
    const item = document.querySelector('[aria-label^="Course item"]')!
    await click(item.querySelector('.corner-menu')!)
    await click(getByText('.ui-menu-item', 'Delete'))
    await click(getByText('button', 'Delete'))
    await vi.waitFor(() => expect(document.body.textContent).toContain('Courses (1)'))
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
    expect(writes[1].params.units).toEqual([{ id: 'basics', title: 'Basics', courseIDs: ['first-flight', 'landing'] }])
  })

  it('does not merge a deleted unit into another unit than the one asked about, as an edit failing may make it', async () => {
    const { writes } = serveSeries([
      { id: 'basics', title: 'Basics', courseIDs: ['first-flight'] },
      { id: 'arrival', title: 'Arrival', courseIDs: ['landing'] },
      { id: 'homecoming', title: 'Homecoming', courseIDs: ['splashdown'] }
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

    expect(writes[0].params.courseIDs).toEqual(['landing', 'first-flight'])
    const headings = [...document.querySelectorAll('h3')].map((h3) => h3.textContent?.trim())
    expect(headings.filter((title) => title === 'Arrival' || title === 'Basics')).toEqual(['Arrival', 'Basics'])
  })

  it('waits for queued unit writes before reloading after a course edit', async () => {
    const { writes } = serveSeries()
    const { wrapper } = await mountSeriesPage()
    await openUnitMenu('Arrival')
    await click(getByText('.ui-menu-item', 'Move up'))
    await click(document.querySelector('[aria-label^="Course item"] .corner-menu')!)
    await click(getByText('.ui-menu-item', 'Course info'))
    await vi.waitFor(() => expect(wrapper.findComponent(CourseDrawer).exists()).toBe(true))
    wrapper.findComponent(CourseDrawer).vm.$emit('resolved', makeCourse('landing', 'Landing'))
    await flushPromises()
    expect(courseSeriesApis.getCourseSeries).toHaveBeenCalledTimes(1)
    await writes[0].answer()
    await vi.waitFor(() => expect(vi.mocked(courseSeriesApis.getCourseSeries).mock.calls.length).toBeGreaterThan(1))
    expect([...document.querySelectorAll('h3')].map((h) => h.textContent?.trim())).toEqual(['Arrival', 'Basics'])
  })

  it('preserves a new flat reorder while removing the final unit is still being saved', async () => {
    const { writes } = serveSeries([{ id: 'only', title: 'Only unit', courseIDs: ['first-flight', 'landing'] }])
    await signIn({ canManageCourses: true })
    await mountPages('/course-management/space')
    await vi.waitFor(() => expect(findByText('h3', 'Only unit')).toBeDefined())
    const unitList = document.querySelector<HTMLElement>('ul[aria-label="Unit list"]')!
    const sortable = Sortable.get(unitList)!
    sortable.option('onEnd')!.call(sortable, { oldDraggableIndex: 2, newDraggableIndex: 1 } as Sortable.SortableEvent)
    await flushPromises()
    await writes[0].answer()
    expect(writes[0].params.courseIDs).toEqual(['landing', 'first-flight'])
    await openUnitMenu('Only unit')
    await click(getByText('.ui-menu-item', 'Delete unit'))
    await click(getByText('button', 'Delete'))
    expect(writes[1].params.units).toEqual([])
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
    expect(writes[2].params.courseIDs).toEqual(['first-flight', 'landing'])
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
    await vi.waitFor(() => expect(document.querySelector('input[placeholder="Enter course title"]')).not.toBeNull())
  })

  it('opens no drawer once the page is gone, though it was not left', async () => {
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

    expect(document.querySelector('input[placeholder="Enter course title"]')).toBeNull()
  })
})
