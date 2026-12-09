// @vitest-environment node
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync, zipSync } from '@ethanlita/fflate'
import { test, type TestContext } from 'vitest'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const cover = Uint8Array.of(0, 128, 255)
const units = [
  { title: '第一单元', courseCount: 1 },
  { title: '空单元', courseCount: 0 }
]
const lesson = { title: '第一课', thumbnail: { path: 'lesson.jpg' } }
const series = { title: '系列', description: '说明', thumbnail: { path: 'cover.png' }, order: -2 }

function fixture(t: TestContext, manifest: Record<string, unknown>, files: Record<string, Uint8Array> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'course-series-test-'))
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const source = join(dir, 'legacy.xbcs.zip')
  const output = join(dir, 'converted.xbc.zip')
  writeFileSync(
    source,
    zipSync({
      'course-series.json': encoder.encode(JSON.stringify({ format: 'xbuilder-course-series', units, ...manifest })),
      'cover.png': cover,
      'lesson.jpg': encoder.encode('lesson thumbnail'),
      ...files
    })
  )

  return {
    output,
    run: (...args: string[]) =>
      spawnSync(process.execPath, [join(import.meta.dirname, 'convert.ts'), source, output, ...args], {
        encoding: 'utf8'
      }),
    read() {
      const archive = unzipSync(readFileSync(output))
      assert.deepEqual(archive['thumbnails/course.png'], cover)
      return {
        archive,
        manifest: JSON.parse(decoder.decode(archive['course.json'])),
        files: unzipSync(archive['lessons/0.xbp'])
      }
    }
  }
}

for (const version of [1, 2, 3]) {
  test(`converts v${version} Guided metadata, prompt, entrypoint, and sample Game`, (t) => {
    const entrypoint = '/editor/author/Sample/sprites/%E7%8C%AB/code?t=1#start'
    const prompt = '先读程序。  \r\n\r\n继续。\n'
    const content = { entrypoint, prompt }
    const sample = zipSync({ 'main.spx': encoder.encode('say "hello"') })
    const archive = fixture(
      t,
      {
        version,
        courseSeries: version === 3 ? { ...series, kind: 'guided' } : series,
        courses: [version === 3 ? { ...lesson, content } : { ...lesson, ...content }],
        projects: [{ fullName: 'author/Sample', name: 'Sample', path: 'sample.xbp' }]
      },
      { 'sample.xbp': sample }
    )
    const result = archive.run()
    assert.equal(result.status, 0, result.stderr)
    const { manifest, files, archive: entries } = archive.read()
    assert.equal(manifest.format, 'xbuilder-course')
    assert.equal(manifest.version, 4)
    assert.deepEqual(manifest.course, {
      ...series,
      kind: 'guided',
      thumbnail: { path: 'thumbnails/course.png' }
    })
    assert.deepEqual(manifest.units, [
      { title: '第一单元', lessonCount: 1 },
      { title: '空单元', lessonCount: 0 }
    ])
    assert.deepEqual(manifest.lessons, [{ path: 'lessons/0.xbp' }])
    assert.deepEqual(manifest.projects, [{ owner: 'author', name: 'Sample', path: 'projects/0.xbp' }])
    assert.deepEqual(entries['projects/0.xbp'], sample)
    assert.deepEqual(JSON.parse(decoder.decode(files['builder-meta.json'])), {
      type: 'guided-course',
      displayName: '第一课'
    })
    assert.equal(decoder.decode(files['builder-thumbnail.jpg']), 'lesson thumbnail')
    assert.deepEqual(JSON.parse(decoder.decode(files['index.json'])), { entrypoint })
    assert.deepEqual(files['prompt.md'], encoder.encode(prompt))
  })
}

test('preserves Playground file paths and bytes and applies the explicit order', (t) => {
  const original = {
    'index.json': encoder.encode('{"project":{"root":"exercise","type":"spx"}}'),
    'main_course.gox': encoder.encode('play "opening"'),
    'assets/videos/opening/index.json': encoder.encode('{"path":"opening.webm"}'),
    'assets/videos/opening/opening.webm': cover,
    'exercise/assets/猫.png': Uint8Array.of(255, 128, 0)
  }
  const archive = fixture(
    t,
    {
      version: 3,
      courseSeries: { ...series, kind: 'playground' },
      courses: [{ ...lesson, files: 'courses/0' }]
    },
    Object.fromEntries(Object.entries(original).map(([path, bytes]) => [`courses/0/${path}`, bytes]))
  )
  const result = archive.run('--order', '-19')
  assert.equal(result.status, 0, result.stderr)
  const { manifest, files } = archive.read()
  assert.equal(manifest.course.order, -19)
  const { 'builder-meta.json': metadata, 'builder-thumbnail.jpg': thumbnail, ...courseFiles } = files
  assert.deepEqual(JSON.parse(decoder.decode(metadata)), { type: 'playground-course', displayName: '第一课' })
  assert.equal(decoder.decode(thumbnail), 'lesson thumbnail')
  assert.deepEqual(courseFiles, original)

  const initialBytes = readFileSync(archive.output)
  const repeated = archive.run('--order', '10')
  assert.equal(repeated.status, 1, repeated.stderr)
  assert.match(repeated.stderr, /EEXIST/)
  assert.deepEqual(readFileSync(archive.output), initialBytes)
})

test('reports a missing example and leaves no output archive', (t) => {
  const archive = fixture(t, {
    version: 3,
    courseSeries: { ...series, kind: 'guided' },
    courses: [{ ...lesson, content: { entrypoint: '/editor/author/missing', prompt: '' } }]
  })
  const result = archive.run()
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /Missing sample project packages: author\/missing/)
  assert.equal(existsSync(archive.output), false)
})
