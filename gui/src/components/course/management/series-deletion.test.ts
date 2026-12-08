import { beforeEach, describe, expect, it, vi } from 'vitest'

import { deleteProject } from '@/apis/project'
import type { TutorialCourse } from '@/apis/course-series'
import { deleteCourseSeriesWithCourses } from './series-deletion'

const { getTutorialCourse } = vi.hoisted(() => ({ getTutorialCourse: vi.fn() }))

vi.mock('@/apis/course-series', () => ({ getTutorialCourse }))

vi.mock('@/apis/project', { spy: true })

const deleteCourse = vi.mocked(deleteProject)
const deleteTutorialCourse = vi.fn()

beforeEach(() => {
  getTutorialCourse
    .mockReset()
    .mockResolvedValue({ id: '39', courses: ['alice/one', 'alice/two', 'alice/three'] } as TutorialCourse)
  deleteCourse.mockReset().mockResolvedValue(undefined)
  deleteTutorialCourse.mockReset().mockResolvedValue(undefined)
})

describe('deleteCourseSeriesWithCourses', () => {
  it('deletes the courses the series holds now, then the series', async () => {
    await deleteCourseSeriesWithCourses('39', deleteTutorialCourse)

    expect(deleteCourse.mock.calls).toEqual([
      ['alice', 'one'],
      ['alice', 'two'],
      ['alice', 'three']
    ])
    expect(deleteTutorialCourse).toHaveBeenCalledWith('39')
    expect(deleteTutorialCourse.mock.invocationCallOrder[0]).toBeGreaterThan(
      Math.max(...deleteCourse.mock.invocationCallOrder)
    )
  })

  it('keeps the series when a course could not be deleted, so that no course is left in no series', async () => {
    deleteCourse.mockImplementation(async (_owner, name) => {
      if (name === 'two') throw new Error('network')
    })

    await expect(deleteCourseSeriesWithCourses('39', deleteTutorialCourse)).rejects.toMatchObject({
      userMessage: { en: expect.stringContaining('2 of 3 courses were deleted') }
    })
    expect(deleteTutorialCourse).not.toHaveBeenCalled()
  })

  it('deletes an empty series', async () => {
    getTutorialCourse.mockResolvedValue({ id: '39', courses: [] as string[] } as TutorialCourse)

    await deleteCourseSeriesWithCourses('39', deleteTutorialCourse)

    expect(deleteCourse).not.toHaveBeenCalled()
    expect(deleteTutorialCourse).toHaveBeenCalledWith('39')
  })
})
