import { describe, expect, it } from 'vitest'
import type { GuidedCourse } from '@/apis/course'
import type { CourseSeries } from '@/apis/course-series'
import { fromText, toText } from '@/models/common/file'
import { CourseDuplicationDemo } from './duplication-demo'

function setup() {
  const source: GuidedCourse = {
    id: 'first',
    owner: 'author',
    kind: 'guided',
    title: 'First lesson',
    thumbnail: 'data:image/png;base64,',
    content: { entrypoint: '/editor', prompt: 'Original instructions' },
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  }
  const series: CourseSeries = {
    id: 'series',
    owner: source.owner,
    kind: source.kind,
    title: 'Series',
    thumbnail: '',
    description: '',
    courseIDs: [source.id],
    units: [{ id: 'unit', title: 'Unit', courseIDs: [source.id] }],
    order: 1,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt
  }
  return { source, series, demo: new CourseDuplicationDemo(series, [source], series.units) }
}

describe('course duplication frontend demo', () => {
  it('places a complete independent copy after the source without changing loaded server data', () => {
    const { source, series, demo } = setup()
    const copy = demo.duplicate(source.id, '-副本')
    expect(copy.id).not.toBe(source.id)
    expect(copy.title).toBe('First lesson-副本')
    expect(copy.content).toEqual(source.content)
    expect(copy.content).not.toBe(source.content)
    expect(copy.thumbnail).toBe(source.thumbnail)
    expect(demo.data.value.series.units[0].courseIDs).toEqual([source.id, copy.id])
    expect(demo.data.value.courses.map((course) => course.id)).toEqual([source.id, copy.id])
    demo.updateCourse(copy.id, { title: 'Changed copy', content: { entrypoint: '/elsewhere', prompt: 'Changed' } })
    expect(demo.data.value.courses[0]).toEqual(source)
    expect(series.courseIDs).toEqual([source.id])
    expect(series.units[0].courseIDs).toEqual([source.id])
  })

  it('keeps saved local files when duplicating a copy, with later saves remaining independent', async () => {
    const { source, demo } = setup()
    const first = demo.duplicate(source.id, '-副本')
    demo.saveFiles(first.id, { 'scene.txt': fromText('scene.txt', 'Local scene') })
    const second = demo.duplicate(first.id, '-副本')
    demo.saveFiles(first.id, { 'scene.txt': fromText('scene.txt', 'Revised scene') })
    expect(await toText(demo.getFiles(second.id)!['scene.txt']!)).toBe('Local scene')
    expect(demo.getFiles(source.id)).toBeNull()
    demo.removeCourse(first.id)
    expect(demo.getFiles(first.id)).toBeNull()
    expect(demo.data.value.series.courseIDs).toEqual([source.id, second.id])
    expect(demo.data.value.series.units[0].courseIDs).toEqual([source.id, second.id])
  })

  it('supports series without units and keeps repeated copies distinct', () => {
    const { source, series } = setup()
    const demo = new CourseDuplicationDemo({ ...series, units: [] }, [source], [])
    const first = demo.duplicate(source.id, '-副本')
    const second = demo.duplicate(source.id, '-副本')
    expect(first.id).not.toBe(second.id)
    expect(first.title).toBe(second.title)
    expect(demo.data.value.series.units).toEqual([])
    expect(demo.data.value.series.courseIDs).toEqual([source.id, second.id, first.id])
  })
})
