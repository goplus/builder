import { QueryClient } from '@tanstack/vue-query'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as apis from '@/apis/course-series'
import { ProjectType } from '@/apis/project'
import { QueryMode } from '@/utils/query'
import { withQueryClient } from '@/utils/test'
import { useDeleteCourseSeries, useSeries, useUpdateCourseSeries } from './course-series'

const viewer = ref<string | null>('curator')
vi.mock('./user', () => ({
  useSignedIn: () => ({
    get username() {
      return viewer.value
    }
  })
}))

const project: apis.CourseSeriesProject = {
  id: '11',
  owner: 'curator',
  name: 'first',
  type: ProjectType.GuidedCourse,
  displayName: 'First lesson',
  thumbnail: '',
  createdAt: '',
  updatedAt: ''
}
function detail(courses: apis.CourseSeriesProject[]): apis.CourseSeriesDetail {
  return {
    id: '40',
    owner: 'curator',
    kind: 'guided',
    title: 'Basics',
    thumbnail: '',
    description: '',
    order: 0,
    courseIDs: courses.map((course) => course.id),
    courses,
    units: [],
    createdAt: '',
    updatedAt: ''
  }
}

describe('course series detail', () => {
  let client: QueryClient
  beforeEach(() => {
    viewer.value = 'curator'
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  })
  afterEach(() => {
    client.clear()
    vi.restoreAllMocks()
  })

  it('reads lesson order and metadata in one snapshot and isolates the owner from a guest', async () => {
    const owner = detail([project])
    const guest = detail([])
    const read = vi.spyOn(apis, 'getCourseSeries').mockResolvedValueOnce(owner).mockResolvedValue(guest)
    const series = withQueryClient(client, () => useSeries(() => '40', { mode: QueryMode.Snapshot }))
    await flushPromises()
    expect(series.data.value).toEqual(owner)
    expect(read).toHaveBeenCalledTimes(1)
    viewer.value = null
    await flushPromises()
    expect(series.data.value).toEqual(guest)
  })

  it('clears a deselected series', async () => {
    const id = ref<string | null>('40')
    vi.spyOn(apis, 'getCourseSeries').mockResolvedValue(detail([]))
    const series = withQueryClient(client, () => useSeries(id))
    await flushPromises()
    expect(series.data.value?.id).toBe('40')
    id.value = null
    await flushPromises()
    expect(series.data.value).toBeNull()
  })

  it('refreshes member summaries after editing a series, including when the write response is lost', async () => {
    vi.spyOn(apis, 'getCourseSeries')
      .mockResolvedValueOnce(detail([]))
      .mockResolvedValue(detail([project]))
    vi.spyOn(apis, 'updateCourseSeries').mockRejectedValue(new Error('lost response'))
    const series = withQueryClient(client, () => useSeries(() => '40'))
    const update = withQueryClient(client, useUpdateCourseSeries)
    await flushPromises()
    await expect(update('40', { courseIDs: [project.id] })).rejects.toThrow()
    await vi.waitFor(() => expect(series.data.value?.courses).toEqual([project]))
  })

  it('invalidates previously loaded series details when the series is deleted', async () => {
    const key = ['course-series', '40', 'curator']
    client.setQueryData(key, detail([project]))
    vi.spyOn(apis, 'deleteCourseSeries').mockResolvedValue()
    const remove = withQueryClient(client, useDeleteCourseSeries)
    await remove('40')
    expect(client.getQueryState(key)?.isInvalidated).toBe(true)
  })
})
