import { link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import { parseArgs } from 'node:util'
import { unzipSync, zipSync, type Zippable } from '@ethanlita/fflate'
import { z } from 'zod'

const LEGACY_FORMAT = 'xbuilder-course-series'
const LEGACY_MANIFEST = 'course-series.json'
const COURSE_FORMAT = 'xbuilder-course'
const COURSE_MANIFEST = 'course.json'
const XBP_METADATA = 'builder-meta.json'
const XBP_THUMBNAIL = 'builder-thumbnail'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const archivePath = z
  .string()
  .refine(
    (path) =>
      path !== '__proto__' &&
      !path.includes('\\') &&
      !path.includes('\0') &&
      path.split('/').every((part) => part !== '' && part !== '.' && part !== '..'),
    'Invalid ZIP path'
  )
const thumbnailSchema = z.object({
  path: archivePath.refine((path) => posix.extname(path) !== '', 'Missing extension')
})
const kindSchema = z.enum(['guided', 'playground'])
const title = (limit: number) =>
  z
    .string()
    .min(1)
    .refine((value) => [...value].length <= limit && !value.includes('\n'), {
      message: `Must fit on one line with at most ${limit} characters`
    })
const guidedContent = z.object({ entrypoint: z.string(), prompt: z.string() })
const lessonSchema = z.object({
  title: title(100).refine(
    (value) => value.trim() === value,
    'Project display names cannot have surrounding whitespace'
  ),
  thumbnail: thumbnailSchema,
  content: guidedContent.optional(),
  entrypoint: z.string().optional(),
  prompt: z.string().optional(),
  references: z.array(z.unknown()).optional(),
  files: archivePath.optional()
})
const legacySchema = z.object({
  format: z.literal(LEGACY_FORMAT),
  version: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  courseSeries: z.object({
    kind: kindSchema.default('guided'),
    title: title(200),
    description: z.string(),
    thumbnail: thumbnailSchema,
    order: z.number().int().safe().nullish()
  }),
  courses: z.array(lessonSchema),
  units: z.array(z.object({ title: title(100), courseCount: z.number().int().nonnegative() })).default([]),
  projects: z.array(z.object({ fullName: z.string(), path: archivePath })).default([])
})

function jsonBytes(value: unknown) {
  return encoder.encode(JSON.stringify(value))
}

function openArchive(source: Uint8Array) {
  const filenames = new Set<string>()
  const unzip = (select: (name: string) => boolean) =>
    unzipSync(source, {
      decodeFilename: (bytes) => decoder.decode(bytes),
      filter: ({ name }) => !name.endsWith('/') && select(name)
    })
  const initial = unzip((name) => {
    archivePath.parse(name)
    if (filenames.has(name)) throw new Error(`Duplicate ZIP path: ${name}`)
    filenames.add(name)
    return name === LEGACY_MANIFEST
  })

  function requireFile(files: Record<string, Uint8Array>, path: string) {
    if (!Object.hasOwn(files, path)) throw new Error(`Missing archive file: ${path}`)
    return files[path]
  }

  return {
    manifest: legacySchema.parse(JSON.parse(decoder.decode(requireFile(initial, LEGACY_MANIFEST)))),
    read(path: string) {
      return requireFile(
        unzip((name) => name === path),
        path
      )
    },
    readFolder(folder: string) {
      const prefix = folder + '/'
      return Object.entries(unzip((name) => name.startsWith(prefix))).map(
        ([name, bytes]) => [name.slice(prefix.length), bytes] as const
      )
    }
  }
}

function convert(source: Uint8Array, orderOverride: number | null) {
  const archive = openArchive(source)
  const { version, courseSeries, courses, units, projects } = archive.manifest
  const { kind, title, description, thumbnail } = courseSeries
  if (kind === 'playground' && version !== 3) throw new Error('Playground requires a v3 legacy archive')
  if (units.length !== 0 && units.reduce((sum, unit) => sum + unit.courseCount, 0) !== courses.length) {
    throw new Error('Unit course counts do not match the course list')
  }

  const order = orderOverride ?? courseSeries.order
  const coverPath = 'thumbnails/course' + posix.extname(thumbnail.path)
  const entries: Zippable = { [coverPath]: archive.read(thumbnail.path) }
  const expectedExamples = new Set<string>()

  const convertedLessons = courses.map((course, index) => {
    try {
      const files = new Map<string, Uint8Array>()
      if (kind === 'guided') {
        if (course.references?.length) throw new Error('Legacy Guided references have no v4 equivalent')
        const { entrypoint, prompt } = guidedContent.parse(version === 3 ? course.content : course)
        const project = /^\/editor\/([^/?#]+)\/([^/?#]+)/.exec(entrypoint)
        if (project != null) {
          const [, owner, name] = project
          expectedExamples.add(`${decodeURIComponent(owner)}/${decodeURIComponent(name)}`.toLowerCase())
        }
        files.set('index.json', jsonBytes({ entrypoint }))
        files.set('prompt.md', encoder.encode(prompt))
      } else {
        const folder = archivePath.parse(course.files)
        for (const [path, bytes] of archive.readFolder(folder)) {
          const stem = path.slice(0, path.length - posix.extname(path).length)
          if (path === XBP_METADATA || stem === XBP_THUMBNAIL) {
            throw new Error(`Playground file conflicts with reserved XBP path: ${path}`)
          }
          files.set(path, bytes)
        }
        for (const required of ['index.json', 'main_course.gox']) {
          if (!files.has(required)) throw new Error(`Missing Playground file: ${folder}/${required}`)
        }
      }
      files.set(XBP_METADATA, jsonBytes({ type: `${kind}-course`, displayName: course.title }))
      files.set(XBP_THUMBNAIL + posix.extname(course.thumbnail.path), archive.read(course.thumbnail.path))

      const path = `lessons/${index}.xbp`
      entries[path] = [zipSync(Object.fromEntries(files)), { level: 0 }]
      return { path }
    } catch (error) {
      throw new Error(`Lesson ${index + 1} (${course.title}): ${error}`, { cause: error })
    }
  })

  const convertedProjects = projects.map(({ fullName, path: sourcePath }, index) => {
    const address = /^([^/]+)\/([A-Za-z0-9_-]{1,100})$/.exec(fullName)
    if (address == null) throw new Error(`Invalid sample project address: ${fullName}`)
    if (!expectedExamples.delete(fullName.toLowerCase())) {
      throw new Error(`Unexpected or duplicate sample project: ${fullName}`)
    }
    const [, owner, name] = address
    const path = `projects/${index}.xbp`
    entries[path] = [archive.read(sourcePath), { level: 0 }]
    return { owner, name, path }
  })
  if (expectedExamples.size !== 0) {
    throw new Error(`Missing sample project packages: ${[...expectedExamples].sort().join(', ')}`)
  }

  entries[COURSE_MANIFEST] = jsonBytes({
    format: COURSE_FORMAT,
    version: 4,
    course: { kind, title, description, thumbnail: { path: coverPath }, ...(order == null ? {} : { order }) },
    lessons: convertedLessons,
    units: units.map(({ title, courseCount }) => ({ title, lessonCount: courseCount })),
    projects: convertedProjects
  })
  return {
    bytes: zipSync(entries),
    summary: `${title} (${kind}, ${courses.length} lessons, ${units.length} units, ${projects.length} sample games)`
  }
}

const usage =
  'Usage: node gui/build/course-series-migration/convert.ts <source.xbcs.zip> <output.xbc.zip> [--order=<integer>]'

async function main() {
  const args = process.argv.slice(2)
  const orderIndex = args.indexOf('--order')
  if (orderIndex !== -1 && /^-\d+$/.test(args[orderIndex + 1] ?? '')) {
    args.splice(orderIndex, 2, `--order=${args[orderIndex + 1]}`)
  }
  const { positionals, values } = parseArgs({
    args,
    options: {
      order: { type: 'string' },
      help: { type: 'boolean', short: 'h' }
    },
    allowPositionals: true
  })
  if (values.help) {
    process.stdout.write(usage + '\n')
    return
  }
  if (positionals.length !== 2) throw new Error(usage)
  const [source, output] = positionals
  const order = values.order == null ? null : Number(values.order)
  if (values.order != null && (!/^[+-]?\d+$/.test(values.order) || !Number.isSafeInteger(order))) {
    throw new Error('Series order must be an integer')
  }

  const { bytes, summary } = convert(await readFile(source), order)
  const directory = await mkdtemp(join(dirname(output), '.course-series-'))
  try {
    const packed = join(directory, 'converted.zip')
    await writeFile(packed, bytes)
    await link(packed, output)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
  process.stdout.write(`${output}: ${summary}\n`)
}

try {
  await main()
} catch (error) {
  console.error('Conversion failed:', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
