import { describe, expect, it } from 'vitest'
import { FS } from '../../common/fs'
import { fromText } from '../../common/file'
import { Stage } from '../stage'
import { Backdrop } from '../backdrop'
import { Monitor } from './monitor'

function mockFile(name = 'mocked') {
  return fromText(name, Math.random() + '')
}

function makeStage() {
  const stage = new Stage(new FS(), '')
  const backdrop = new Backdrop(new FS(), 'default', mockFile())
  stage.addBackdrop(backdrop)

  const widget = new Monitor('monitor', {
    label: 'label11',
    target: 'MySprite',
    x: 10,
    y: 10,
    visible: true,
    variableName: 'variableName1'
  })
  stage.addWidget(widget)
  return stage
}

describe('Widget', () => {
  it('should clone correctly', () => {
    const stage = makeStage()
    const widget = stage.widgets[0]
    widget.mode = 2
    widget.style = 'scratch'

    const clone = widget.clone()
    expect(clone.id).not.toEqual(widget.id)
    expect(clone.name).toEqual(widget.name)
    expect(clone.label).toEqual(widget.label)
    expect(clone.x).toEqual(widget.x)
    expect(clone.y).toEqual(widget.y)
    expect(clone.size).toEqual(widget.size)
    expect(clone.visible).toEqual(widget.visible)

    expect(clone.type).toEqual('monitor')
    expect(clone.mode).toEqual(2)
    expect(clone.style).toEqual('scratch')
    expect(clone.target).toEqual('MySprite')
    expect(clone.variableName).toEqual('variableName1')

    stage.addWidget(clone)
    expect(clone.stage).toEqual(stage)
  })
})

describe('Monitor.load', () => {
  const score = { type: 'monitor', name: 'score', val: 'score', mode: 1 } as const

  it('preserves the order of monitor font preferences without sharing arrays', () => {
    const fontPreferences = ['Unknown Family', 'Helvetica Neue', 'Helvetica Neue', 'default']
    const monitor = Monitor.load({ ...score, fontPreferences })
    const clone = monitor.clone()
    const exported = clone.buildConfig()
    expect(Monitor.load(exported).fontPreferences).toEqual(fontPreferences)

    fontPreferences.reverse()
    clone.fontPreferences!.pop()
    exported.fontPreferences!.shift()
    expect(monitor.fontPreferences).toEqual(['Unknown Family', 'Helvetica Neue', 'Helvetica Neue', 'default'])
    expect(clone.fontPreferences).toEqual(['Unknown Family', 'Helvetica Neue', 'Helvetica Neue'])
  })

  it('inherits project font preferences when fontPreferences is null', () => {
    const monitor = Monitor.load({ ...score, fontPreferences: null })
    expect(monitor.fontPreferences).toBeNull()
    expect(monitor.clone().buildConfig()).not.toHaveProperty('fontPreferences')
  })

  it.each(['"Arial"', '["Arial",42]', '[null]'])('rejects malformed fontPreferences %s', (json) => {
    expect(() => Monitor.load({ ...score, fontPreferences: JSON.parse(json) })).toThrow(
      'fontPreferences must be an array of strings'
    )
  })

  it.each([
    { mode: 1, color: 0x5cb1d6 },
    { mode: 2, color: 0 },
    { mode: 3, color: '#805cb1d6' },
    { mode: 1, fontPreferences: ['default'] },
    { mode: 1, fontPreferences: [] },
    { mode: 3, sliderMin: -1.5, sliderMax: 20, isDiscrete: true },
    { mode: 3, sliderMin: 0, sliderMax: 0, isDiscrete: false },
    { mode: 4, width: 180, height: 260 },
    { mode: 4, width: 0, height: 0 }
  ])('should preserve monitor configuration %j', (config) => {
    const monitor = Monitor.load({ ...score, ...config })
    expect(monitor).toMatchObject(config)
    const clone = monitor.clone()
    expect(clone).toMatchObject(config)
    const exported = JSON.parse(JSON.stringify(clone.buildConfig()))
    expect(exported).toMatchObject(config)
    expect(Monitor.load(exported)).toMatchObject(config)
  })

  it.each([1, 2, 3, 4])('should default missing fields for mode %i', (mode) => {
    const monitor = Monitor.load({ type: 'monitor', name: 'monitor1', val: 'value', mode })
    expect(monitor.fontPreferences).toBeNull()
    expect(monitor).toMatchObject({ sliderMin: 0, sliderMax: 100, isDiscrete: true, width: 0, height: 0 })
    expect(monitor.buildConfig()).toEqual({ type: 'monitor', name: 'monitor1', val: 'value', mode })
    const exported = monitor.clone().buildConfig()
    expect(exported).not.toHaveProperty('color')
    expect(exported).not.toHaveProperty('fontPreferences')
    if (mode === 3) {
      expect(exported).toMatchObject({ sliderMin: 0, sliderMax: 100, isDiscrete: true })
    } else {
      expect(exported).not.toHaveProperty('sliderMin')
      expect(exported).not.toHaveProperty('sliderMax')
      expect(exported).not.toHaveProperty('isDiscrete')
    }
    if (mode === 4) {
      expect(exported).toMatchObject({ width: 0, height: 0 })
    } else {
      expect(exported).not.toHaveProperty('width')
      expect(exported).not.toHaveProperty('height')
    }
  })

  it('should default target to empty string when not provided', () => {
    const monitor = Monitor.load({
      type: 'monitor',
      name: 'monitor1',
      mode: 1,
      val: 'score',
      label: 'Score'
    })
    expect(monitor.style).toEqual('default')
    expect(monitor.target).toEqual('')
    expect(monitor.variableName).toEqual('score')
    expect(monitor.buildConfig()).not.toHaveProperty('style')
  })

  it('should load val without legacy prefix', () => {
    const monitor = Monitor.load({
      type: 'monitor',
      name: 'monitor1',
      mode: 1,
      target: 'MySprite',
      val: 'score',
      label: 'Score'
    })
    expect(monitor.target).toEqual('MySprite')
    expect(monitor.variableName).toEqual('score')
  })

  it.each([1, 2, 3, 4])('should load and preserve mode %i', (mode) => {
    const monitor = Monitor.load({
      type: 'monitor',
      name: 'monitor1',
      mode,
      style: 'scratch',
      target: 'MySprite',
      val: 'score',
      label: 'Score'
    })
    expect(monitor.mode).toEqual(mode)
    expect(monitor.style).toEqual('scratch')
    expect(monitor.target).toEqual('MySprite')
    expect(monitor.variableName).toEqual('score')
    expect(monitor.clone().mode).toEqual(mode)
    expect(monitor.buildConfig().mode).toEqual(mode)
    expect(Monitor.load(monitor.buildConfig()).mode).toEqual(mode)
    expect(monitor.buildConfig().style).toEqual('scratch')
  })

  it('should fall back to default style when style is unsupported', () => {
    const monitor = Monitor.load({
      type: 'monitor',
      name: 'monitor1',
      mode: 1,
      style: 'unsupported',
      val: 'score'
    })
    expect(monitor.style).toEqual('default')
    expect(monitor.buildConfig().style).toBe('unsupported')
  })

  it('should load val with legacy getVar: prefix', () => {
    const monitor = Monitor.load({
      type: 'monitor',
      name: 'monitor1',
      mode: 1,
      target: '',
      val: 'getVar:score',
      label: 'Score'
    })
    expect(monitor.target).toEqual('')
    expect(monitor.variableName).toEqual('score')
  })
})
