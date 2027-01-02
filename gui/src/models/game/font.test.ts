import { describe, expect, it } from 'vitest'

import { FS } from '../common/fs'
import { fromText, toConfig, type Files } from '../common/file'
import { FontFamily } from './font'

describe('FontFamily', () => {
  it('rejects empty family names', () => {
    expect(() => new FontFamily(new FS(), '', fromText('font.otf', 'font'))).toThrow('The name must not be blank')
  })

  it('loads and exports a project font', async () => {
    const files: Files = {
      'assets/fonts/basic-chinese/index.json': fromText(
        'index.json',
        '{"custom":1,"faces":[{"path":"./font.otf","weight":700}]}'
      ),
      'assets/fonts/basic-chinese/font.otf': fromText('font.otf', 'font')
    }

    const fs = FS.fromFiles(files)
    const [fontFamily] = await FontFamily.loadAll(files, fs)
    expect(fontFamily.name).toBe('basic-chinese')
    expect(fontFamily.file.name).toBe('font.otf')
    expect(fs.get('assets/fonts/basic-chinese/index.json')).toBe(files['assets/fonts/basic-chinese/index.json'])

    const target = FS.fromFiles({ 'assets/fonts/basic-chinese/font.otf': fromText('font.otf', 'other') })
    fontFamily.mount(target)
    const config = await toConfig(target.get('assets/fonts/basic-chinese/index.json')!)
    expect(config).toEqual({ custom: 1, faces: [{ path: 'font-2.otf', weight: 700 }] })
    expect(target.get('assets/fonts/basic-chinese/font-2.otf')).toBe(fontFamily.file)
  })

  it('rejects unsafe family names', () => {
    expect(() => new FontFamily(new FS(), 'a/b', fromText('font.ttf', 'font'))).toThrow('The value must not contain /')
  })

  it('rejects the reserved default family', async () => {
    const files: Files = {
      'assets/fonts/default/index.json': fromText('index.json', '{"faces":[{"path":"font.otf"}]}'),
      'assets/fonts/default/font.otf': fromText('font.otf', 'font')
    }

    await expect(FontFamily.loadAll(files)).rejects.toThrow('font family default is reserved')
  })
})
