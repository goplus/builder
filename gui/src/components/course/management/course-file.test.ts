import { beforeEach, describe, expect, it, vi } from 'vitest'
import { initDayjs } from '@/setup/dayjs'
import { ActionException } from '@/utils/exception'
import { stringifyDataUrl } from '@/utils/universal-url'
import { unzip, zip, type Unzipped } from '@/utils/zip'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import * as courseAPI from '@/apis/course'
import * as projectAPI from '@/apis/project'
import { createProjectRelease, type ProjectRelease } from '@/apis/project-release'
import { getProject, ProjectType, Visibility, type ProjectRecordData } from '@/apis/project'
import type { Course } from '@/apis/course'
import { defaultProjectMetadata } from '@/models/project'
import { cloudFileHelpers, saveFile, saveFiles } from '@/models/common/cloud/file'
import { fromConfig, fromText, toConfig, toText } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { makeSignedInMock } from '@/stores/user/test'
import { CloudStorage } from '@/stores/cloud'
import type { CourseWithLessons } from '@/stores/course'
import {
  exportCourseFile,
  readCourseFile,
  importCourseFile,
  getGuidedExample,
  rewriteGuidedExample,
  type CourseFileProgress,
  type CourseArchive
} from './course-file'

initDayjs()

vi.mock('@/apis/course')
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  addProject: vi.fn(),
  getProject: vi.fn(),
  isProjectNameTaken: vi.fn(),
  deleteProject: vi.fn()
}))
vi.mock('@/apis/project-release', () => ({ createProjectRelease: vi.fn() }))
vi.mock('@/models/common/cloud/file', async (original) => ({
  ...(await original<typeof import('@/models/common/cloud/file')>()),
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
  files: ProjectRecordData['files']
): ProjectRecordData & { type: T } {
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

function makeCourse(kind: Course['kind'], lessons: ProjectRecordData[]): Course {
  return {
    id: '42',
    owner: 'curator',
    kind,
    title: 'Course',
    description: '课程说明',
    thumbnail,
    order: -9,
    lessons: lessons.map((c) => `${c.owner}/${c.name}`),
    units: [],
    createdAt,
    updatedAt: createdAt
  }
}

function installProjects(projects: ProjectRecordData[]) {
  vi.mocked(getProject).mockImplementation(async (owner, name) => {
    const project = projects.find(
      (p) => p.owner.toLowerCase() === owner.toLowerCase() && p.name.toLowerCase() === name.toLowerCase()
    )
    if (project == null) throw new Error('Unexpected cloud project ' + owner + '/' + name)
    return project
  })
}

function makeGuided(name: string, entrypoint: string) {
  return makeProject(name, ProjectType.GuidedLesson, {
    'index.json': configURL({ entrypoint }),
    'prompt.md': toURL(prompt)
  })
}

function releaseOf(
  project: ProjectRecordData,
  files: ProjectRecordData['files']
): NonNullable<ProjectRecordData['latestRelease']> {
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
  cloudFileHelpers.setConfig({ baseUrl: 'https://files.example.test', bucket: 'test' })
})

const cloudStorage = new CloudStorage(makeSignedInMock('alice'))

describe('v4 course archive', () => {
  it('packages working Guided lessons and each referenced game once, with the same contents learners open', async () => {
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
    const course = makeCourse('guided', [review, intro])
    course.units = [
      { id: 'a', title: 'Empty', lessons: [] },
      { id: 'b', title: 'Lessons', lessons: course.lessons }
    ]
    const saveXbp = vi.spyOn(xbpHelpers, 'save')
    const onProgress = vi.fn(({ step }: CourseFileProgress) => {
      if (step === 'pack') {
        const loaded = vi.mocked(getProject).mock.invocationCallOrder
        const packed = saveXbp.mock.invocationCallOrder
        expect(packed[0]).toBeLessThan(loaded[1])
        expect(packed[1]).toBeLessThan(loaded[2])
        expect(packed).toHaveLength(3)
      }
    })
    const file = await exportCourseFile(cloudStorage, course, { onProgress }).finally(() => saveXbp.mockRestore())
    expect(onProgress.mock.calls).toEqual([
      [{ step: 'read', done: 0, total: 0, files: null }],
      [{ step: 'download', done: 0, total: 2, files: null }],
      [{ step: 'download', done: 1, total: 3, files: null }],
      [{ step: 'download', done: 2, total: 3, files: null }],
      [{ step: 'download', done: 3, total: 3, files: null }],
      [{ step: 'pack', done: 0, total: 0, files: null }]
    ])
    expect(file.name).toBe('Course.xbc.zip')
    const entries = await unzip(new Uint8Array(await file.arrayBuffer()))
    const manifest = JSON.parse(new TextDecoder().decode(entries['course.json']))
    expect(manifest).toEqual({
      format: 'xbuilder-course',
      version: 4,
      course: {
        kind: 'guided',
        title: 'Course',
        description: '课程说明',
        order: -9,
        thumbnail: { path: 'thumbnails/course.png' }
      },
      lessons: [
        { owner: 'curator', name: 'review', path: 'lessons/0.xbp' },
        { owner: 'curator', name: 'intro', path: 'lessons/1.xbp' }
      ],
      units: [
        { title: 'Empty', lessonCount: 0 },
        { title: 'Lessons', lessonCount: 2 }
      ],
      projects: [{ owner: 'CURATOR', name: 'lita', path: 'projects/0.xbp' }]
    })
    const collection = await readCourseFile(file)
    expect(collection.lessons.map((c) => c.name)).toEqual(['review', 'intro'])
    const lesson = collection.lessons[1].project
    expect(lesson.metadata).toMatchObject({
      type: ProjectType.GuidedLesson,
      displayName: 'Title intro',
      description: 'Description',
      instructions: 'Instructions'
    })
    expect(lesson.metadata).not.toHaveProperty('owner')
    expect(lesson.metadata.thumbnail?.type).toBe('image/png')
    expect(collection.course.thumbnail?.type).toBe('image/png')
    expect(Array.from(new Uint8Array(await collection.course.thumbnail!.arrayBuffer()))).toEqual(binary)
    expect(await toConfig(lesson.files['index.json']!)).toEqual({ entrypoint })
    expect(await toText(lesson.files['prompt.md']!)).toBe(prompt)
    expect(collection.projects).toHaveLength(1)
    expect(await toText(collection.projects[0].project.files['main.spx']!)).toBe('published game')
    expect(getProject).toHaveBeenCalledTimes(3)
    expect(collection.units).toEqual([
      { title: 'Empty', lessonCount: 0 },
      { title: 'Lessons', lessonCount: 2 }
    ])
  })

  it('round-trips Playground code, linked video bytes, embedded exercise, and additional files', async () => {
    const videoPath = 'assets/videos/story/story.webm'
    const code = 'onStart => { showVideo "story" }'
    const config = { project: { type: 'spx', root: 'practice' }, inEditorPath: '/stage/code', copilotContext: '你好' }
    const lesson = makeProject('watch', ProjectType.PlaygroundLesson, {
      'index.json': configURL(config),
      'main_lesson.gox': toURL(code),
      'practice/assets/index.json': configURL({}),
      'practice/main.spx': toURL('onStart => {}'),
      'assets/videos/story/index.json': configURL({ path: 'story.webm', builder_id: 'story' }),
      [videoPath]: 'data:video/webm;base64,AP9/',
      'notes/说明.md': toURL('附注')
    })
    installProjects([lesson])
    const collection = await readCourseFile(await exportCourseFile(cloudStorage, makeCourse('playground', [lesson])))
    const files = collection.lessons[0].project.files
    expect(Object.keys(files).sort()).toEqual(Object.keys(lesson.files).sort())
    expect(await toConfig(files['index.json']!)).toEqual(config)
    expect(await toText(files['main_lesson.gox']!)).toBe(code)
    expect(await toText(files['practice/main.spx']!)).toBe('onStart => {}')
    expect(await toConfig(files['assets/videos/story/index.json']!)).toMatchObject({ path: 'story.webm' })
    expect(Array.from(new Uint8Array(await files[videoPath]!.arrayBuffer()))).toEqual(binary)
    expect(collection.units).toEqual([])
    expect(collection.projects).toEqual([])
  })

  const lessonPath = 'lessons/0.xbp'
  const courseManifest = {
    format: 'xbuilder-course',
    version: 4,
    course: { kind: 'guided', title: 'Migrated', description: '', thumbnail: null },
    lessons: [{ path: lessonPath }]
  }
  async function makeArchive(manifest: unknown, entries: Unzipped = {}) {
    const bytes = await zip({ ...entries, 'course.json': new TextEncoder().encode(JSON.stringify(manifest)) })
    return new File([bytes], 'course.xbc.zip')
  }
  async function guidedEntry(entrypoint = '/community') {
    const xbp = await xbpHelpers.save({
      metadata: { ...defaultProjectMetadata, type: ProjectType.GuidedLesson },
      files: { 'index.json': fromConfig('index.json', { entrypoint }), 'prompt.md': fromText('prompt.md', prompt) }
    })
    return { [lessonPath]: new Uint8Array(await xbp.arrayBuffer()) }
  }
  it('reads migrated packages without source project identity or course priority', async () => {
    const archive = await readCourseFile(await makeArchive(courseManifest, await guidedEntry()))
    expect(archive.lessons).toHaveLength(1)
    expect(archive.lessons[0].name).toBeUndefined()
    expect(archive.course).toEqual({ kind: 'guided', title: 'Migrated', description: '', thumbnail: null })
    expect(archive.units).toEqual([])
    expect(archive.projects).toEqual([])
  })
  it('rejects a second copy of the same referenced sample game', async () => {
    const entries = await guidedEntry('/editor/alice/Lita')
    const game = await xbpHelpers.save({ metadata: { ...defaultProjectMetadata }, files: {} })
    const bytes = new Uint8Array(await game.arrayBuffer())
    const projects = [
      { owner: 'alice', name: 'Lita', path: 'projects/0.xbp' },
      { owner: 'ALICE', name: 'lita', path: 'projects/1.xbp' }
    ]
    const file = await makeArchive(
      { ...courseManifest, projects },
      { ...entries, 'projects/0.xbp': bytes, 'projects/1.xbp': bytes }
    )
    await expect(readCourseFile(file)).rejects.toMatchObject({
      userMessage: { en: expect.stringContaining('Unexpected sample project ALICE/lita') }
    })
  })
  it('rejects missing sample games, mismatched course types, and inconsistent unit counts', async () => {
    const entries = await guidedEntry('/editor/alice/Lita/stage/code')
    await expect(readCourseFile(await makeArchive(courseManifest, entries))).rejects.toMatchObject({
      userMessage: { en: expect.stringContaining('Missing sample projects: alice/Lita') }
    })
    await expect(
      readCourseFile(
        await makeArchive({ ...courseManifest, course: { ...courseManifest.course, kind: 'playground' } }, entries)
      )
    ).rejects.toMatchObject({ userMessage: { en: expect.stringContaining('Expected a playground-lesson') } })
    await expect(
      readCourseFile(await makeArchive({ ...courseManifest, units: [{ title: 'A', lessonCount: 2 }] }, entries))
    ).rejects.toMatchObject({ userMessage: { en: expect.stringContaining('number of lessons across all units') } })
  })
  it('identifies unsupported versions and missing XBP entries before import', async () => {
    await expect(readCourseFile(await makeArchive({ ...courseManifest, version: 3 }))).rejects.toMatchObject({
      userMessage: { en: 'Unsupported course file format' }
    })
    await expect(readCourseFile(await makeArchive(courseManifest))).rejects.toMatchObject({
      userMessage: { en: 'Missing file: ' + lessonPath }
    })
  })
  it('rejects a mismatched archive format after selecting the reader', async () => {
    const file = await makeArchive({ ...courseManifest, format: 'xbuilder-course-series' }, await guidedEntry())
    await expect(readCourseFile(file)).rejects.toMatchObject({
      userMessage: { en: 'Invalid course file' }
    })
  })
  it('returns cancellation without treating it as a damaged file', async () => {
    const signal = AbortSignal.abort(new Error('Cancelled by user'))
    await expect(readCourseFile(new File([], 'invalid'), { signal })).rejects.toBe(signal.reason)
    await expect(exportCourseFile(cloudStorage, makeCourse('guided', []), { signal })).rejects.toBe(signal.reason)
  })
})

describe('v3 course archive', () => {
  const encode = (text: string) => new TextEncoder().encode(text)
  const cover = new Uint8Array(binary)
  const courseSeries = {
    title: 'Legacy course',
    description: 'Description',
    thumbnail: { path: 'thumbnails/series.png' }
  }
  const thumbnail = { path: 'thumbnails/lesson.png' }
  const entries = { [courseSeries.thumbnail.path]: cover, [thumbnail.path]: cover }
  async function makeLegacyFile(manifest: object, files: Unzipped = {}) {
    const bytes = await zip({
      ...entries,
      ...files,
      'course-series.json': encode(JSON.stringify({ format: 'xbuilder-course-series', version: 3, ...manifest }))
    })
    return new File([bytes], 'course.xbcs.zip')
  }

  it('reads Guided lessons in unit order and loads the referenced example game', async () => {
    const entrypoint = '/editor/%61lice/%4Doon/stage/code'
    const game = await xbpHelpers.save({
      metadata: { ...defaultProjectMetadata, displayName: 'Moon' },
      files: { 'main.spx': fromText('main.spx', 'onStart => {}') }
    })
    const file = await makeLegacyFile(
      {
        courseSeries: { ...courseSeries, order: 41 },
        courses: [
          { title: 'First lesson', thumbnail, content: { entrypoint, prompt } },
          {
            title: 'Second lesson',
            thumbnail: { path: 'thumbnails/second.png' },
            content: { entrypoint: '/tutorials', prompt: '' }
          }
        ],
        units: [{ title: 'First unit', courseCount: 2 }],
        projects: [{ fullName: '%61lice/%4Doon', name: 'Moon', path: 'projects/0.xbp' }]
      },
      { 'projects/0.xbp': new Uint8Array(await game.arrayBuffer()), 'thumbnails/second.png': cover }
    )
    const archive = await readCourseFile(file)
    expect(archive.course).toMatchObject({ title: courseSeries.title, kind: 'guided' })
    expect(archive.course.order).toBeUndefined()
    expect(archive.units).toEqual([{ title: 'First unit', lessonCount: 2 }])
    expect(archive.lessons.map(({ project }) => project.metadata.displayName)).toEqual([
      'First lesson',
      'Second lesson'
    ])
    expect(archive.lessons[0].name).toBeUndefined()
    const project = archive.lessons[0].project
    expect(project.metadata.type).toBe(ProjectType.GuidedLesson)
    expect(await toConfig(project.files['index.json']!)).toEqual({ entrypoint })
    expect(await toText(project.files['prompt.md']!)).toBe(prompt)
    expect(archive.projects).toEqual([{ owner: 'alice', name: 'Moon', project: expect.anything() }])
    expect(await toText(archive.projects[0].project.files['main.spx']!)).toBe('onStart => {}')
  })

  it('truncates a legacy lesson title to the project display name limit', async () => {
    const displayName = 'A'.repeat(99) + '🌕'
    const file = await makeLegacyFile({
      courseSeries,
      courses: [{ title: displayName + ' and beyond', thumbnail, content: { entrypoint: '/tutorials', prompt } }]
    })

    const archive = await readCourseFile(file)
    expect(archive.lessons[0].project.metadata.displayName).toBe(displayName)
  })

  it('renames only the root Playground program when reading a legacy course folder', async () => {
    const folder = 'courses/0'
    const videoPath = 'assets/videos/story/story.webm'
    const config = { project: { type: 'spx', root: 'practice' }, inEditorPath: '/stage/code', copilotContext: '' }
    const file = await makeLegacyFile(
      {
        courseSeries: { ...courseSeries, kind: 'playground' },
        courses: [{ title: 'Watch', thumbnail, files: folder }]
      },
      {
        [folder + '/index.json']: encode(JSON.stringify(config)),
        [folder + '/main_course.gox']: encode('onStart => { showVideo "story" }'),
        [folder + '/practice/assets/index.json']: encode('{}'),
        [folder + '/practice/main.spx']: encode('onStart => {}'),
        [folder + '/assets/videos/story/index.json']: encode(
          JSON.stringify({ path: 'story.webm', builder_id: 'story' })
        ),
        [folder + '/' + videoPath]: cover,
        [folder + '/notes/main_course.gox']: encode('附注')
      }
    )
    const archive = await readCourseFile(file)
    const { metadata, files } = archive.lessons[0].project
    expect(metadata).toMatchObject({ type: ProjectType.PlaygroundLesson, displayName: 'Watch' })
    expect(await toConfig(files['index.json']!)).toEqual(config)
    expect(await toText(files['practice/main.spx']!)).toBe('onStart => {}')
    expect(await toText(files['main_lesson.gox']!)).toBe('onStart => { showVideo "story" }')
    expect(files['main_lesson.gox']!.name).toBe('main_lesson.gox')
    expect(files['main_course.gox']).toBeUndefined()
    expect(await toText(files['notes/main_course.gox']!)).toBe('附注')
    expect(new Uint8Array(await files[videoPath]!.arrayBuffer())).toEqual(cover)
    expect(new Uint8Array(await metadata.thumbnail!.arrayBuffer())).toEqual(cover)
  })

  it.each([
    ['guided', 'Missing Guided lesson content'],
    ['playground', 'Missing Playground lesson files']
  ])('rejects a %s lesson without its required content', async (kind, message) => {
    const file = await makeLegacyFile({
      courseSeries: { ...courseSeries, kind },
      courses: [{ title: 'First lesson', thumbnail }]
    })

    await expect(readCourseFile(file)).rejects.toMatchObject({
      userMessage: { en: `${message}: First lesson` }
    })
  })

  it('rejects a Guided lesson whose referenced game is missing', async () => {
    const file = await makeLegacyFile({
      courseSeries,
      courses: [{ title: 'First lesson', thumbnail, content: { entrypoint: '/editor/alice/Moon', prompt } }]
    })
    await expect(readCourseFile(file)).rejects.toMatchObject({
      userMessage: { en: 'Missing sample projects: alice/Moon' }
    })
  })
})

const owner = 'curator'
const options = { owner, target: null, newCourseOrder: 70, createReleases: false }
function archive(entrypoint = '/tutorials'): CourseArchive {
  const project = {
    metadata: {
      ...defaultProjectMetadata,
      type: ProjectType.GuidedLesson,
      displayName: 'Walk on the moon',
      description: 'A lesson',
      instructions: 'Use arrows'
    },
    files: {
      'index.json': fromConfig('index.json', { entrypoint }),
      'prompt.md': fromText('prompt.md', 'Take a step')
    }
  }
  return {
    course: { kind: 'guided', title: 'Space', description: 'Into orbit', order: 34, thumbnail: null },
    lessons: [{ project }],
    units: [],
    projects: []
  }
}
function fail(code: ApiExceptionCode) {
  return new ApiException(code, 'request rejected', { req: new Request('https://test.example/api') })
}
function mockServer() {
  const projects = new Map<string, ProjectRecordData>()
  const courses = new Map<string, courseAPI.Course>()
  let sequence = 100
  function addProject(name: string, fields: Partial<ProjectRecordData> = {}) {
    const project = {
      owner,
      name,
      id: String(sequence++),
      revision: 1,
      releaseCount: 0,
      updatedAt: 'before',
      type: ProjectType.GuidedLesson,
      ...fields
    } as ProjectRecordData
    projects.set(name, project)
    return project
  }
  function addMockCourse(lessons: string[] = []) {
    const row: courseAPI.Course = {
      id: '41',
      owner,
      kind: 'guided',
      title: 'Old course',
      description: '',
      thumbnail: 'old.webp',
      lessons,
      units: [],
      order: 17,
      createdAt: 'before',
      updatedAt: 'before'
    }
    courses.set(row.id, row)
    return row
  }
  function detail(id: string): CourseWithLessons {
    const row = courses.get(id)!
    const lessons = row.lessons.map((fullName) => projects.get(projectAPI.parseProjectFullName(fullName).project)!)
    return { course: row, lessons }
  }
  function patch(id: string, changes: courseAPI.UpdateCourseParams) {
    const result = { ...courses.get(id)!, ...changes, updatedAt: 'after' }
    courses.set(id, result)
    return result
  }
  vi.mocked(projectAPI.isProjectNameTaken).mockImplementation(async (_, name) => projects.has(name))
  vi.mocked(projectAPI.addProject).mockImplementation(async (params) => {
    if (projects.has(params.name)) throw fail(ApiExceptionCode.errorInvalidArgs)
    return addProject(params.name, params as Partial<ProjectRecordData>)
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
  vi.mocked(courseAPI.addCourse).mockImplementation(async (fields) => {
    const row = { ...addMockCourse(), ...fields }
    courses.set(row.id, row)
    return row
  })
  vi.mocked(courseAPI.getCourse).mockImplementation(async (id) => courses.get(id)!)
  vi.mocked(courseAPI.updateCourse).mockImplementation(async (id, fields) => patch(id, fields))
  vi.mocked(courseAPI.deleteCourse).mockImplementation(async (id) => {
    courses.delete(id)
  })
  vi.mocked(courseAPI.listSignedInUserCourses).mockImplementation(async () => ({
    total: courses.size,
    data: [...courses.values()]
  }))
  vi.mocked(saveFile).mockResolvedValue('saved-cover')
  vi.mocked(saveFiles).mockImplementation(async (files) => ({
    fileCollection: Object.fromEntries(
      await Promise.all(Object.entries(files).map(async ([path, file]) => [path, await toText(file!)]))
    ),
    fileCollectionHash: ''
  }))
  return { projects, courses, addProject, addMockCourse, detail, patch }
}

describe('importing a course', () => {
  beforeEach(() => vi.resetAllMocks())

  it('creates private lesson copies with all authored metadata, preserving names, lesson order and empty units', async () => {
    const server = mockServer()
    const original = server.addProject('orbit')
    const file = archive()
    const { project } = file.lessons[0]
    file.lessons = [{ name: 'orbit', project }, { name: 'orbit-2', project }, { project }]
    file.units = [
      { title: 'Empty', lessonCount: 0 },
      { title: 'First chapter', lessonCount: 2 },
      { title: 'Last chapter', lessonCount: 1 }
    ]
    const onProgress = vi.fn(({ step }: CourseFileProgress) => {
      if (step === 'commit') expect(courseAPI.updateCourse).not.toHaveBeenCalled()
    })
    const { course: imported, retainedProjects } = await importCourseFile(file, { ...options, onProgress })
    expect(retainedProjects).toEqual([])
    expect(onProgress).toHaveBeenCalledWith({ step: 'commit', done: 0, total: 0, files: null })
    const created = ['orbit-3', 'orbit-2', 'course-41-3'].map((name) => server.projects.get(name)!)
    expect(server.projects.get('orbit')).toBe(original)
    expect(imported).toMatchObject({
      title: 'Space',
      description: 'Into orbit',
      thumbnail: 'saved-cover',
      order: 34,
      lessons: created.map((p) => `${p.owner}/${p.name}`)
    })
    expect(imported.units.map(({ title, lessons }) => [title, lessons])).toEqual([
      ['Empty', []],
      ['First chapter', imported.lessons.slice(0, 2)],
      ['Last chapter', imported.lessons.slice(2)]
    ])
    expect(created[0]).toMatchObject({
      owner,
      displayName: 'Walk on the moon',
      description: 'A lesson',
      instructions: 'Use arrows',
      extraSettings: {},
      type: ProjectType.GuidedLesson,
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
          project: {
            metadata: { ...defaultProjectMetadata },
            files: { 'main.spx': fromText('main.spx', 'onStart') }
          }
        }
      ]
      file.lessons.push(file.lessons[0])
      const { course: imported } = await importCourseFile(file, { ...options, createReleases })
      expect(server.projects.get('moon')).toBe(original)
      expect(server.projects.get('moon-2')).toMatchObject({
        type: ProjectType.Game,
        visibility: Visibility.Public,
        releaseCount: 1
      })
      expect(createProjectRelease).toHaveBeenCalledTimes(createReleases ? 3 : 1)
      for (const { owner, name, files, visibility, releaseCount } of server.projects.values()) {
        if (!imported.lessons.includes(`${owner}/${name}`)) continue
        expect(JSON.parse(files['index.json'])).toEqual({
          entrypoint: '/editor/curator/moon-2/sprites/Lita/code?view=2#part'
        })
        expect(visibility).toBe(createReleases ? Visibility.Public : Visibility.Private)
        expect(releaseCount).toBe(createReleases ? 1 : 0)
      }
    }
  )

  it('recovers a committed replacement after a lost response and only then removes the old lessons', async () => {
    const server = mockServer()
    const old = server.addProject('orbit')
    server.addMockCourse([`${old.owner}/${old.name}`])
    vi.mocked(courseAPI.updateCourse).mockImplementationOnce(async (id, params) => {
      server.patch(id, params)
      throw new Error('lost response')
    })
    const { course: imported } = await importCourseFile(archive(), { ...options, target: server.detail('41') })
    expect(imported.order).toBe(17)
    expect(server.projects.has('orbit')).toBe(false)
    expect(imported.lessons).toEqual(['curator/course-41-1'])
  })

  it('rolls back newly created projects and the empty course when the commit did not take effect, then permits retry', async () => {
    const server = mockServer()
    vi.mocked(courseAPI.updateCourse).mockRejectedValueOnce(new Error('offline'))
    await expect(importCourseFile(archive(), { ...options, createReleases: true })).rejects.toThrow('offline')
    expect(server.projects.size).toBe(0)
    expect(server.courses.size).toBe(0)
    await importCourseFile(archive(), options)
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
      vi.mocked(courseAPI.updateCourse).mockRejectedValueOnce(new Error('cannot save course'))
      const name = 'course-41-1'
      await expect(importCourseFile(archive(), { ...options, createReleases: true })).rejects.toThrow(
        edited ? `curator/${name}` : 'cannot save course'
      )
      expect(server.projects.has(name)).toBe(edited)
    }
  )

  it('rejects a replacement when separate reads disagree about which projects would be deleted', async () => {
    const server = mockServer()
    server.addProject('old')
    server.addMockCourse(['curator/old'])
    const target = { ...server.detail('41'), lessons: [server.addProject('other')] }
    await expect(importCourseFile(archive(), { ...options, target })).rejects.toThrow('Reopen the import')
    expect(projectAPI.addProject).not.toHaveBeenCalled()
    expect(projectAPI.deleteProject).not.toHaveBeenCalled()
    expect(courseAPI.updateCourse).not.toHaveBeenCalled()
  })

  it('preserves concurrent edits to the destination before commit', async () => {
    const server = mockServer()
    server.addMockCourse()
    const target = server.detail('41')
    server.patch('41', { title: 'Changed elsewhere' })
    await expect(importCourseFile(archive(), { ...options, target })).rejects.toThrow('destination course changed')
    expect(courseAPI.updateCourse).not.toHaveBeenCalled()
    expect(server.courses.get('41')!.title).toBe('Changed elsewhere')
    expect(server.projects.size).toBe(0)
  })

  it('keeps projects if the outcome of the final write cannot be verified', async () => {
    const server = mockServer()
    vi.mocked(courseAPI.updateCourse).mockImplementationOnce(async () => {
      vi.mocked(courseAPI.getCourse).mockRejectedValueOnce(new Error('still offline'))
      throw new Error('lost response')
    })
    await expect(importCourseFile(archive(), options)).rejects.toThrow('Could not confirm the import')
    expect(server.projects.size).toBe(1)
    expect(courseAPI.deleteCourse).not.toHaveBeenCalled()
  })

  it('reports a successful replacement separately from cleanup of a concurrently changed old project', async () => {
    const server = mockServer()
    const old = server.addProject('orbit')
    server.addMockCourse([`${old.owner}/${old.name}`])
    const target = server.detail('41')
    server.projects.set('orbit', { ...old, updatedAt: 'modified during import' })
    const { course, retainedProjects } = await importCourseFile(archive(), { ...options, target })
    expect(course.title).toBe('Space')
    expect(retainedProjects).toEqual(['curator/orbit'])
    expect(server.projects.has('orbit')).toBe(true)
  })

  it('retains the example when the server may have created a Guided lesson but lost its receipt', async () => {
    const server = mockServer()
    const file = archive('/editor/source/moon')
    file.projects = [{ owner: 'source', name: 'moon', project: { metadata: { ...defaultProjectMetadata }, files: {} } }]
    vi.mocked(projectAPI.addProject).mockImplementation(async (params) => {
      const result = server.addProject(params.name, params as Partial<ProjectRecordData>)
      if (params.type === ProjectType.GuidedLesson) throw new Error('lost receipt')
      return result
    })
    await expect(importCourseFile(file, options)).rejects.toThrow('curator/course-41-1, curator/moon')
    expect([...server.projects.keys()]).toEqual(['moon', 'course-41-1'])
    expect(courseAPI.updateCourse).not.toHaveBeenCalled()
  })

  it('imports a Playground course without an entrypoint and uses the destination order when the package has none', async () => {
    const server = mockServer()
    const file = archive()
    file.course.kind = 'playground'
    delete file.course.order
    file.lessons = [
      {
        project: {
          metadata: { ...defaultProjectMetadata, type: ProjectType.PlaygroundLesson, displayName: 'Rocket' },
          files: {
            'main_lesson.gox': fromText('main_lesson.gox', 'onStart'),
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
    const { course: imported } = await importCourseFile(file, { ...options, createReleases: true, onProgress })
    expect(onProgress).toHaveBeenCalledWith({ step: 'upload', done: 1, total: 1, files: { done: 2, total: 2 } })
    expect(imported.order).toBe(options.newCourseOrder)
    expect(server.projects.get('course-41-1')).toMatchObject({
      type: ProjectType.PlaygroundLesson,
      releaseCount: 1,
      files: { 'main_lesson.gox': 'onStart' }
    })
  })

  it.each([false, true])(
    'settles cancellation only after cleanup, including cleanup failure: %s',
    async (cleanupFails) => {
      const server = mockServer()
      const file = archive()
      file.lessons.push(file.lessons[0])
      const ctrl = new AbortController()
      const onProgress = vi.fn(({ step, done }: CourseFileProgress) => {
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
      const outcome = importCourseFile(file, { ...options, signal: ctrl.signal, onProgress }).catch((error) => {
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
      { owner: 'source', name: 'moon', project: { metadata: { ...defaultProjectMetadata }, files: {} } },
      { owner: 'source', name: 'mars', project: { metadata: { ...defaultProjectMetadata }, files: {} } }
    ]
    vi.mocked(projectAPI.addProject).mockImplementation(async (params) => {
      const result = server.addProject(params.name, params as Partial<ProjectRecordData>)
      if (params.name === 'mars') throw new Error('lost receipt')
      return result
    })
    const onProgress = vi.fn()
    await expect(importCourseFile(file, { ...options, onProgress })).rejects.toThrow('curator/mars')
    expect([...server.projects.keys()]).toEqual(['mars'])
    expect(server.courses.size).toBe(0)
    expect(onProgress).not.toHaveBeenCalledWith({ step: 'undo', done: 1, total: 1, files: null })
  })

  it('reports cancellation after cleanup when an aborted upload fails with ActionException', async () => {
    const server = mockServer()
    const file = archive()
    file.lessons.push(file.lessons[0])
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

    const failure = await importCourseFile(file, { ...options, signal: ctrl.signal, onProgress }).catch(
      (error) => error
    )
    expect(failure).toBe(ctrl.signal.reason)
    expect(server.projects.size).toBe(0)
    expect(server.courses.size).toBe(0)
    expect(onProgress).toHaveBeenLastCalledWith({ step: 'undo', done: 1, total: 1, files: null })
  })

  it('creates the first release for a Guided lesson without a starting path', async () => {
    mockServer()
    const file = archive('')
    const { course } = await importCourseFile(file, { ...options, createReleases: true })
    expect(course.lessons).toHaveLength(file.lessons.length)
    expect(createProjectRelease).toHaveBeenCalledTimes(file.lessons.length)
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
    const project = { metadata: { ...defaultProjectMetadata, type: ProjectType.GuidedLesson }, files }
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
