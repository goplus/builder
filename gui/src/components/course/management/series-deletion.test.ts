import { beforeEach, describe, expect, it, vi } from 'vitest'

import { deleteCourseSeriesWithCourses } from './series-deletion'

const { getCourseSeries, deleteProject } = vi.hoisted(() => ({ getCourseSeries: vi.fn(), deleteProject: vi.fn() }))

vi.mock('@/apis/course-series', () => ({ getCourseSeries }))

vi.mock('@/apis/project', () => ({ deleteProject }))
const deleteCourseSeries = vi.fn()

beforeEach(() => {
  getCourseSeries
    .mockReset()
    .mockResolvedValue({ courses: ['one', 'two', 'three'].map((name) => ({ owner: 'alice', name })) })
  deleteProject.mockReset().mockResolvedValue(undefined)
  deleteCourseSeries.mockReset().mockResolvedValue(undefined)
})

describe('deleteCourseSeriesWithCourses', () => {
  it('deletes the courses the series holds now, then the series', async () => {
    await deleteCourseSeriesWithCourses('39', deleteCourseSeries)

    expect(deleteProject.mock.calls).toEqual([
      ['alice', 'one'],
      ['alice', 'two'],
      ['alice', 'three']
    ])
    expect(deleteCourseSeries).toHaveBeenCalledWith('39')
    expect(deleteCourseSeries.mock.invocationCallOrder[0]).toBeGreaterThan(
      Math.max(...deleteProject.mock.invocationCallOrder)
    )
  })

  it('keeps the series when a course could not be deleted, so that no course is left in no series', async () => {
    deleteProject.mockImplementation(async (_owner: string, name: string) => {
      if (name === 'two') throw new Error('network')
    })

    await expect(deleteCourseSeriesWithCourses('39', deleteCourseSeries)).rejects.toMatchObject({
      userMessage: { en: expect.stringContaining('2 of 3 courses were deleted') }
    })
    expect(deleteCourseSeries).not.toHaveBeenCalled()
  })

  it('deletes an empty series', async () => {
    getCourseSeries.mockResolvedValue({ courses: [] })

    await deleteCourseSeriesWithCourses('39', deleteCourseSeries)

    expect(deleteProject).not.toHaveBeenCalled()
    expect(deleteCourseSeries).toHaveBeenCalledWith('39')
  })
})
