import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { deleteProject } from '@/apis/project'
import type { CourseSeries } from '@/apis/course-series'
import { deleteCourseSeriesWithCourses } from './series-deletion'

const { getCourseSeries } = vi.hoisted(() => ({ getCourseSeries: vi.fn() }))

vi.mock('@/apis/course-series', () => ({ getCourseSeries }))

vi.mock('@/apis/project', { spy: true })

const deleteCourse = vi.mocked(deleteProject)
const deleteCourseSeries = vi.fn()

beforeEach(() => {
  getCourseSeries
    .mockReset()
    .mockResolvedValue({ id: '39', courses: ['alice/one', 'alice/two', 'alice/three'] } as CourseSeries)
  deleteCourse.mockReset().mockResolvedValue(undefined)
  deleteCourseSeries.mockReset().mockResolvedValue(undefined)
})

describe('deleteCourseSeriesWithCourses', () => {
  it('deletes the courses the series holds now, then the series', async () => {
    await deleteCourseSeriesWithCourses('39', deleteCourseSeries)

    expect(deleteCourse.mock.calls).toEqual([
      ['alice', 'one'],
      ['alice', 'two'],
      ['alice', 'three']
    ])
    expect(deleteCourseSeries).toHaveBeenCalledWith('39')
    expect(deleteCourseSeries.mock.invocationCallOrder[0]).toBeGreaterThan(
      Math.max(...deleteCourse.mock.invocationCallOrder)
    )
  })

  it('keeps the series when a course could not be deleted, so that no course is left in no series', async () => {
    deleteCourse.mockImplementation(async (_owner, name) => {
      if (name === 'two') throw new Error('network')
    })

    await expect(deleteCourseSeriesWithCourses('39', deleteCourseSeries)).rejects.toMatchObject({
      userMessage: { en: expect.stringContaining('2 of 3 courses were deleted') }
    })
    expect(deleteCourseSeries).not.toHaveBeenCalled()
  })

  it('ignores courses that were already deleted and still deletes the series', async () => {
    deleteCourse.mockImplementation(async (_owner, name) => {
      if (name === 'two') {
        throw new ApiException(ApiExceptionCode.errorNotFound, 'not found', {
          req: new Request('https://example.test/projects/alice/two')
        })
      }
    })

    await deleteCourseSeriesWithCourses('39', deleteCourseSeries)

    expect(deleteCourseSeries).toHaveBeenCalledWith('39')
  })

  it('deletes an empty series', async () => {
    getCourseSeries.mockResolvedValue({ id: '39', courses: [] as string[] } as CourseSeries)

    await deleteCourseSeriesWithCourses('39', deleteCourseSeries)

    expect(deleteCourse).not.toHaveBeenCalled()
    expect(deleteCourseSeries).toHaveBeenCalledWith('39')
  })
})
