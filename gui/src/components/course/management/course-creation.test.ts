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

function makeSeries(id: string, courseIDs: string[], units: CourseSeries['units'] = []): CourseSeries {
  return {
    id,
    owner: 'curator',
    kind: 'guided',
    title: `Series ${id}`,
    thumbnail: 'kodo://bucket/thumbnail',
    description: '',
    courseIDs,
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
  getCourseSeries.mockReset().mockResolvedValue(makeSeries('39', ['2337']))
  updateCourseSeries
    .mockReset()
    .mockImplementation(async (id: string, patch: Partial<CourseSeries>) => ({ ...makeSeries(id, []), ...patch }))
})

describe('CourseCreation', () => {
  it('creates the course and puts it at the end of its series', async () => {
    const creation = new CourseCreation('39', updateCourseSeries)

    const result = await creation.run(async () => params)

    expect(addProject).toHaveBeenCalledWith(params)
    expect(updateCourseSeries).toHaveBeenCalledWith('39', { courseIDs: ['2337', '2345'] })
    expect(result.course).toBe(course)
    expect(result.courseSeries.courseIDs).toEqual(['2337', '2345'])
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
    getCourseSeries.mockResolvedValueOnce(makeSeries('39', ['2337', course.id]))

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
    // Someone added 2340 after the page was loaded; the list the page saw would have dropped it.
    getCourseSeries.mockResolvedValue(makeSeries('39', ['2337', '2340']))

    const updated = await appendCourseToSeries('39', '2345', updateCourseSeries)

    expect(updateCourseSeries).toHaveBeenCalledWith('39', { courseIDs: ['2337', '2340', '2345'] })
    expect(updated.courseIDs).toEqual(['2337', '2340', '2345'])
  })

  it('writes nothing when the course is already in the series', async () => {
    // A retry after a response that never arrived: the first attempt did go through.
    getCourseSeries.mockResolvedValue(makeSeries('39', ['2337', '2345']))

    const current = await appendCourseToSeries('39', '2345', updateCourseSeries)

    expect(updateCourseSeries).not.toHaveBeenCalled()
    expect(current.courseIDs).toEqual(['2337', '2345'])
  })

  describe('in a series divided into units', () => {
    const units = [
      { id: 'unit-1', title: 'Unit 1', courseIDs: ['2337'] },
      { id: 'unit-2', title: 'Unit 2', courseIDs: ['2340'] }
    ]
    beforeEach(() => getCourseSeries.mockResolvedValue(makeSeries('39', ['2337', '2340'], units)))

    it('adds a course at the end of the unit it is created in', async () => {
      await appendCourseToSeries('39', '2345', updateCourseSeries, 'unit-1')

      expect(updateCourseSeries).toHaveBeenCalledWith('39', {
        courseIDs: ['2337', '2345', '2340'],
        units: [
          { id: 'unit-1', title: 'Unit 1', courseIDs: ['2337', '2345'] },
          { id: 'unit-2', title: 'Unit 2', courseIDs: ['2340'] }
        ]
      })
    })

    it('adds a course at the end of the last unit when no unit is given, or the unit is gone', async () => {
      await appendCourseToSeries('39', '2345', updateCourseSeries)
      await appendCourseToSeries('39', '2345', updateCourseSeries, 'deleted-unit')

      const lastUnitAdded = {
        courseIDs: ['2337', '2340', '2345'],
        units: [
          { id: 'unit-1', title: 'Unit 1', courseIDs: ['2337'] },
          { id: 'unit-2', title: 'Unit 2', courseIDs: ['2340', '2345'] }
        ]
      }
      expect(updateCourseSeries).toHaveBeenNthCalledWith(1, '39', lastUnitAdded)
      expect(updateCourseSeries).toHaveBeenNthCalledWith(2, '39', lastUnitAdded)
    })
  })
})
