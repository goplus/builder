import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { deleteProject } from '@/apis/project'
import type { Course } from '@/apis/course'
import { deleteCourseWithLessons } from './course-deletion'

const { getCourse } = vi.hoisted(() => ({ getCourse: vi.fn() }))

vi.mock('@/apis/course', () => ({ getCourse }))

vi.mock('@/apis/project', { spy: true })

const deleteLesson = vi.mocked(deleteProject)
const deleteCourse = vi.fn()

beforeEach(() => {
  getCourse.mockReset().mockResolvedValue({ id: '39', lessons: ['alice/one', 'alice/two', 'alice/three'] } as Course)
  deleteLesson.mockReset().mockResolvedValue(undefined)
  deleteCourse.mockReset().mockResolvedValue(undefined)
})

describe('deleteCourseWithLessons', () => {
  it('deletes the lessons the course holds now, then the course', async () => {
    await deleteCourseWithLessons('39', deleteCourse)

    expect(deleteLesson.mock.calls).toEqual([
      ['alice', 'one'],
      ['alice', 'two'],
      ['alice', 'three']
    ])
    expect(deleteCourse).toHaveBeenCalledWith('39')
    expect(deleteCourse.mock.invocationCallOrder[0]).toBeGreaterThan(Math.max(...deleteLesson.mock.invocationCallOrder))
  })

  it('keeps the course if any lesson fails to delete', async () => {
    deleteLesson.mockImplementation(async (_owner, name) => {
      if (name === 'two') throw new Error('network')
    })

    await expect(deleteCourseWithLessons('39', deleteCourse)).rejects.toMatchObject({
      userMessage: { en: expect.stringContaining('2 of 3 lessons were deleted') }
    })
    expect(deleteCourse).not.toHaveBeenCalled()
  })

  it('ignores lessons that were already deleted and still deletes the course', async () => {
    deleteLesson.mockImplementation(async (_owner, name) => {
      if (name === 'two') {
        throw new ApiException(ApiExceptionCode.errorNotFound, 'not found', {
          req: new Request('https://example.test/projects/alice/two')
        })
      }
    })

    await deleteCourseWithLessons('39', deleteCourse)

    expect(deleteCourse).toHaveBeenCalledWith('39')
  })

  it('deletes an empty course', async () => {
    getCourse.mockResolvedValue({ id: '39', lessons: [] as string[] } as Course)

    await deleteCourseWithLessons('39', deleteCourse)

    expect(deleteLesson).not.toHaveBeenCalled()
    expect(deleteCourse).toHaveBeenCalledWith('39')
  })
})
