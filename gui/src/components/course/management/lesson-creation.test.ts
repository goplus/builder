import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ProjectType, Visibility, type AddProjectParams } from '@/apis/project'
import type { Course } from '@/apis/course'
import { appendLessonToCourse, LessonCreation } from './lesson-creation'

const { addProject, deleteProject, getCourse, updateCourse } = vi.hoisted(() => ({
  addProject: vi.fn(),
  deleteProject: vi.fn(),
  getCourse: vi.fn(),
  updateCourse: vi.fn()
}))

vi.mock('@/apis/project', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project')>()),
  addProject,
  deleteProject
}))
vi.mock('@/apis/course', () => ({ getCourse }))

function makeCourse(id: string, lessons: string[], units: Course['units'] = []): Course {
  return {
    id,
    owner: 'curator',
    kind: 'guided',
    title: `Course ${id}`,
    thumbnail: 'kodo://bucket/thumbnail',
    description: '',
    lessons,
    units,
    order: 1,
    createdAt: '2026-09-21T00:00:00Z',
    updatedAt: '2026-09-21T00:00:00Z'
  }
}

const lesson = { id: '2345', owner: 'curator', name: 'lesson', displayName: 'New lesson' }
const params: AddProjectParams = {
  type: ProjectType.GuidedLesson,
  visibility: Visibility.Private,
  name: lesson.name,
  displayName: lesson.displayName,
  thumbnail: 'kodo://bucket/thumbnail',
  files: { 'index.json': 'kodo://bucket/index', 'prompt.md': 'kodo://bucket/prompt' }
}

beforeEach(() => {
  addProject.mockReset().mockResolvedValue(lesson)
  deleteProject.mockReset().mockResolvedValue(undefined)
  getCourse.mockReset().mockResolvedValue(makeCourse('39', ['curator/intro']))
  updateCourse
    .mockReset()
    .mockImplementation(async (id: string, patch: Partial<Course>) => ({ ...makeCourse(id, []), ...patch }))
})

describe('LessonCreation', () => {
  it('appends the new lesson to its course', async () => {
    const creation = new LessonCreation('39', updateCourse)

    const result = await creation.run(async () => params)

    expect(addProject).toHaveBeenCalledWith(params)
    expect(updateCourse).toHaveBeenCalledWith('39', { lessons: ['curator/intro', 'curator/lesson'] })
    expect(result.project).toBe(lesson)
    expect(result.course.lessons).toEqual(['curator/intro', 'curator/lesson'])
  })

  it('does not create a second lesson when only adding it to the course failed', async () => {
    const creation = new LessonCreation('39', updateCourse)
    const getParams = vi.fn(async () => params)
    updateCourse.mockRejectedValueOnce(new Error('network'))

    // The lesson exists by now, and the author is told so rather than that creating it failed.
    await expect(creation.run(getParams)).rejects.toMatchObject({
      userMessage: { zh: expect.stringContaining('已经创建') }
    })
    expect(creation.createdProject).toBe(lesson)

    // Clicking "Create" again only repeats what is left.
    await creation.run(getParams)
    expect(getParams).toHaveBeenCalledTimes(1)
    expect(addProject).toHaveBeenCalledTimes(1)
    expect(updateCourse).toHaveBeenCalledTimes(2)
  })

  it('starts over when creating the lesson itself failed', async () => {
    const creation = new LessonCreation('39', updateCourse)
    addProject.mockRejectedValueOnce(new Error('quota'))

    await expect(creation.run(async () => params)).rejects.toThrow('quota')
    expect(creation.createdProject).toBeNull()
    expect(updateCourse).not.toHaveBeenCalled()

    await creation.run(async () => params)
    expect(addProject).toHaveBeenCalledTimes(2)
  })

  it('deletes an unassigned lesson on cancellation', async () => {
    const creation = new LessonCreation('39', updateCourse)
    updateCourse.mockRejectedValueOnce(new Error('network'))
    await expect(creation.run(async () => params)).rejects.toBeTruthy()

    await creation.abandon()

    expect(deleteProject).toHaveBeenCalledWith('curator', 'lesson')
    expect(creation.createdProject).toBeNull()
  })

  it('keeps a lesson already added to the course on cancellation', async () => {
    const creation = new LessonCreation('39', updateCourse)
    await creation.run(async () => params)

    await creation.abandon()

    expect(deleteProject).not.toHaveBeenCalled()
  })
})

describe('appendLessonToCourse', () => {
  it('appends to the latest lesson list without changing other course fields', async () => {
    // Someone added practice after the page was loaded; the list the page saw would have dropped it.
    getCourse.mockResolvedValue(makeCourse('39', ['curator/intro', 'curator/practice']))

    const updated = await appendLessonToCourse('39', 'curator/lesson', updateCourse)

    expect(updateCourse).toHaveBeenCalledWith('39', {
      lessons: ['curator/intro', 'curator/practice', 'curator/lesson']
    })
    expect(updated.lessons).toEqual(['curator/intro', 'curator/practice', 'curator/lesson'])
  })

  it('writes nothing when the lesson is already in the course', async () => {
    // A retry after a response that never arrived: the first attempt did go through.
    getCourse.mockResolvedValue(makeCourse('39', ['curator/intro', 'curator/lesson']))

    const current = await appendLessonToCourse('39', 'curator/lesson', updateCourse)

    expect(updateCourse).not.toHaveBeenCalled()
    expect(current.lessons).toEqual(['curator/intro', 'curator/lesson'])
  })

  describe('in a course divided into units', () => {
    const units = [
      { id: 'unit-1', title: 'Unit 1', lessons: ['curator/intro'] },
      { id: 'unit-2', title: 'Unit 2', lessons: ['curator/practice'] }
    ]
    beforeEach(() => getCourse.mockResolvedValue(makeCourse('39', ['curator/intro', 'curator/practice'], units)))

    it('adds a lesson at the end of the unit it is created in', async () => {
      await appendLessonToCourse('39', 'curator/lesson', updateCourse, 'unit-1')

      expect(updateCourse).toHaveBeenCalledWith('39', {
        lessons: ['curator/intro', 'curator/lesson', 'curator/practice'],
        units: [
          { id: 'unit-1', title: 'Unit 1', lessons: ['curator/intro', 'curator/lesson'] },
          { id: 'unit-2', title: 'Unit 2', lessons: ['curator/practice'] }
        ]
      })
    })

    it('adds a lesson at the end of the last unit when no unit is given, or the unit is gone', async () => {
      await appendLessonToCourse('39', 'curator/lesson', updateCourse)
      await appendLessonToCourse('39', 'curator/lesson', updateCourse, 'deleted-unit')

      const lastUnitAdded = {
        lessons: ['curator/intro', 'curator/practice', 'curator/lesson'],
        units: [
          { id: 'unit-1', title: 'Unit 1', lessons: ['curator/intro'] },
          { id: 'unit-2', title: 'Unit 2', lessons: ['curator/practice', 'curator/lesson'] }
        ]
      }
      expect(updateCourse).toHaveBeenNthCalledWith(1, '39', lastUnitAdded)
      expect(updateCourse).toHaveBeenNthCalledWith(2, '39', lastUnitAdded)
    })
  })
})
