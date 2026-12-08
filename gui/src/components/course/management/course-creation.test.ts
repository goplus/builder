import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ProjectType, Visibility, type AddProjectParams } from '@/apis/project'
import type { TutorialCourse } from '@/apis/course-series'
import { appendCourseToSeries, CourseCreation } from './course-creation'

const { addProject, deleteProject, getTutorialCourse, updateTutorialCourse } = vi.hoisted(() => ({
  addProject: vi.fn(),
  deleteProject: vi.fn(),
  getTutorialCourse: vi.fn(),
  updateTutorialCourse: vi.fn()
}))

vi.mock('@/apis/project', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project')>()),
  addProject,
  deleteProject
}))
vi.mock('@/apis/course-series', () => ({ getTutorialCourse }))

function makeSeries(id: string, courses: string[], units: TutorialCourse['units'] = []): TutorialCourse {
  return {
    id,
    owner: 'curator',
    kind: 'guided',
    title: `Series ${id}`,
    thumbnail: 'kodo://bucket/thumbnail',
    description: '',
    courses,
    units,
    order: 1,
    createdAt: '2026-09-21T00:00:00Z',
    updatedAt: '2026-09-21T00:00:00Z'
  }
}

const course = { id: '2345', owner: 'curator', name: 'lesson', displayName: 'New course' }
const params: AddProjectParams = {
  type: ProjectType.GuidedCourse,
  visibility: Visibility.Private,
  name: course.name,
  displayName: course.displayName,
  thumbnail: 'kodo://bucket/thumbnail',
  files: { 'index.json': 'kodo://bucket/index', 'prompt.md': 'kodo://bucket/prompt' }
}

beforeEach(() => {
  addProject.mockReset().mockResolvedValue(course)
  deleteProject.mockReset().mockResolvedValue(undefined)
  getTutorialCourse.mockReset().mockResolvedValue(makeSeries('39', ['curator/intro']))
  updateTutorialCourse
    .mockReset()
    .mockImplementation(async (id: string, patch: Partial<TutorialCourse>) => ({ ...makeSeries(id, []), ...patch }))
})

describe('CourseCreation', () => {
  it('creates the course and puts it at the end of its series', async () => {
    const creation = new CourseCreation('39', updateTutorialCourse)

    const result = await creation.run(async () => params)

    expect(addProject).toHaveBeenCalledWith(params)
    expect(updateTutorialCourse).toHaveBeenCalledWith('39', { courses: ['curator/intro', 'curator/lesson'] })
    expect(result.course).toBe(course)
    expect(result.courseSeries.courses).toEqual(['curator/intro', 'curator/lesson'])
  })

  it('does not create a second course when only adding it to the series failed', async () => {
    const creation = new CourseCreation('39', updateTutorialCourse)
    const getParams = vi.fn(async () => params)
    updateTutorialCourse.mockRejectedValueOnce(new Error('network'))

    // The course exists by now, and the author is told so rather than that creating it failed.
    await expect(creation.run(getParams)).rejects.toMatchObject({
      userMessage: { zh: expect.stringContaining('已经创建') }
    })
    expect(creation.createdCourse).toBe(course)

    // Clicking "Create" again only repeats what is left.
    await creation.run(getParams)
    expect(getParams).toHaveBeenCalledTimes(1)
    expect(addProject).toHaveBeenCalledTimes(1)
    expect(updateTutorialCourse).toHaveBeenCalledTimes(2)
  })

  it('starts over when creating the course itself failed', async () => {
    const creation = new CourseCreation('39', updateTutorialCourse)
    addProject.mockRejectedValueOnce(new Error('quota'))

    await expect(creation.run(async () => params)).rejects.toThrow('quota')
    expect(creation.createdCourse).toBeNull()
    expect(updateTutorialCourse).not.toHaveBeenCalled()

    await creation.run(async () => params)
    expect(addProject).toHaveBeenCalledTimes(2)
  })

  it('deletes a course it could not add to the series when given up', async () => {
    const creation = new CourseCreation('39', updateTutorialCourse)
    updateTutorialCourse.mockRejectedValueOnce(new Error('network'))
    await expect(creation.run(async () => params)).rejects.toBeTruthy()

    await creation.abandon()

    expect(deleteProject).toHaveBeenCalledWith('curator', 'lesson')
    expect(creation.createdCourse).toBeNull()
  })

  it('keeps a course that is in its series when given up', async () => {
    const creation = new CourseCreation('39', updateTutorialCourse)
    await creation.run(async () => params)

    await creation.abandon()

    expect(deleteProject).not.toHaveBeenCalled()
  })
})

describe('appendCourseToSeries', () => {
  it('adds a course to the series as it is now, and touches nothing but its course list', async () => {
    // Someone added practice after the page was loaded; the list the page saw would have dropped it.
    getTutorialCourse.mockResolvedValue(makeSeries('39', ['curator/intro', 'curator/practice']))

    const updated = await appendCourseToSeries('39', 'curator/lesson', updateTutorialCourse)

    expect(updateTutorialCourse).toHaveBeenCalledWith('39', {
      courses: ['curator/intro', 'curator/practice', 'curator/lesson']
    })
    expect(updated.courses).toEqual(['curator/intro', 'curator/practice', 'curator/lesson'])
  })

  it('writes nothing when the course is already in the series', async () => {
    // A retry after a response that never arrived: the first attempt did go through.
    getTutorialCourse.mockResolvedValue(makeSeries('39', ['curator/intro', 'curator/lesson']))

    const current = await appendCourseToSeries('39', 'curator/lesson', updateTutorialCourse)

    expect(updateTutorialCourse).not.toHaveBeenCalled()
    expect(current.courses).toEqual(['curator/intro', 'curator/lesson'])
  })

  describe('in a series divided into units', () => {
    const units = [
      { id: 'unit-1', title: 'Unit 1', courses: ['curator/intro'] },
      { id: 'unit-2', title: 'Unit 2', courses: ['curator/practice'] }
    ]
    beforeEach(() =>
      getTutorialCourse.mockResolvedValue(makeSeries('39', ['curator/intro', 'curator/practice'], units))
    )

    it('adds a course at the end of the unit it is created in', async () => {
      await appendCourseToSeries('39', 'curator/lesson', updateTutorialCourse, 'unit-1')

      expect(updateTutorialCourse).toHaveBeenCalledWith('39', {
        courses: ['curator/intro', 'curator/lesson', 'curator/practice'],
        units: [
          { id: 'unit-1', title: 'Unit 1', courses: ['curator/intro', 'curator/lesson'] },
          { id: 'unit-2', title: 'Unit 2', courses: ['curator/practice'] }
        ]
      })
    })

    it('adds a course at the end of the last unit when no unit is given, or the unit is gone', async () => {
      await appendCourseToSeries('39', 'curator/lesson', updateTutorialCourse)
      await appendCourseToSeries('39', 'curator/lesson', updateTutorialCourse, 'deleted-unit')

      const lastUnitAdded = {
        courses: ['curator/intro', 'curator/practice', 'curator/lesson'],
        units: [
          { id: 'unit-1', title: 'Unit 1', courses: ['curator/intro'] },
          { id: 'unit-2', title: 'Unit 2', courses: ['curator/practice', 'curator/lesson'] }
        ]
      }
      expect(updateTutorialCourse).toHaveBeenNthCalledWith(1, '39', lastUnitAdded)
      expect(updateTutorialCourse).toHaveBeenNthCalledWith(2, '39', lastUnitAdded)
    })
  })
})
