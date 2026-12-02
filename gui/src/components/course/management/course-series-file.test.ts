import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getProject, ProjectType, Visibility, type ProjectData } from '@/apis/project'
import type { CourseSeriesDetail, CourseSeriesProject } from '@/apis/course-series'
import { stringifyDataUrl } from '@/utils/universal-url'
import { unzip, zip, type Unzipped } from '@/utils/zip'
import { cloudHelpers } from '@/models/common/cloud'
import { fromConfig, fromText, toConfig, toText } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { exportCourseSeriesFile, readCourseSeriesFile } from './course-series-file'

vi.mock('@/apis/project', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project')>()),
  getProject: vi.fn()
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

function makeSeries(kind: CourseSeriesDetail['kind'], courses: CourseSeriesProject[]): CourseSeriesDetail {
  return {
    id: '42',
    owner: 'curator',
    kind,
    title: 'Series',
    description: '系列说明',
    thumbnail,
    order: -9,
    courseIDs: courses.map((c) => c.id),
    courses,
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
    'index.json': configURL({ entrypoint, futureField: 17 }),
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
      { id: 'a', title: 'Empty', courseIDs: [] },
      { id: 'b', title: 'Lessons', courseIDs: series.courseIDs }
    ]
    const onProgress = vi.fn()
    const file = await exportCourseSeriesFile(series, undefined, onProgress)
    expect(onProgress.mock.calls).toEqual([
      [0, 2],
      [1, 3],
      [2, 3],
      [3, 3]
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
    expect(await toConfig(course.files['index.json']!)).toEqual({ entrypoint, futureField: 17 })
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
    await expect(readCourseSeriesFile(new File([], 'invalid'), signal)).rejects.toBe(signal.reason)
    await expect(exportCourseSeriesFile(makeSeries('guided', []), signal)).rejects.toBe(signal.reason)
  })
})
