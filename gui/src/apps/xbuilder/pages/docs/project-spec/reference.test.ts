import { version } from '@xbuilder/project-spec/package.json'
import { describe, expect, it } from 'vitest'
import { anchor, base, chapters, chapterContent, fields, linkTo, markdown, schemas, slugOf, tag } from './reference'

describe('Project specification reference', () => {
  it('loads all chapters and resolves every schema in its own directory', () => {
    for (const chapter of chapters) expect(markdown(chapter.slug)).toMatch(/^# /)
    for (const doc of schemas) {
      expect(chapters.some((c) => c.slug === slugOf(doc))).toBe(true)
      expect(fields(doc).length).toBeGreaterThan(0)
      expect(linkTo(slugOf(doc), anchor(doc) + '.schema.json')).toBe(base + '/' + slugOf(doc) + '#' + anchor(doc))
    }
  })

  it.each(['spx', 'game'])('links %s stage and sprite fields to their respective SPX records', (slug) => {
    const { sections } = chapterContent(slug)
    for (const [id, field, title] of [
      ['index', 'backdrops', 'Backdrop'],
      ['sprite', 'costumes', 'Costume']
    ]) {
      const rows = sections.find((s) => s.id === id)!.table!.rows
      const type = rows.find((row) => row.name === field)!.type
      expect(type).toEqual(['Array<', expect.objectContaining({ title, $id: expect.stringContaining('/spx/') }), '>'])
      const nested = rows.filter((row) => row.name.startsWith(field + '[].')).map((row) => row.name)
      const extensions =
        field === 'backdrops'
          ? ['backdrops[].builder_id', 'backdrops[].builder_assetMetadata']
          : ['costumes[].builder_id']
      expect(nested).toEqual(slug === 'game' ? extensions : [])
    }
  })

  it.each(['spx', 'game'])('links the %s drawing order to its own Monitor', (slug) => {
    const stage = chapterContent(slug).sections.find((s) => s.id === 'index')!.table!.rows
    expect(stage.find((row) => row.name === 'zorder')!.type).toEqual([
      'Array<',
      'string',
      ' | ',
      expect.objectContaining({ title: 'Monitor', $id: expect.stringContaining('/' + slug + '/monitor.schema.json') }),
      '>'
    ])
    expect(stage.some((row) => row.name.startsWith('zorder[].'))).toBe(false)
  })

  it('expands inline objects and shows referenced fields in their own section', () => {
    const spx = chapterContent('spx').sections
    const rows = spx.find((s) => s.id === 'index')!.table!.rows
    for (const field of ['run', 'map']) {
      expect(rows).toContainEqual(
        expect.objectContaining({ name: field + '.width', required: false, notes: 'Requires height' })
      )
      expect(rows).toContainEqual(
        expect.objectContaining({ name: field + '.height', required: false, notes: 'Requires width' })
      )
    }
    for (const name of ['map.mode', 'camera.on']) {
      expect(rows).toContainEqual(expect.objectContaining({ name, required: false }))
    }
    const costume = spx.find((s) => s.id === 'costume')!.table!.rows
    expect(costume).toContainEqual(expect.objectContaining({ name: 'path', required: true }))
    expect(costume).toContainEqual(expect.objectContaining({ name: 'faceRight', required: false }))
  })

  it('links inherited records using the same names as their SPX sections', () => {
    const spx = chapterContent('spx').sections
    for (const { table } of chapterContent('game').sections) {
      for (const parent of table?.parents ?? []) {
        expect(spx.find((section) => section.id === anchor(parent))?.title).toBe(parent.title)
      }
    }
  })

  it('groups file rules under Project Content and keeps cloud mapping in Storage', () => {
    const project = chapterContent('project').sections
    expect(project.map(({ title, depth }) => [title, depth])).toEqual([
      ['Project Metadata', 2],
      ['Project Content', 2],
      ['Project paths', 3],
      ['File contents', 3],
      ['Embedded projects', 2]
    ])
    expect(project[0]).toMatchObject({ id: 'project-metadata', table: null })
    const portable = chapterContent('storage').sections.find((s) => s.id === 'builder-meta')!
    expect(portable).toMatchObject({ title: 'builder-meta.json', depth: 3 })
    expect(portable.examples[0].name).toBe('builder-meta.json')
    const fields = portable.table!.rows.map((row) => row.name)
    for (const name of [...fields, 'thumbnail', 'aiDescription', 'aiDescriptionHash']) {
      expect(project[0].body).toContain('| `' + name + '`')
    }
    for (const name of ['thumbnail', 'aiDescription', 'aiDescriptionHash']) {
      expect(fields).not.toContain(name)
    }
    expect(chapterContent('storage').sections.some((s) => s.id === 'cloud-storage')).toBe(true)
  })

  it('separates the overview from the usage guide', () => {
    expect(chapterContent('').sections.map((s) => s.title)).toEqual(['How to read this specification'])
    expect(chapterContent('usage').sections.map((s) => s.title)).toEqual([
      'Install the package',
      'Validating JSON files',
      'Conformance tests'
    ])
    expect(linkTo('', 'usage/README.md')).toBe(base + '/usage')
    expect(linkTo('usage', '../game/index.schema.json')).toBe(base + '/game#index')
    expect(linkTo('usage', '../tests/cases.json')).toBe(base + '/usage#cases-example')
  })

  it('uses the package version for installation and source links', () => {
    const guide = markdown('usage')
    expect(tag).toBe(`project-spec/v${version}`)
    expect(guide).toContain(`npm install --save-exact @xbuilder/project-spec@${version}\n`)
    expect(guide).toContain(`go get github.com/goplus/builder/project-spec@v${version}\n`)
    expect(linkTo('game', '../../docs/example')).toBe(`https://github.com/goplus/builder/blob/${tag}/docs/example`)
  })

  it('inherits SPX optional fields without imposing editor defaults', () => {
    const rows = chapterContent('game').sections.find((s) => s.id === 'sprite')!.table!.rows
    for (const [name, type] of [
      ['x', 'number'],
      ['visible', 'boolean']
    ]) {
      expect(rows).toContainEqual(
        expect.objectContaining({ name, type: [type], required: false, notes: expect.not.stringContaining('Default:') })
      )
    }
    expect(rows.filter((row) => row.name === 'fAnimations.*.frameFrom' && row.required)).toHaveLength(1)
  })

  it('shows editor IDs and list orders as optional independently of drawing order', () => {
    const { sections } = chapterContent('game')
    const stage = sections.find((s) => s.id === 'index')!.table!.rows
    expect(stage).toContainEqual(expect.objectContaining({ name: 'zorder', required: false }))
    for (const name of ['builder_spriteOrder', 'builder_soundOrder', 'backdrops[].builder_id']) {
      expect(stage).toContainEqual(expect.objectContaining({ name, required: false }))
    }
    const sprite = sections.find((s) => s.id === 'sprite')!.table!.rows
    for (const name of ['builder_id', 'costumes[].builder_id', 'fAnimations.*.builder_id']) {
      expect(sprite).toContainEqual(expect.objectContaining({ name, required: false }))
    }
    const font = sections.find((s) => s.id === 'font')!.table!.rows
    expect(font).toContainEqual(expect.objectContaining({ name: 'builder_id', type: ['string'], required: false }))
    expect(font).toContainEqual(expect.objectContaining({ name: 'faces', required: true }))
  })

  it('places each schema exactly once under a Markdown heading with a raw link', () => {
    for (const { slug } of chapters) {
      const { intro, sections } = chapterContent(slug)
      expect(intro).toMatch(/^# /)
      expect(new Set(sections.map((s) => s.id)).size).toBe(sections.length)
      const tables = sections.filter((s) => s.table)
      expect(tables.map((s) => s.id).sort()).toEqual(
        schemas
          .filter((doc) => slugOf(doc) === slug)
          .map(anchor)
          .sort()
      )
      for (const { table } of tables) expect(table?.url).toBeTruthy()
    }
  })

  it.each(['game', 'guided-lesson', 'playground-lesson'])('separates %s metadata from content', (slug) => {
    const { sections } = chapterContent(slug)
    expect(sections.filter((s) => s.depth === 2).map((s) => s.title)).toEqual(['Metadata', 'Content'])
    expect(sections.find((s) => s.id === 'index')?.depth).toBe(3)
  })

  it('distinguishes the learner editor from the embedded project type', () => {
    const { sections } = chapterContent('playground-lesson')
    const config = JSON.parse(sections.find((s) => s.id === 'index')!.examples[0].code)
    const example = sections.find((s) => s.id === 'embedded-game-project')!.examples[0]
    expect(config.project.type).toBe('spx')
    expect(example.name).toBe(config.project.root + '/builder-meta.json')
    expect(JSON.parse(example.code)).toMatchObject({ type: 'game', extraSettings: { artStyle: 'pixel-art' } })
  })

  it('reads standalone examples from Markdown without leaving duplicate links in the text', () => {
    const sections = chapterContent('spx').sections
    for (const [id, name, value] of [
      ['backdrop', 'backdrops[0]', 'Sky'],
      ['costume', 'costumes[0]', 'idle'],
      ['monitor', 'zorder[0]', 'Score']
    ]) {
      const section = sections.find((s) => s.id === id)!
      expect(section.body).not.toContain('[Example:')
      expect(section.examples[0].name).toBe(name)
      expect(JSON.parse(section.examples[0].code).name).toBe(value)
    }
  })

  it('shows short file examples in their own sections', () => {
    const sections = chapterContent('guided-lesson').sections.filter((s) => s.depth === 3)
    expect(sections.map((s) => s.title)).toEqual(['index.json', 'prompt.md'])
    expect(linkTo('guided-lesson', '#promptmd')).toBe(base + '/guided-lesson#' + sections[1].id)
    expect(sections[0].table?.rows[0].name).toBe('entrypoint')
    expect(JSON.parse(sections[0].examples[0].code)).toHaveProperty('entrypoint')
    expect(sections[1].examples[0]).toMatchObject({ open: true, name: 'prompt.md', code: 'Find the next step.\n' })
  })

  it('keeps test data in the usage guide and the animation example with the sprite', () => {
    const tests = chapterContent('usage').sections.find((s) => s.id === 'conformance-tests')!
    expect(tests.examples.map((e) => e.name)).toEqual(['cases.json', 'roundtrip.json'])
    expect(tests.examples.every((e) => e.testData && !e.open)).toBe(true)
    const sprite = chapterContent('game').sections.find((s) => s.id === 'sprite')!
    expect(sprite.examples[0].open).toBe(true)
    expect(JSON.parse(sprite.examples[1].code)).toEqual(JSON.parse(tests.examples[1].code).game.animation.expected)
  })

  it('links chapters, referenced schemas and example disclosures to the reader', () => {
    expect(linkTo('playground-lesson', '../game/README.md')).toBe(base + '/game')
    expect(linkTo('game', '../spx/README.md#animation')).toBe(base + '/spx#animation')
    expect(chapterContent('spx').sections.some((section) => section.id === 'animation')).toBe(true)
    expect(linkTo('game', '../spx/sprite.schema.json')).toBe(base + '/spx#sprite')
    expect(linkTo('game', '../tests/roundtrip.json')).toBe(base + '/usage#roundtrip-example')
    expect(linkTo('storage', '../../docs/openapi.yaml')).toBe('/docs/api')
  })
})
