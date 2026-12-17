import { fromMarkdown } from 'mdast-util-from-markdown'
import cases from '@xbuilder/project-spec/tests/cases.json'
import fixture from '@xbuilder/project-spec/tests/roundtrip.json'

export const base = '/docs/project-spec'
export const revision: string = import.meta.env.VITE_SPEC_REVISION
export function shortRevision(sha: string) {
  return sha.slice(0, 9)
}
const sourceRoot = `https://github.com/goplus/builder/blob/${revision || 'dev'}/`
export const chapters = [
  { slug: '', label: 'Overview' },
  { slug: 'usage', label: 'Using the specification' },
  { slug: 'project', label: 'Project' },
  { slug: 'storage', label: 'Storage' },
  { slug: 'game', label: 'Game Project' },
  { slug: 'guided-lesson', label: 'Guided Lesson Project' },
  { slug: 'playground-lesson', label: 'Playground Lesson Project' },
  { slug: 'spx', label: 'SPX' }
]

const documents = import.meta.glob<string>('../../../../../../../project-spec/{README.md,*/README.md}', {
  eager: true,
  query: '?raw',
  import: 'default'
})
export function markdown(slug: string, sha = revision) {
  const source = documents['../../../../../../../project-spec/' + (slug ? slug + '/' : '') + 'README.md']
  if (slug !== 'usage' || !sha) return source
  return source.replaceAll('<short-sha>', shortRevision(sha))
}

// Only the JSON Schema keywords used by the project file formats are presented here.
type Schema = {
  type?: string
  description?: string
  default?: unknown
  const?: unknown
  enum?: unknown[]
  properties?: Record<string, Schema>
  required?: string[]
  dependentRequired?: Record<string, string[]>
  items?: Schema
  additionalProperties?: Schema
  anyOf?: Schema[]
  allOf?: Schema[]
  $ref?: string
  minimum?: number
  minItems?: number
  maxItems?: number
  minLength?: number
  pattern?: string
  uniqueItems?: boolean
}
type Document = Schema & { $id: string; title: string }
export const schemas = Object.values(
  import.meta.glob<Document>('../../../../../../../project-spec/*/*.schema.json', {
    eager: true,
    import: 'default'
  })
)

export function slugOf(schema: Document) {
  return schema.$id.split('/').at(-2)!
}

export function anchor(schema: Document) {
  return schema.$id.split('/').at(-1)!.replace('.schema.json', '')
}

function resolve(schema: Document, ref: string) {
  const id = new URL(ref, schema.$id).href
  const target = schemas.find((s) => s.$id === id)
  if (target == null) throw new Error('Unknown schema ' + id)
  return target
}

export function linkTo(slug: string, href: string) {
  if (href.startsWith('#')) return base + (slug ? '/' + slug : '') + href
  const url = new URL(href, sourceRoot + 'project-spec/' + (slug ? slug + '/' : ''))
  if (!url.href.startsWith(sourceRoot)) return url.href
  const path = url.pathname.split('/project-spec/')[1]
  if (path === 'README.md') return base + url.hash
  if (path?.endsWith('/README.md')) return base + '/' + path.split('/')[0] + url.hash
  if (path?.endsWith('.schema.json')) return base + '/' + path.replace('/', '#').replace('.schema.json', '')
  if (path === 'tests/roundtrip.json' || path === 'tests/cases.json')
    return base + '/usage#' + path.split('/')[1].split('.')[0] + '-example'
  if (url.pathname.endsWith('/docs/openapi.yaml')) return '/docs/api'
  return url.href
}

const schemaUrls = import.meta.glob<string>('../../../../../../../project-spec/*/*.schema.json', {
  eager: true,
  query: '?url&no-inline',
  import: 'default'
})

const { game, guided, playground } = fixture
type Sample = { id: string; name: string; value: unknown }
function validExample(schema: string) {
  return cases.find((c) => c.schema === schema && c.valid)!.value
}

const samples: Record<string, Sample[]> = {
  'usage/conformance-tests': [
    { id: 'cases', name: 'cases.json', value: cases },
    { id: 'roundtrip', name: 'roundtrip.json', value: fixture }
  ],
  'storage/builder-meta': [
    {
      id: 'metadata',
      name: 'builder-meta.json',
      value: validExample('storage/builder-meta')
    }
  ],
  'spx/monitor': [{ id: 'monitor', name: 'zorder[0]', value: validExample('spx/monitor') }],
  'spx/backdrop': [{ id: 'backdrop', name: 'backdrops[0]', value: validExample('spx/backdrop') }],
  'spx/costume': [{ id: 'costume', name: 'costumes[0]', value: validExample('spx/costume') }],
  'game/index': [{ id: 'stage', name: 'assets/index.json', value: game.exampleStage }],
  'game/sprite': [
    { id: 'sprite', name: 'assets/sprites/Hero/index.json', value: game.expectedSprite },
    { id: 'animation', name: 'fAnimations.jump', value: game.animation.expected }
  ],
  'guided-lesson/index': [{ id: 'index', name: 'index.json', value: guided.config }],
  'guided-lesson/promptmd': [{ id: 'prompt', name: 'prompt.md', value: guided.prompt }],
  'playground-lesson/index': [{ id: 'index', name: 'index.json', value: playground.config }],
  'playground-lesson/embedded-game-project': [
    {
      id: 'embedded-metadata',
      name: playground.config.project.root + '/builder-meta.json',
      value: playground.embeddedMetadata
    }
  ],
  'playground-lesson/main_coursegox': [{ id: 'lesson', name: 'main_course.gox', value: playground.code }],
  'playground-lesson/video': [{ id: 'video', name: 'assets/videos/intro/index.json', value: playground.video }]
}

export function chapterContent(slug: string) {
  const source = markdown(slug)
  const headings = fromMarkdown(source)
    .children.filter((node) => node.type === 'heading')
    .filter((node) => node.depth === 2 || node.depth === 3)
  const sections = headings.map((heading, i) => {
    const title = heading.children[0]
    const text = title.type === 'link' ? title.children[0] : title
    if (text.type !== 'text') throw new Error('Expected a plain section title in ' + slug)
    const doc =
      title.type === 'link' ? schemas.find((s) => slugOf(s) === slug && anchor(s) + '.schema.json' === title.url) : null
    if (title.type === 'link' && !doc) throw new Error('Unknown schema ' + title.url)
    const id = doc ? anchor(doc) : text.value.toLowerCase().replaceAll('.', '').replaceAll(' ', '-')
    const body = source.slice(heading.position!.end.offset, headings[i + 1]?.position!.start.offset).trim()
    const examples = (samples[slug + '/' + id] ?? []).map(({ id, name, value }) => {
      const code = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
      return { id: id + '-example', name, code, open: code.split('\n').length <= 12 }
    })
    const table = doc
      ? {
          rows: fields(doc),
          parents: parentsOf(doc),
          url: schemaUrls['../../../../../../../project-spec/' + slug + '/' + id + '.schema.json']
        }
      : null
    return { id, title: text.value, depth: heading.depth, body, table, examples }
  })
  return { intro: source.slice(0, headings[0]?.position!.start.offset).trim(), sections }
}

function parentsOf(doc: Document) {
  return (doc.allOf ?? []).map((part) => resolve(doc, part.$ref!))
}

type Source = { doc: Document; node: Schema }
type TypePart = string | Document

function typeParts(doc: Document, node: Schema): TypePart[] {
  if (node.$ref) return [resolve(doc, node.$ref)]
  if (node.const != null) return [JSON.stringify(node.const)]
  if (node.enum) return [node.enum.map((v) => JSON.stringify(v)).join(' | ')]
  if (node.anyOf) return node.anyOf.flatMap((part, i) => [...(i ? [' | '] : []), ...typeParts(doc, part)])
  if (node.items) return ['Array<', ...typeParts(doc, node.items), '>']
  if (node.additionalProperties) return ['Record<string, ', ...typeParts(doc, node.additionalProperties), '>']
  return [node.type ?? 'object']
}

export function fields(doc: Document) {
  const rows: { name: string; type: TypePart[]; required: boolean; notes: string }[] = []
  function visit(objects: Source[], prefix: string) {
    const names = new Set(objects.flatMap(({ node }) => Object.keys(node.properties ?? {})))
    for (const name of names) {
      const values = objects.flatMap(({ doc, node }) =>
        node.properties?.[name] ? [{ doc, node: node.properties[name] }] : []
      )
      const nodes = values.map((v) => v.node)
      const parts = values.map(({ doc, node }) => ({ doc, node: node.items ?? node.additionalProperties ?? node }))
      const notes = nodes.flatMap((s) => [
        s.description,
        s.default != null && 'Default: ' + JSON.stringify(s.default),
        s.minimum != null && 'Minimum: ' + s.minimum,
        s.minLength != null && 'Min length: ' + s.minLength,
        s.minItems != null && 'Min items: ' + s.minItems,
        s.maxItems != null && 'Max items: ' + s.maxItems,
        s.uniqueItems && 'Unique items',
        s.pattern && 'Pattern: ' + s.pattern
      ])
      for (const { node } of objects) {
        const deps = node.dependentRequired?.[name]
        if (deps) notes.push('Requires ' + deps.join(', '))
      }
      const path = prefix + name
      // An inline extension can add fields to an inherited array of named records.
      const type =
        values.find(({ node }) => node.$ref || node.items?.$ref || node.additionalProperties?.$ref) ??
        values.find(
          ({ node }) => node.const != null || node.enum || node.anyOf || node.items || node.additionalProperties
        ) ??
        values.find(({ node }) => node.type != null) ??
        values[0]
      rows.push({
        name: path,
        type: typeParts(type.doc, type.node),
        required: objects.some(({ node }) => node.required?.includes(name) === true),
        notes: notes.filter(Boolean).join(' · ')
      })
      if (type.node.const == null)
        visit(parts, path + (type.node.items ? '[].' : type.node.additionalProperties ? '.*.' : '.'))
    }
  }
  // Inherit top-level fields, but leave nested references in their own sections.
  visit(
    [doc, ...parentsOf(doc)].map((source) => ({ doc: source, node: source })),
    ''
  )
  return rows
}
