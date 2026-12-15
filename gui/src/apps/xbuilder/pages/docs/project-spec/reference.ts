import cases from '@xbuilder/project-spec/tests/cases.json'
import fixture from '@xbuilder/project-spec/tests/roundtrip.json'

export const base = '/docs/project-spec'
export const chapters = [
  { slug: '', label: 'Overview' },
  { slug: 'project', label: 'Project & metadata' },
  { slug: 'storage', label: 'Storage' },
  { slug: 'spx', label: 'SPX' },
  { slug: 'game', label: 'Game' },
  { slug: 'guided-course', label: 'Guided course' },
  { slug: 'playground-course', label: 'Playground course' }
]

const documents = import.meta.glob<string>('../../../../../../../project-spec/{README.md,*/README.md}', {
  eager: true,
  query: '?raw',
  import: 'default'
})
export function markdown(slug: string) {
  return documents['../../../../../../../project-spec/' + (slug ? slug + '/' : '') + 'README.md']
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
  const url = new URL(href, 'https://github.com/goplus/builder/blob/dev/project-spec/' + (slug ? slug + '/' : ''))
  if (!url.pathname.startsWith('/goplus/builder/blob/dev/')) return url.href
  const path = url.pathname.split('/project-spec/')[1]
  if (path === 'README.md') return base
  if (path?.endsWith('/README.md')) return base + '/' + path.split('/')[0]
  if (path?.endsWith('.schema.json')) return base + '/' + path.replace('/', '#').replace('.schema.json', '')
  if (path === 'tests/roundtrip.json' || path === 'tests/cases.json')
    return base + '#' + path.split('/')[1].split('.')[0] + '-example'
  if (url.pathname.endsWith('/docs/openapi.yaml')) return '/docs/api'
  return url.href
}

export function examples(slug: string) {
  const { game, guided, playground } = fixture
  switch (slug) {
    case '':
      return { roundtrip: fixture, cases }
    case 'game':
      return { stage: game.expectedStage, sprite: game.expectedSprite, animation: game.animation }
    case 'project':
      return { metadata: cases.find((c) => c.schema === 'project/metadata' && c.valid)!.value }
    case 'guided-course':
      return { index: guided.config }
    case 'playground-course':
      return { index: playground.config, video: playground.expectedVideo }
    default:
      return {}
  }
}

type Source = { doc: Document; node: Schema }
function expand({ doc, node }: Source): Source[] {
  const parts = [node, ...(node.allOf ?? [])]
  return parts.map((part) => {
    if (part.$ref == null) return { doc, node: part }
    const target = resolve(doc, part.$ref)
    return { doc: target, node: target }
  })
}

function typeLabel(node: Schema): string {
  if (node.const != null) return JSON.stringify(node.const)
  if (node.enum) return node.enum.map((v) => JSON.stringify(v)).join(' | ')
  if (node.anyOf) return node.anyOf.map(typeLabel).join(' | ')
  if (node.items) return 'Array<' + typeLabel(node.items) + '>'
  if (node.additionalProperties) return 'Record<string, ' + typeLabel(node.additionalProperties) + '>'
  return node.type ?? 'object'
}

export function fields(doc: Document) {
  const rows: { name: string; type: string; required: boolean; notes: string; references: Document[] }[] = []
  function visit(sources: Source[], prefix: string) {
    const objects = sources.flatMap(expand)
    const names = new Set(objects.flatMap(({ node }) => Object.keys(node.properties ?? {})))
    for (const name of names) {
      const values = objects.flatMap(({ doc, node }) =>
        node.properties?.[name] ? [{ doc, node: node.properties[name] }] : []
      )
      const nodes = values.map((v) => v.node)
      const parts = values.map(({ doc, node }) => ({ doc, node: node.items ?? node.additionalProperties ?? node }))
      const references = parts.flatMap(({ doc, node }) =>
        [node, ...(node.anyOf ?? []), ...(node.allOf ?? [])].flatMap((s) => (s.$ref ? [resolve(doc, s.$ref)] : []))
      )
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
      const type =
        nodes.find((s) => s.const != null || s.enum || s.items || s.additionalProperties) ??
        nodes.find((s) => s.type != null) ??
        nodes[0]
      rows.push({
        name: path,
        type: typeLabel(type),
        required: objects.some(({ node }) => node.required?.includes(name) === true),
        notes: notes.filter(Boolean).join(' · '),
        references
      })
      if (type.const == null) visit(parts, path + (type.items ? '[].' : type.additionalProperties ? '.*.' : '.'))
    }
  }
  visit([{ doc, node: doc }], '')
  return rows
}
