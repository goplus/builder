import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionException } from '@/utils/exception'
import { stringifyDataUrl } from '@/utils/universal-url'
import { unzip, zip, type Unzipped } from '@/utils/zip'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import * as seriesAPI from '@/apis/course-series'
import * as projectAPI from '@/apis/project'
import { createProjectRelease, type ProjectRelease } from '@/apis/project-release'
import { getProject, ProjectType, Visibility, type ProjectData } from '@/apis/project'
import type { CourseSeries } from '@/apis/course-series'
import { cloudHelpers, saveFile, saveFiles } from '@/models/common/cloud'
import { fromConfig, fromText, toConfig, toText } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import type { SeriesWithCourses } from '@/stores/course-series'
import {
  exportCourseSeriesFile,
  readCourseSeriesFile,
  importCourseSeriesFile,
  getGuidedExample,
  rewriteGuidedExample,
  type CourseSeriesFileProgress,
  type SeriesArchive
} from './course-series-file'

vi.mock('@/apis/course-series')
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  addProject: vi.fn(),
  getProject: vi.fn(),
  isProjectNameTaken: vi.fn(),
  deleteProject: vi.fn()
}))
vi.mock('@/apis/project-release', () => ({ createProjectRelease: vi.fn() }))
vi.mock('@/models/project', () => ({ generateReleaseName: () => 'v1.0.0' }))
vi.mock('@/models/common/cloud', async (original) => ({
  ...(await original<typeof import('@/models/common/cloud')>()),
  saveFile: vi.fn(),
  saveFiles: vi.fn()
}))

const createdAt = '2026-01-01T00:00:00Z'
const thumbnail = 'data:image/png;base64,AP9/'
const binary = [0, 255, 127]
const prompt = '保留两行之间的空行。  \r\n\r\n下一步 ✨\n'
const toURL = (text: string) => stringifyDataUrl('text/plain', text)
const configURL = (config: unknown) => stringifyDataUrl('application/json', JSON.stringify(config))

function makeProject<T extends ProjectType>(
  name: string,
  type: T,
  files: ProjectData['files']
): ProjectData & { type: T } {
  return {
    id: name,
    owner: 'curator',
    name,
    type,
    files,
    displayName: 'Title ' + name,
    thumbnail,
    description: 'Description',
    instructions: 'Instructions',
    extraSettings: {},
    visibility: Visibility.Public,
    createdAt,
    updatedAt: createdAt,
    revision: 2,
    remixedFrom: null,
    latestRelease: null,
    viewCount: 0,
    likeCount: 0,
    releaseCount: 0,
    remixCount: 0
  }
}

function makeSeries(kind: CourseSeries['kind'], courses: ProjectData[]): CourseSeries {
  return {
    id: '42',
    owner: 'curator',
    kind,
    title: 'Series',
    description: '系列说明',
    thumbnail,
    order: -9,
    courses: courses.map((c) => `${c.owner}/${c.name}`),
    units: [],
    createdAt,
    updatedAt: createdAt
  }
}

function installProjects(projects: ProjectData[]) {
  vi.mocked(getProject).mockImplementation(async (owner, name) => {
    const project = projects.find(
      (p) => p.owner.toLowerCase() === owner.toLowerCase() && p.name.toLowerCase() === name.toLowerCase()
    )
    if (project == null) throw new Error('Unexpected cloud project ' + owner + '/' + name)
    return project
  })
}

function makeGuided(name: string, entrypoint: string) {
  return makeProject(name, ProjectType.GuidedCourse, {
    'index.json': configURL({ entrypoint }),
    'prompt.md': toURL(prompt)
  })
}

function releaseOf(project: ProjectData, files: ProjectData['files']): NonNullable<ProjectData['latestRelease']> {
  return {
    id: '1',
    createdAt,
    updatedAt: createdAt,
    projectFullName: project.owner + '/' + project.name,
    name: 'v1.0.0',
    description: '',
    files,
    thumbnail,
    remixCount: 0
  }
}

beforeEach(() => {
  vi.mocked(getProject).mockReset()
  cloudHelpers.setConfig({ baseUrl: 'https://files.example.test', bucket: 'test' })
})

describe('v4 course series archive', () => {
  it('packages working Guided courses and each referenced game once, with the same contents learners open', async () => {
    const entrypoint = '/editor/curator/Lita/sprites/Lita/code?tab=1#help'
    const intro = makeGuided('intro', entrypoint)
    const review = makeGuided('review', '/editor/CURATOR/lita/stage/code')
    intro.latestRelease = releaseOf(intro, {
      'index.json': configURL({ entrypoint: '/stale' }),
      'prompt.md': toURL('Old prompt')
    })
    const game = makeProject('Lita', ProjectType.Game, { 'main.spx': toURL('working copy') })
    game.latestRelease = releaseOf(game, { 'main.spx': toURL('published game') })
    installProjects([intro, review, game])
    const series = makeSeries('guided', [review, intro])
    series.units = [
      { id: 'a', title: 'Empty', courses: [] },
      { id: 'b', title: 'Lessons', courses: series.courses }
    ]
    const onProgress = vi.fn()
    const file = await exportCourseSeriesFile(series, { onProgress })
    expect(onProgress.mock.calls).toEqual([
      [{ step: 'read', done: 0, total: 0, files: null }],
      [{ step: 'download', done: 0, total: 2, files: null }],
      [{ step: 'download', done: 1, total: 3, files: null }],
      [{ step: 'download', done: 2, total: 3, files: null }],
      [{ step: 'download', done: 3, total: 3, files: null }],
      [{ step: 'pack', done: 0, total: 0, files: null }]
    ])
    expect(file.name).toBe('Series.xbcs.zip')
    const entries = await unzip(new Uint8Array(await file.arrayBuffer()))
    const manifest = JSON.parse(new TextDecoder().decode(entries['course-series.json']))
    expect(manifest).toEqual({
      format: 'xbuilder-course-series',
      version: 4,
      courseSeries: {
        kind: 'guided',
        title: 'Series',
        description: '系列说明',
        order: -9,
        thumbnail: { path: 'thumbnails/course-series.png' }
      },
      courses: [
        { owner: 'curator', name: 'review', path: 'courses/0.xbp' },
        { owner: 'curator', name: 'intro', path: 'courses/1.xbp' }
      ],
      units: [
        { title: 'Empty', courseCount: 0 },
        { title: 'Lessons', courseCount: 2 }
      ],
      projects: [{ owner: 'CURATOR', name: 'lita', path: 'projects/0.xbp' }]
    })
    const collection = await readCourseSeriesFile(file)
    expect(collection.courses.map((c) => c.name)).toEqual(['review', 'intro'])
    const course = collection.courses[1].project
    expect(course.metadata).toMatchObject({
      type: ProjectType.GuidedCourse,
      displayName: 'Title intro',
      description: 'Description',
      instructions: 'Instructions'
    })
    expect(course.metadata.owner).toBeUndefined()
    expect(course.metadata.thumbnail?.type).toBe('image/png')
    expect(collection.series.thumbnail?.type).toBe('image/png')
    expect(Array.from(new Uint8Array(await collection.series.thumbnail!.arrayBuffer()))).toEqual(binary)
    expect(await toConfig(course.files['index.json']!)).toEqual({ entrypoint })
    expect(await toText(course.files['prompt.md']!)).toBe(prompt)
    expect(collection.projects).toHaveLength(1)
    expect(await toText(collection.projects[0].project.files['main.spx']!)).toBe('published game')
    expect(getProject).toHaveBeenCalledTimes(3)
    expect(collection.units).toEqual([
      { title: 'Empty', courseCount: 0 },
      { title: 'Lessons', courseCount: 2 }
    ])
  })

  it('round-trips Playground code, linked video bytes, embedded exercise, and additional files', async () => {
    const videoPath = 'assets/videos/story/story.webm'
    const code = 'onStart => { showVideo "story" }'
    const config = { project: { type: 'spx', root: 'practice' }, inEditorPath: '/stage/code', copilotContext: '你好' }
    const course = makeProject('watch', ProjectType.PlaygroundCourse, {
      'index.json': configURL(config),
      'main_course.gox': toURL(code),
      'practice/assets/index.json': configURL({}),
      'practice/main.spx': toURL('onStart => {}'),
      'assets/videos/story/index.json': configURL({ path: 'story.webm', builder_id: 'story' }),
      [videoPath]: 'data:video/webm;base64,AP9/',
      'notes/说明.md': toURL('附注')
    })
    installProjects([course])
    const collection = await readCourseSeriesFile(await exportCourseSeriesFile(makeSeries('playground', [course])))
    const files = collection.courses[0].project.files
    expect(Object.keys(files).sort()).toEqual(Object.keys(course.files).sort())
    expect(await toConfig(files['index.json']!)).toEqual(config)
    expect(await toText(files['main_course.gox']!)).toBe(code)
    expect(await toText(files['practice/main.spx']!)).toBe('onStart => {}')
    expect(await toConfig(files['assets/videos/story/index.json']!)).toMatchObject({ path: 'story.webm' })
    expect(Array.from(new Uint8Array(await files[videoPath]!.arrayBuffer()))).toEqual(binary)
    expect(collection.units).toEqual([])
    expect(collection.projects).toEqual([])
  })

  const coursePath = 'courses/0.xbp'
  const seriesManifest = {
    format: 'xbuilder-course-series',
    version: 4,
    courseSeries: { kind: 'guided', title: 'Migrated', description: '', thumbnail: null },
    courses: [{ path: coursePath }]
  }
  async function makeArchive(manifest: unknown, entries: Unzipped = {}) {
    const bytes = await zip({ ...entries, 'course-series.json': new TextEncoder().encode(JSON.stringify(manifest)) })
    return new File([bytes], 'series.xbcs.zip')
  }
  async function guidedEntry(entrypoint = '/community') {
    const xbp = await xbpHelpers.save({
      metadata: { type: ProjectType.GuidedCourse },
      files: { 'index.json': fromConfig('index.json', { entrypoint }), 'prompt.md': fromText('prompt.md', prompt) }
    })
    return { [coursePath]: new Uint8Array(await xbp.arrayBuffer()) }
  }
  it('reads migrated packages without source project identity or series priority', async () => {
    const archive = await readCourseSeriesFile(await makeArchive(seriesManifest, await guidedEntry()))
    expect(archive.courses).toHaveLength(1)
    expect(archive.courses[0].name).toBeUndefined()
    expect(archive.series).toEqual({ kind: 'guided', title: 'Migrated', description: '', thumbnail: null })
    expect(archive.units).toEqual([])
    expect(archive.projects).toEqual([])
  })
  it('rejects a second copy of the same referenced sample game', async () => {
    const entries = await guidedEntry('/editor/alice/Lita')
    const game = await xbpHelpers.save({ metadata: { type: ProjectType.Game }, files: {} })
    const bytes = new Uint8Array(await game.arrayBuffer())
    const projects = [
      { owner: 'alice', name: 'Lita', path: 'projects/0.xbp' },
      { owner: 'ALICE', name: 'lita', path: 'projects/1.xbp' }
    ]
    const file = await makeArchive(
      { ...seriesManifest, projects },
      { ...entries, 'projects/0.xbp': bytes, 'projects/1.xbp': bytes }
    )
    await expect(readCourseSeriesFile(file)).rejects.toMatchObject({
      userMessage: { en: expect.stringContaining('Unexpected sample project ALICE/lita') }
    })
  })
  it('rejects missing sample games, mismatched course types, and inconsistent unit counts', async () => {
    const entries = await guidedEntry('/editor/alice/Lita/stage/code')
    await expect(readCourseSeriesFile(await makeArchive(seriesManifest, entries))).rejects.toMatchObject({
      userMessage: { en: expect.stringContaining('Missing sample projects: alice/Lita') }
    })
    await expect(
      readCourseSeriesFile(
        await makeArchive(
          { ...seriesManifest, courseSeries: { ...seriesManifest.courseSeries, kind: 'playground' } },
          entries
        )
      )
    ).rejects.toMatchObject({ userMessage: { en: expect.stringContaining('Expected a playground-course') } })
    await expect(
      readCourseSeriesFile(await makeArchive({ ...seriesManifest, units: [{ title: 'A', courseCount: 2 }] }, entries))
    ).rejects.toMatchObject({ userMessage: { en: expect.stringContaining('unit course counts') } })
  })
  it('identifies unsupported versions and missing XBP entries before import', async () => {
    await expect(readCourseSeriesFile(await makeArchive({ ...seriesManifest, version: 3 }))).rejects.toMatchObject({
      userMessage: { en: 'Unsupported course series file format' }
    })
    await expect(readCourseSeriesFile(await makeArchive(seriesManifest))).rejects.toMatchObject({
      userMessage: { en: 'Missing file: ' + coursePath }
    })
  })
  it('returns cancellation without treating it as a damaged file', async () => {
    const signal = AbortSignal.abort(new Error('Cancelled by user'))
    await expect(readCourseSeriesFile(new File([], 'invalid'), { signal })).rejects.toBe(signal.reason)
    await expect(exportCourseSeriesFile(makeSeries('guided', []), { signal })).rejects.toBe(signal.reason)
  })
})

const owner = 'curator'
const options = { owner, target: null, newSeriesOrder: 70, createReleases: false }
function archive(entrypoint = '/tutorials'): SeriesArchive {
  const project = {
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
      'index.json': fromConfig('index.json', { entrypoint }),
      'prompt.md': fromText('prompt.md', 'Take a step')
    }
  }
  return {
    series: { kind: 'guided', title: 'Space', description: 'Into orbit', order: 34, thumbnail: null },
    courses: [{ project }],
    units: [],
    projects: []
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
  function addSeries(courses: string[] = []) {
    const row: seriesAPI.CourseSeries = {
      id: '41',
      owner,
      kind: 'guided',
      title: 'Old series',
      description: '',
      thumbnail: 'old.webp',
      courses,
      units: [],
      order: 17,
      createdAt: 'before',
      updatedAt: 'before'
    }
    series.set(row.id, row)
    return row
  }
  function detail(id: string): SeriesWithCourses {
    const row = series.get(id)!
    const courses = row.courses.map((fullName) => projects.get(projectAPI.parseProjectFullName(fullName).project)!)
    return { series: row, courses }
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
    if (params.expectedProjectRevision !== project.revision) throw fail(ApiExceptionCode.errorProjectStateMismatch)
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
    const revision = project.revision + 1
    projects.set(name, { ...project, revision, latestRelease: release, releaseCount: project.releaseCount + 1 })
    return { ...release, projectRevision: revision }
  })
  vi.mocked(seriesAPI.addCourseSeries).mockImplementation(async (fields) => {
    const row = { ...addSeries(), ...fields }
    series.set(row.id, row)
    return row
  })
  vi.mocked(seriesAPI.getCourseSeries).mockImplementation(async (id) => series.get(id)!)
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
    const { project } = file.courses[0]
    file.courses = [{ name: 'orbit', project }, { name: 'orbit-2', project }, { project }]
    file.units = [
      { title: 'Empty', courseCount: 0 },
      { title: 'First chapter', courseCount: 2 },
      { title: 'Last chapter', courseCount: 1 }
    ]
    const onProgress = vi.fn(({ step }: CourseSeriesFileProgress) => {
      if (step === 'commit') expect(seriesAPI.updateCourseSeries).not.toHaveBeenCalled()
    })
    const { series: imported, retainedProjects } = await importCourseSeriesFile(file, { ...options, onProgress })
    expect(retainedProjects).toEqual([])
    expect(onProgress).toHaveBeenCalledWith({ step: 'commit', done: 0, total: 0, files: null })
    const created = ['orbit-3', 'orbit-2', 'course-41-3'].map((name) => server.projects.get(name)!)
    expect(server.projects.get('orbit')).toBe(original)
    expect(imported).toMatchObject({
      title: 'Space',
      description: 'Into orbit',
      thumbnail: 'saved-cover',
      order: 34,
      courses: created.map((p) => `${p.owner}/${p.name}`)
    })
    expect(imported.units.map(({ title, courses }) => [title, courses])).toEqual([
      ['Empty', []],
      ['First chapter', imported.courses.slice(0, 2)],
      ['Last chapter', imported.courses.slice(2)]
    ])
    expect(created[0]).toMatchObject({
      owner,
      displayName: 'Walk on the moon',
      description: 'A lesson',
      instructions: 'Use arrows',
      extraSettings: {},
      type: ProjectType.GuidedCourse,
      visibility: Visibility.Private,
      files: { 'index.json': expect.stringContaining('/tutorials') }
    })
    expect(createProjectRelease).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    'copies a shared public example and rewrites both entrypoints when createReleases is %s',
    async (createReleases) => {
      const server = mockServer()
      const original = server.addProject('moon', { type: ProjectType.Game })
      const file = archive('/editor/source/moon/sprites/Lita/code?view=2#part')
      file.projects = [
        {
          owner: 'SOURCE',
          name: 'moon',
          project: { metadata: { type: ProjectType.Game }, files: { 'main.spx': fromText('main.spx', 'onStart') } }
        }
      ]
      file.courses.push(file.courses[0])
      const { series: imported } = await importCourseSeriesFile(file, { ...options, createReleases })
      expect(server.projects.get('moon')).toBe(original)
      expect(server.projects.get('moon-2')).toMatchObject({
        type: ProjectType.Game,
        visibility: Visibility.Public,
        releaseCount: 1
      })
      expect(createProjectRelease).toHaveBeenCalledTimes(createReleases ? 3 : 1)
      for (const { owner, name, files, visibility, releaseCount } of server.projects.values()) {
        if (!imported.courses.includes(`${owner}/${name}`)) continue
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
    server.addSeries([`${old.owner}/${old.name}`])
    vi.mocked(seriesAPI.updateCourseSeries).mockImplementationOnce(async (id, params) => {
      server.patch(id, params)
      throw new Error('lost response')
    })
    const { series: imported } = await importCourseSeriesFile(archive(), { ...options, target: server.detail('41') })
    expect(imported.order).toBe(17)
    expect(server.projects.has('orbit')).toBe(false)
    expect(imported.courses).toEqual(['curator/course-41-1'])
  })

  it('rolls back newly created projects and the empty series when the commit did not take effect, then permits retry', async () => {
    const server = mockServer()
    vi.mocked(seriesAPI.updateCourseSeries).mockRejectedValueOnce(new Error('offline'))
    await expect(importCourseSeriesFile(archive(), { ...options, createReleases: true })).rejects.toThrow('offline')
    expect(server.projects.size).toBe(0)
    expect(server.series.size).toBe(0)
    await importCourseSeriesFile(archive(), options)
    expect([...server.projects.keys()]).toEqual(['course-41-1'])
  })

  it.each([false, true])(
    'only rolls back its own revision after a lost release response (edited: %s)',
    async (edited) => {
      const server = mockServer()
      const publish = vi.mocked(createProjectRelease).getMockImplementation()!
      vi.mocked(createProjectRelease).mockImplementationOnce(async (owner, name, params) => {
        await publish(owner, name, params)
        if (edited) {
          const project = server.projects.get(name)!
          server.projects.set(name, { ...project, revision: project.revision + 1, displayName: 'Edited elsewhere' })
        }
        throw new Error('lost release response')
      })
      vi.mocked(seriesAPI.updateCourseSeries).mockRejectedValueOnce(new Error('cannot save series'))
      const name = 'course-41-1'
      await expect(importCourseSeriesFile(archive(), { ...options, createReleases: true })).rejects.toThrow(
        edited ? `curator/${name}` : 'cannot save series'
      )
      expect(server.projects.has(name)).toBe(edited)
    }
  )

  it('rejects a replacement when separate reads disagree about which projects would be deleted', async () => {
    const server = mockServer()
    server.addProject('old')
    server.addSeries(['curator/old'])
    const target = { ...server.detail('41'), courses: [server.addProject('other')] }
    await expect(importCourseSeriesFile(archive(), { ...options, target })).rejects.toThrow('Reopen the import')
    expect(projectAPI.addProject).not.toHaveBeenCalled()
    expect(projectAPI.deleteProject).not.toHaveBeenCalled()
    expect(seriesAPI.updateCourseSeries).not.toHaveBeenCalled()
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
    server.addSeries([`${old.owner}/${old.name}`])
    const target = server.detail('41')
    server.projects.set('orbit', { ...old, updatedAt: 'modified during import' })
    const { series, retainedProjects } = await importCourseSeriesFile(archive(), { ...options, target })
    expect(series.title).toBe('Space')
    expect(retainedProjects).toEqual(['curator/orbit'])
    expect(server.projects.has('orbit')).toBe(true)
  })

  it('retains the example when the server may have created a Guided course but lost its receipt', async () => {
    const server = mockServer()
    const file = archive('/editor/source/moon')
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
          files: {
            'main_course.gox': fromText('main_course.gox', 'onStart'),
            'practice/main.spx': fromText('main.spx', 'onStart')
          }
        }
      }
    ]
    const onProgress = vi.fn()
    const upload = vi.mocked(saveFiles).getMockImplementation()!
    vi.mocked(saveFiles).mockImplementationOnce(async (files, signal, reporter) => {
      reporter?.report(0.5)
      expect(onProgress).toHaveBeenLastCalledWith({
        step: 'upload',
        done: 0,
        total: 1,
        files: { done: 1, total: 2 }
      })
      expect(projectAPI.addProject).not.toHaveBeenCalled()
      const saved = await upload(files, signal)
      reporter?.report(1)
      return saved
    })
    const { series: imported } = await importCourseSeriesFile(file, { ...options, createReleases: true, onProgress })
    expect(onProgress).toHaveBeenCalledWith({ step: 'upload', done: 1, total: 1, files: { done: 2, total: 2 } })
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
      file.courses.push(file.courses[0])
      const ctrl = new AbortController()
      const onProgress = vi.fn(({ step, done }: CourseSeriesFileProgress) => {
        if (step === 'upload' && done === 1) ctrl.abort()
      })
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
      const outcome = importCourseSeriesFile(file, { ...options, signal: ctrl.signal, onProgress }).catch((error) => {
        settled()
        return error
      })
      await started
      expect(settled).not.toHaveBeenCalled()
      expect(onProgress.mock.calls).toEqual([
        [{ step: 'upload', done: 0, total: 2, files: null }],
        [{ step: 'upload', done: 1, total: 2, files: null }],
        [{ step: 'undo', done: 0, total: 1, files: null }]
      ])
      finishCleanup()
      const failure = await outcome
      if (cleanupFails) expect(failure.userMessage.en).toContain('curator/course-41-1')
      else expect(failure).toBe(ctrl.signal.reason)
    }
  )

  it('reports an unconfirmed example project without marking rollback done while removing earlier examples', async () => {
    const server = mockServer()
    const file = archive('/editor/source/moon')
    file.projects = [
      { owner: 'source', name: 'moon', project: { metadata: { type: ProjectType.Game }, files: {} } },
      { owner: 'source', name: 'mars', project: { metadata: { type: ProjectType.Game }, files: {} } }
    ]
    vi.mocked(projectAPI.addProject).mockImplementation(async (params) => {
      const result = server.addProject(params.name, params as Partial<ProjectData>)
      if (params.name === 'mars') throw new Error('lost receipt')
      return result
    })
    const onProgress = vi.fn()
    await expect(importCourseSeriesFile(file, { ...options, onProgress })).rejects.toThrow('curator/mars')
    expect([...server.projects.keys()]).toEqual(['mars'])
    expect(server.series.size).toBe(0)
    expect(onProgress).not.toHaveBeenCalledWith({ step: 'undo', done: 1, total: 1, files: null })
  })

  it('reports cancellation after cleanup when an aborted upload fails with ActionException', async () => {
    const server = mockServer()
    const file = archive()
    file.courses.push(file.courses[0])
    const ctrl = new AbortController()
    const onProgress = vi.fn()
    const upload = vi.mocked(saveFiles).getMockImplementation()!
    vi.mocked(saveFiles)
      .mockImplementationOnce(upload)
      .mockImplementationOnce(async () => {
        ctrl.abort(new Error('Cancelled by user'))
        throw new ActionException(new DOMException('Aborted', 'AbortError'), {
          en: 'Failed to save file',
          zh: '保存文件失败'
        })
      })

    const failure = await importCourseSeriesFile(file, { ...options, signal: ctrl.signal, onProgress }).catch(
      (error) => error
    )
    expect(failure).toBe(ctrl.signal.reason)
    expect(server.projects.size).toBe(0)
    expect(server.series.size).toBe(0)
    expect(onProgress).toHaveBeenLastCalledWith({ step: 'undo', done: 1, total: 1, files: null })
  })

  it('creates the first release for a Guided course without a starting path', async () => {
    mockServer()
    const file = archive('')
    const { series } = await importCourseSeriesFile(file, { ...options, createReleases: true })
    expect(series.courses).toHaveLength(file.courses.length)
    expect(createProjectRelease).toHaveBeenCalledTimes(file.courses.length)
  })
})

describe('Guided example projects', () => {
  it('resolves editor paths and moves only their project identity', async () => {
    const entrypoint = '/editor/author/Moon%20Game/sprites/Lita/code?tab=1#intro'
    expect(getGuidedExample(entrypoint)).toEqual({ owner: 'author', name: 'Moon Game' })
    const files = {
      'index.json': fromConfig('index.json', { entrypoint }),
      'prompt.md': fromText('prompt.md', entrypoint)
    }
    const project = { metadata: {}, files }
    const moved = await rewriteGuidedExample(
      project,
      new Map([['author/moon game', { owner: 'reader', name: 'Moon Game-2' }]])
    )
    expect(await toConfig(moved.files['index.json']!)).toEqual({
      entrypoint: '/editor/reader/Moon%20Game-2/sprites/Lita/code?tab=1#intro'
    })
    expect(moved.files['prompt.md']).toBe(files['prompt.md'])
  })

  it.each([
    '/',
    '/explore',
    '/editor/author',
    '/editor/author/foo%',
    '/project/author/example',
    '//example.org/editor/author/example'
  ])('keeps the original starting page %s', (entrypoint) => expect(getGuidedExample(entrypoint)).toBeNull())
})
