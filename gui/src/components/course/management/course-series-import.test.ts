import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import * as seriesAPI from '@/apis/course-series'
import * as projectAPI from '@/apis/project'
import { ProjectType, Visibility, type ProjectData } from '@/apis/project'
import { createProjectRelease, type ProjectRelease } from '@/apis/project-release'
import { saveFile, saveFiles } from '@/models/common/cloud'
import { fromConfig, fromText, toText } from '@/models/common/file'
import { importCourseSeriesFile, CourseSeriesImportCleanupError } from './course-series-import'
import type { SeriesArchive } from './course-series-file'

vi.mock('@/apis/course-series')
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  addProject: vi.fn(),
  getProject: vi.fn(),
  isProjectNameTaken: vi.fn(),
  deleteProject: vi.fn()
}))
vi.mock('@/apis/project-release', () => ({ createProjectRelease: vi.fn(), generateReleaseName: () => 'v1.0.0' }))
vi.mock('@/models/common/cloud', async (original) => ({
  ...(await original<typeof import('@/models/common/cloud')>()),
  saveFile: vi.fn(),
  saveFiles: vi.fn()
}))

const owner = 'curator'
const options = { owner, target: null, newSeriesOrder: 70, createReleases: false }
const archivedCourse = {
  metadata: {
    type: ProjectType.GuidedCourse,
    displayName: 'Walk on the moon',
    description: 'A lesson',
    instructions: 'Use arrows',
    extraSettings: {},
    owner: 'source',
    name: 'ignore-this',
    id: 'old-id'
  },
  files: {
    'index.json': fromConfig('index.json', { entrypoint: '/editor/source/moon/sprites/Lita/code?view=2#part' }),
    'prompt.md': fromText('prompt.md', 'Take a step')
  }
}
function archive(): SeriesArchive {
  return {
    series: { kind: 'guided', title: 'Space', description: 'Into orbit', order: 34, thumbnail: null },
    courses: [{ project: archivedCourse }],
    units: []
  }
}
function fail(code: ApiExceptionCode) {
  return new ApiException(code, 'request rejected', { req: new Request('https://test.example/api') })
}
function mockServer() {
  const projects = new Map<string, ProjectData>()
  const series = new Map<string, seriesAPI.CourseSeries>()
  let sequence = 100
  function addProject(name: string, fields: Partial<ProjectData> = {}) {
    const project = {
      owner,
      name,
      id: String(sequence++),
      revision: 1,
      releaseCount: 0,
      updatedAt: 'before',
      type: ProjectType.GuidedCourse,
      ...fields
    } as ProjectData
    projects.set(name, project)
    return project
  }
  function addSeries(courseIDs: string[] = []) {
    const row: seriesAPI.CourseSeries = {
      id: '41',
      owner,
      kind: 'guided',
      title: 'Old series',
      description: '',
      thumbnail: 'old.webp',
      courseIDs,
      units: [],
      order: 17,
      createdAt: 'before',
      updatedAt: 'before'
    }
    series.set(row.id, row)
    return row
  }
  function detail(id: string): seriesAPI.CourseSeriesDetail {
    const row = series.get(id)!
    const courses = row.courseIDs.map((courseID) => {
      const { id, name, owner, type, displayName, thumbnail, createdAt, updatedAt } = [...projects.values()].find(
        (project) => project.id === courseID
      )!
      return { id, name, owner, type, displayName, thumbnail, createdAt, updatedAt } as seriesAPI.CourseSeriesProject
    })
    return { ...row, courses }
  }
  function patch(id: string, changes: seriesAPI.UpdateCourseSeriesParams) {
    const result = { ...series.get(id)!, ...changes, updatedAt: 'after' }
    series.set(id, result)
    return result
  }
  vi.mocked(projectAPI.isProjectNameTaken).mockImplementation(async (_, name) => projects.has(name))
  vi.mocked(projectAPI.addProject).mockImplementation(async (params) => {
    if (projects.has(params.name)) throw fail(ApiExceptionCode.errorInvalidArgs)
    return addProject(params.name, params as Partial<ProjectData>)
  })
  vi.mocked(projectAPI.getProject).mockImplementation(async (_, name) => {
    const result = projects.get(name)
    if (result == null) throw fail(ApiExceptionCode.errorNotFound)
    return result
  })
  vi.mocked(projectAPI.deleteProject).mockImplementation(async (_, name) => {
    projects.delete(name)
  })
  vi.mocked(createProjectRelease).mockImplementation(async (_, name, params) => {
    const project = projects.get(name)!
    const release: ProjectRelease = {
      id: 'release',
      name: params.name,
      description: params.description,
      thumbnail: project.thumbnail,
      files: project.files,
      projectFullName: `${owner}/${name}`,
      remixCount: 0,
      createdAt: 'now',
      updatedAt: 'now'
    }
    projects.set(name, { ...project, latestRelease: release, releaseCount: project.releaseCount + 1 })
    return release
  })
  vi.mocked(seriesAPI.addCourseSeries).mockImplementation(async (fields) => {
    const row = { ...addSeries(), ...fields }
    series.set(row.id, row)
    return row
  })
  vi.mocked(seriesAPI.getCourseSeries).mockImplementation(async (id) => detail(id))
  vi.mocked(seriesAPI.updateCourseSeries).mockImplementation(async (id, fields) => patch(id, fields))
  vi.mocked(seriesAPI.deleteCourseSeries).mockImplementation(async (id) => {
    series.delete(id)
  })
  vi.mocked(seriesAPI.listSignedInUserCourseSeries).mockImplementation(async () => ({
    total: series.size,
    data: [...series.values()]
  }))
  vi.mocked(saveFile).mockResolvedValue('saved-cover')
  vi.mocked(saveFiles).mockImplementation(async (files) => ({
    fileCollection: Object.fromEntries(
      await Promise.all(Object.entries(files).map(async ([path, file]) => [path, await toText(file!)]))
    ),
    fileCollectionHash: ''
  }))
  return { projects, series, addProject, addSeries, detail, patch }
}

describe('importing a course series', () => {
  beforeEach(() => vi.resetAllMocks())

  it('creates private course copies with all authored metadata, preserving names, lesson order and empty units', async () => {
    const server = mockServer()
    const original = server.addProject('orbit')
    const file = archive()
    file.courses = [
      { name: 'orbit', project: archivedCourse },
      { name: 'orbit-2', project: archivedCourse },
      { project: archivedCourse }
    ]
    file.units = [
      { title: 'Empty', courseCount: 0 },
      { title: 'First chapter', courseCount: 2 },
      { title: 'Last chapter', courseCount: 1 }
    ]
    const onCommit = vi.fn(() => expect(seriesAPI.updateCourseSeries).not.toHaveBeenCalled())
    const imported = await importCourseSeriesFile(file, { ...options, onCommit })
    expect(onCommit).toHaveBeenCalledOnce()
    const created = ['orbit-3', 'orbit-2', 'course-41-3'].map((name) => server.projects.get(name)!)
    expect(server.projects.get('orbit')).toBe(original)
    expect(imported).toMatchObject({
      title: 'Space',
      description: 'Into orbit',
      thumbnail: 'saved-cover',
      order: 34,
      courseIDs: created.map((p) => p.id)
    })
    expect(imported.units.map(({ title, courseIDs }) => [title, courseIDs])).toEqual([
      ['Empty', []],
      ['First chapter', imported.courseIDs.slice(0, 2)],
      ['Last chapter', imported.courseIDs.slice(2)]
    ])
    expect(created[0]).toMatchObject({
      owner,
      displayName: 'Walk on the moon',
      description: 'A lesson',
      instructions: 'Use arrows',
      extraSettings: {},
      type: ProjectType.GuidedCourse,
      visibility: Visibility.Private
    })
    expect(createProjectRelease).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    'copies a shared public example and rewrites both entrypoints when createReleases is %s',
    async (createReleases) => {
      const server = mockServer()
      const original = server.addProject('moon', { type: ProjectType.Game })
      const file = archive()
      file.projects = [
        {
          owner: 'SOURCE',
          name: 'moon',
          project: { metadata: { type: ProjectType.Game }, files: { 'main.spx': fromText('main.spx', 'onStart') } }
        }
      ]
      file.courses.push({ project: archivedCourse })
      const imported = await importCourseSeriesFile(file, { ...options, createReleases })
      expect(server.projects.get('moon')).toBe(original)
      expect(server.projects.get('moon-2')).toMatchObject({
        type: ProjectType.Game,
        visibility: Visibility.Public,
        releaseCount: 1
      })
      expect(createProjectRelease).toHaveBeenCalledTimes(createReleases ? 3 : 1)
      for (const { id, files, visibility, releaseCount } of server.projects.values()) {
        if (!imported.courseIDs.includes(id)) continue
        expect(JSON.parse(files['index.json'])).toEqual({
          entrypoint: '/editor/curator/moon-2/sprites/Lita/code?view=2#part'
        })
        expect(visibility).toBe(createReleases ? Visibility.Public : Visibility.Private)
        expect(releaseCount).toBe(createReleases ? 1 : 0)
      }
    }
  )

  it('recovers a committed replacement after a lost response and only then removes the old courses', async () => {
    const server = mockServer()
    const old = server.addProject('orbit')
    server.addSeries([old.id])
    vi.mocked(seriesAPI.updateCourseSeries).mockImplementationOnce(async (id, params) => {
      server.patch(id, params)
      throw new Error('lost response')
    })
    const imported = await importCourseSeriesFile(archive(), { ...options, target: server.detail('41') })
    expect(imported.order).toBe(17)
    expect(server.projects.has('orbit')).toBe(false)
    expect(imported.courseIDs).toEqual([server.projects.get('course-41-1')!.id])
  })

  it('rolls back newly created projects and the empty series when the commit did not take effect, then permits retry', async () => {
    const server = mockServer()
    vi.mocked(seriesAPI.updateCourseSeries).mockRejectedValueOnce(new Error('offline'))
    await expect(importCourseSeriesFile(archive(), options)).rejects.toThrow('offline')
    expect(server.projects.size).toBe(0)
    expect(server.series.size).toBe(0)
    await importCourseSeriesFile(archive(), options)
    expect([...server.projects.keys()]).toEqual(['course-41-1'])
  })

  it('preserves concurrent edits to the destination before commit', async () => {
    const server = mockServer()
    server.addSeries()
    const target = server.detail('41')
    server.patch('41', { title: 'Changed elsewhere' })
    await expect(importCourseSeriesFile(archive(), { ...options, target })).rejects.toThrow(
      'destination series changed'
    )
    expect(seriesAPI.updateCourseSeries).not.toHaveBeenCalled()
    expect(server.series.get('41')!.title).toBe('Changed elsewhere')
    expect(server.projects.size).toBe(0)
  })

  it('keeps projects if the outcome of the final write cannot be verified', async () => {
    const server = mockServer()
    vi.mocked(seriesAPI.updateCourseSeries).mockImplementationOnce(async () => {
      vi.mocked(seriesAPI.getCourseSeries).mockRejectedValueOnce(new Error('still offline'))
      throw new Error('lost response')
    })
    await expect(importCourseSeriesFile(archive(), options)).rejects.toThrow('Could not confirm the import')
    expect(server.projects.size).toBe(1)
    expect(seriesAPI.deleteCourseSeries).not.toHaveBeenCalled()
  })

  it('reports a successful replacement separately from cleanup of a concurrently changed old project', async () => {
    const server = mockServer()
    const old = server.addProject('orbit')
    server.addSeries([old.id])
    const target = server.detail('41')
    server.projects.set('orbit', { ...old, updatedAt: 'modified during import' })
    const error = await importCourseSeriesFile(archive(), { ...options, target }).catch((error: unknown) => error)
    expect(error).toBeInstanceOf(CourseSeriesImportCleanupError)
    expect((error as CourseSeriesImportCleanupError).series.title).toBe('Space')
    expect(server.projects.has('orbit')).toBe(true)
  })

  it('retains the example when the server may have created a Guided course but lost its receipt', async () => {
    const server = mockServer()
    const file = archive()
    file.projects = [{ owner: 'source', name: 'moon', project: { metadata: { type: ProjectType.Game }, files: {} } }]
    vi.mocked(projectAPI.addProject).mockImplementation(async (params) => {
      const result = server.addProject(params.name, params as Partial<ProjectData>)
      if (params.type === ProjectType.GuidedCourse) throw new Error('lost receipt')
      return result
    })
    await expect(importCourseSeriesFile(file, options)).rejects.toThrow('curator/course-41-1, curator/moon')
    expect([...server.projects.keys()]).toEqual(['moon', 'course-41-1'])
    expect(seriesAPI.updateCourseSeries).not.toHaveBeenCalled()
  })

  it('imports a Playground course without an entrypoint and uses the destination order when the package has none', async () => {
    const server = mockServer()
    const file = archive()
    file.series.kind = 'playground'
    delete file.series.order
    file.courses = [
      {
        project: {
          metadata: { type: ProjectType.PlaygroundCourse, displayName: 'Rocket' },
          files: { 'main_course.gox': fromText('main_course.gox', 'onStart') }
        }
      }
    ]
    const imported = await importCourseSeriesFile(file, { ...options, createReleases: true })
    expect(imported.order).toBe(options.newSeriesOrder)
    expect(server.projects.get('course-41-1')).toMatchObject({
      type: ProjectType.PlaygroundCourse,
      releaseCount: 1,
      files: { 'main_course.gox': 'onStart' }
    })
  })

  it.each([false, true])(
    'settles cancellation only after cleanup, including cleanup failure: %s',
    async (cleanupFails) => {
      const server = mockServer()
      const file = archive()
      file.courses.push({ project: archivedCourse })
      const ctrl = new AbortController()
      const onProgress = vi.fn((done: number) => {
        if (done === 1) ctrl.abort()
      })
      const onCommit = vi.fn()
      let cleanupStarted!: () => void
      let finishCleanup!: () => void
      const started = new Promise<void>((resolve) => {
        cleanupStarted = resolve
      })
      const allowed = new Promise<void>((resolve) => {
        finishCleanup = resolve
      })
      vi.mocked(projectAPI.deleteProject).mockImplementationOnce(async (_, name) => {
        cleanupStarted()
        await allowed
        if (cleanupFails) throw new Error('offline during rollback')
        server.projects.delete(name)
      })
      const settled = vi.fn()
      const outcome = importCourseSeriesFile(file, { ...options, onProgress, onCommit }, ctrl.signal).catch((error) => {
        settled()
        return error
      })
      await started
      expect(settled).not.toHaveBeenCalled()
      expect(onCommit).not.toHaveBeenCalled()
      expect(onProgress.mock.calls).toEqual([
        [0, 2],
        [1, 2]
      ])
      finishCleanup()
      const failure = await outcome
      if (cleanupFails) expect(failure.userMessage.en).toContain('curator/course-41-1')
      else expect(failure).toBe(ctrl.signal.reason)
    }
  )

  it('rejects a draft with no Guided starting path before creating published projects', async () => {
    mockServer()
    const file = archive()
    file.courses[0].project = {
      ...archivedCourse,
      files: { ...archivedCourse.files, 'index.json': fromConfig('index.json', { entrypoint: '' }) }
    }
    await expect(importCourseSeriesFile(file, { ...options, createReleases: true })).rejects.toThrow('starting path')
    expect(seriesAPI.addCourseSeries).not.toHaveBeenCalled()
  })
})
