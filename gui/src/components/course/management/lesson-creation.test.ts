import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DefaultException } from '@/utils/exception'
import { ProjectType, Visibility, type AddProjectParams } from '@/apis/project'
import type { Course } from '@/apis/course'
import { insertLessonIntoCourse, LessonCreation } from './lesson-creation'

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

describe('duplicate lesson', () => {
  it('inserts after the source in an undivided course', async () => {
    getCourse.mockResolvedValue(makeCourse('39', ['curator/intro', 'curator/end']))
    const creation = new LessonCreation('39', updateCourse, { afterLesson: 'curator/intro' })
    await creation.run(async () => params)
    expect(updateCourse).toHaveBeenCalledWith('39', { lessons: ['curator/intro', 'curator/lesson', 'curator/end'] })
  })

  it('does not append elsewhere when the source is gone', async () => {
    const creation = new LessonCreation('39', updateCourse, { afterLesson: 'curator/gone' })
    await expect(creation.run(async () => params)).rejects.toMatchObject({
      userMessage: {
        en: expect.stringMatching(/^the project was created.*original lesson.*Cancel/),
        zh: expect.stringMatching(/项目已创建.*原课.*取消/)
      }
    })
    expect(deleteProject).not.toHaveBeenCalled()
    expect(updateCourse).not.toHaveBeenCalled()
    await creation.abandon()
    expect(deleteProject).toHaveBeenCalledWith('curator', 'lesson')
  })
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
    updateCourse.mockRejectedValueOnce(new DefaultException({ en: 'network error', zh: '网络错误' }))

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

describe('insertLessonIntoCourse', () => {
  it('appends to the latest lesson list without changing other course fields', async () => {
    // Someone added practice after the page was loaded; the list the page saw would have dropped it.
    getCourse.mockResolvedValue(makeCourse('39', ['curator/intro', 'curator/practice']))

    const updated = await insertLessonIntoCourse('39', 'curator/lesson', updateCourse)

    expect(updateCourse).toHaveBeenCalledWith('39', {
      lessons: ['curator/intro', 'curator/practice', 'curator/lesson']
    })
    expect(updated.lessons).toEqual(['curator/intro', 'curator/practice', 'curator/lesson'])
  })

  it('writes nothing when the lesson is already in the course', async () => {
    // A retry after a response that never arrived: the first attempt did go through.
    getCourse.mockResolvedValue(makeCourse('39', ['curator/intro', 'curator/lesson']))

    const current = await insertLessonIntoCourse('39', 'curator/lesson', updateCourse)

    expect(updateCourse).not.toHaveBeenCalled()
    expect(current.lessons).toEqual(['curator/intro', 'curator/lesson'])
  })

  it('rejects a specified unit when the course no longer has units', async () => {
    const creation = new LessonCreation('39', updateCourse, { unit: 'deleted-unit' })
    await expect(creation.run(async () => params)).rejects.toMatchObject({
      userMessage: {
        en: expect.stringMatching(/^the project was created.*selected unit.*Cancel/),
        zh: expect.stringMatching(/项目已创建.*指定的单元.*取消/)
      }
    })
    expect(deleteProject).not.toHaveBeenCalled()
    expect(updateCourse).not.toHaveBeenCalled()
    await creation.abandon()
    expect(deleteProject).toHaveBeenCalledWith('curator', 'lesson')
  })

  describe('in a course divided into units', () => {
    const units = [
      { id: 'unit-1', title: 'Unit 1', lessons: ['curator/intro'] },
      { id: 'unit-2', title: 'Unit 2', lessons: ['curator/practice'] }
    ]
    beforeEach(() => getCourse.mockResolvedValue(makeCourse('39', ['curator/intro', 'curator/practice'], units)))

    it('keeps the copy next to the source in its current unit', async () => {
      await insertLessonIntoCourse('39', 'curator/lesson', updateCourse, { afterLesson: 'curator/intro' })
      expect(updateCourse).toHaveBeenCalledWith('39', {
        lessons: ['curator/intro', 'curator/lesson', 'curator/practice'],
        units: [{ ...units[0], lessons: ['curator/intro', 'curator/lesson'] }, units[1]]
      })
    })

    it('adds a lesson at the end of the unit it is created in', async () => {
      await insertLessonIntoCourse('39', 'curator/lesson', updateCourse, { unit: 'unit-1' })

      expect(updateCourse).toHaveBeenCalledWith('39', {
        lessons: ['curator/intro', 'curator/lesson', 'curator/practice'],
        units: [
          { id: 'unit-1', title: 'Unit 1', lessons: ['curator/intro', 'curator/lesson'] },
          { id: 'unit-2', title: 'Unit 2', lessons: ['curator/practice'] }
        ]
      })
    })

    it('appends to the last unit at the end of the course', async () => {
      await insertLessonIntoCourse('39', 'curator/lesson', updateCourse, 'end')
      expect(updateCourse).toHaveBeenCalledWith('39', {
        lessons: ['curator/intro', 'curator/practice', 'curator/lesson'],
        units: [units[0], { ...units[1], lessons: ['curator/practice', 'curator/lesson'] }]
      })
    })

    it('does not fall back to the last unit when the selected unit is gone', async () => {
      await expect(
        insertLessonIntoCourse('39', 'curator/lesson', updateCourse, { unit: 'deleted-unit' })
      ).rejects.toThrow('selected unit')
      expect(updateCourse).not.toHaveBeenCalled()
    })
  })
})
