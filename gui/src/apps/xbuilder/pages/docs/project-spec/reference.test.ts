import { describe, expect, it } from 'vitest'
import { anchor, base, chapters, fields, linkTo, markdown, schemas, slugOf } from './reference'

describe('Project specification reference', () => {
  it('loads all chapters and resolves every schema in its own directory', () => {
    for (const chapter of chapters) expect(markdown(chapter.slug)).toMatch(/^# /)
    for (const doc of schemas) {
      expect(chapters.some((c) => c.slug === slugOf(doc))).toBe(true)
      expect(fields(doc).length).toBeGreaterThan(0)
      expect(linkTo(slugOf(doc), anchor(doc) + '.schema.json')).toBe(base + '/' + slugOf(doc) + '#' + anchor(doc))
    }
  })

  it('combines inherited SPX fields with Builder defaults and required flags', () => {
    const sprite = schemas.find((s) => s.title === 'GameSprite')!
    const rows = fields(sprite)
    expect(rows).toContainEqual(
      expect.objectContaining({
        name: 'x',
        type: 'number',
        required: true,
        notes: expect.stringContaining('Default: 0')
      })
    )
    expect(rows).toContainEqual(
      expect.objectContaining({ name: 'visible', type: 'boolean', notes: expect.stringContaining('Default: false') })
    )
    for (const name of [
      'costumes[].path',
      'costumes[].builder_id',
      'fAnimations.*.frameFrom',
      'fAnimations.*.builder_id'
    ]) {
      expect(rows.filter((row) => row.name === name && row.required)).toHaveLength(1)
    }
  })

  it('links chapters, referenced schemas and example disclosures to the reader', () => {
    expect(linkTo('playground-course', '../game/README.md')).toBe(base + '/game')
    expect(linkTo('game', '../spx/sprite.schema.json')).toBe(base + '/spx#sprite')
    expect(linkTo('game', '../tests/roundtrip.json')).toBe(base + '#roundtrip-example')
    expect(linkTo('project', '../../docs/openapi.yaml')).toBe('/docs/api')
  })
})
