import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ProjectType, Visibility, type AddProjectParams } from '@/apis/project'
import type { CourseSeries } from '@/apis/course-series'
import { appendCourseToSeries, CourseCreation } from './course-creation'

const { addProject, deleteProject, getCourseSeries, updateCourseSeries } = vi.hoisted(() => ({
  addProject: vi.fn(),
  deleteProject: vi.fn(),
  getCourseSeries: vi.fn(),
  updateCourseSeries: vi.fn()
}))

vi.mock('@/apis/project', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project')>()),
  addProject,
  deleteProject
}))
vi.mock('@/apis/course-series', () => ({ getCourseSeries }))

function makeSeries(id: string, courses: string[], units: CourseSeries['units'] = []): CourseSeries {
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
  getCourseSeries.mockReset().mockResolvedValue(makeSeries('39', ['curator/intro']))
  updateCourseSeries
    .mockReset()
    .mockImplementation(async (id: string, patch: Partial<CourseSeries>) => ({ ...makeSeries(id, []), ...patch }))
})

describe('CourseCreation', () => {
  it('creates the course and puts it at the end of its series', async () => {
    const creation = new CourseCreation('39', updateCourseSeries)

    const result = await creation.run(async () => params)

    expect(addProject).toHaveBeenCalledWith(params)
    expect(updateCourseSeries).toHaveBeenCalledWith('39', { courses: ['curator/intro', 'curator/lesson'] })
    expect(result.course).toBe(course)
    expect(result.courseSeries.courses).toEqual(['curator/intro', 'curator/lesson'])
  })

  it('does not create a second course when only adding it to the series failed', async () => {
    const creation = new CourseCreation('39', updateCourseSeries)
    const getParams = vi.fn(async () => params)
    updateCourseSeries.mockRejectedValueOnce(new Error('network'))

    // The course exists by now, and the author is told so rather than that creating it failed.
    await expect(creation.run(getParams)).rejects.toMatchObject({
      userMessage: { zh: expect.stringContaining('已经创建') }
    })
    expect(creation.createdCourse).toBe(course)

    // Clicking "Create" again only repeats what is left.
    await creation.run(getParams)
    expect(getParams).toHaveBeenCalledTimes(1)
    expect(addProject).toHaveBeenCalledTimes(1)
    expect(updateCourseSeries).toHaveBeenCalledTimes(2)
  })

  it('starts over when creating the course itself failed', async () => {
    const creation = new CourseCreation('39', updateCourseSeries)
    addProject.mockRejectedValueOnce(new Error('quota'))

    await expect(creation.run(async () => params)).rejects.toThrow('quota')
    expect(creation.createdCourse).toBeNull()
    expect(updateCourseSeries).not.toHaveBeenCalled()

    await creation.run(async () => params)
    expect(addProject).toHaveBeenCalledTimes(2)
  })

  it('deletes a course it could not add to the series when given up', async () => {
    const creation = new CourseCreation('39', updateCourseSeries)
    updateCourseSeries.mockRejectedValueOnce(new Error('network'))
    await expect(creation.run(async () => params)).rejects.toBeTruthy()

    await creation.abandon()

    expect(deleteProject).toHaveBeenCalledWith('curator', 'lesson')
    expect(creation.createdCourse).toBeNull()
  })

  it('keeps the project when its series accepted the add but the response was lost', async () => {
    const creation = new CourseCreation('39', updateCourseSeries)
    updateCourseSeries.mockRejectedValueOnce(new Error('response lost'))
    await expect(creation.run(async () => params)).rejects.toBeTruthy()
    getCourseSeries.mockResolvedValueOnce(makeSeries('39', ['curator/intro', 'curator/lesson']))

    await creation.abandon()

    expect(deleteProject).not.toHaveBeenCalled()
  })

  it('keeps a course that is in its series when given up', async () => {
    const creation = new CourseCreation('39', updateCourseSeries)
    await creation.run(async () => params)

    await creation.abandon()

    expect(deleteProject).not.toHaveBeenCalled()
  })
})

describe('appendCourseToSeries', () => {
  it('adds a course to the series as it is now, and touches nothing but its course list', async () => {
    // Someone added practice after the page was loaded; the list the page saw would have dropped it.
    getCourseSeries.mockResolvedValue(makeSeries('39', ['curator/intro', 'curator/practice']))

    const updated = await appendCourseToSeries('39', 'curator/lesson', updateCourseSeries)

    expect(updateCourseSeries).toHaveBeenCalledWith('39', {
      courses: ['curator/intro', 'curator/practice', 'curator/lesson']
    })
    expect(updated.courses).toEqual(['curator/intro', 'curator/practice', 'curator/lesson'])
  })

  it('writes nothing when the course is already in the series', async () => {
    // A retry after a response that never arrived: the first attempt did go through.
    getCourseSeries.mockResolvedValue(makeSeries('39', ['curator/intro', 'curator/lesson']))

    const current = await appendCourseToSeries('39', 'curator/lesson', updateCourseSeries)

    expect(updateCourseSeries).not.toHaveBeenCalled()
    expect(current.courses).toEqual(['curator/intro', 'curator/lesson'])
  })

  describe('in a series divided into units', () => {
    const units = [
      { id: 'unit-1', title: 'Unit 1', courses: ['curator/intro'] },
      { id: 'unit-2', title: 'Unit 2', courses: ['curator/practice'] }
    ]
    beforeEach(() => getCourseSeries.mockResolvedValue(makeSeries('39', ['curator/intro', 'curator/practice'], units)))

    it('adds a course at the end of the unit it is created in', async () => {
      await appendCourseToSeries('39', 'curator/lesson', updateCourseSeries, 'unit-1')

      expect(updateCourseSeries).toHaveBeenCalledWith('39', {
        courses: ['curator/intro', 'curator/lesson', 'curator/practice'],
        units: [
          { id: 'unit-1', title: 'Unit 1', courses: ['curator/intro', 'curator/lesson'] },
          { id: 'unit-2', title: 'Unit 2', courses: ['curator/practice'] }
        ]
      })
    })

    it('adds a course at the end of the last unit when no unit is given, or the unit is gone', async () => {
      await appendCourseToSeries('39', 'curator/lesson', updateCourseSeries)
      await appendCourseToSeries('39', 'curator/lesson', updateCourseSeries, 'deleted-unit')

      const lastUnitAdded = {
        courses: ['curator/intro', 'curator/practice', 'curator/lesson'],
        units: [
          { id: 'unit-1', title: 'Unit 1', courses: ['curator/intro'] },
          { id: 'unit-2', title: 'Unit 2', courses: ['curator/practice', 'curator/lesson'] }
        ]
      }
      expect(updateCourseSeries).toHaveBeenNthCalledWith(1, '39', lastUnitAdded)
      expect(updateCourseSeries).toHaveBeenNthCalledWith(2, '39', lastUnitAdded)
    })
  })
})
