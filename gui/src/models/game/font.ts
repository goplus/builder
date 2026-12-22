import { reactive } from 'vue'

import { extname, join, resolve } from '@/utils/path'
import { createFileWithWebUrl } from '../common/cloud/file'
import { File, listDirs, type Files } from '../common/file'
import { ConfigFile, readConfig, writeConfig, mediaPath, addFiles } from '../common/source'
import { validateFontName } from './common/asset-name'

export const fontAssetPath = 'assets/fonts'
const fontConfigFileName = 'index.json'

type RawFontConfig = {
  faces?: { path?: string }[]
}

export class FontFamily {
  name: string
  file: File

  constructor(name: string, file: File) {
    const err = validateFontName(name)
    if (err != null) throw new Error(`invalid font family name ${name}: ${err.en}`)
    this.name = name
    this.file = file
    return reactive(this) as this
  }

  private source: ConfigFile<RawFontConfig> | null = null

  static async load(name: string, files: Files) {
    const err = validateFontName(name)
    if (err != null) throw new Error(`invalid font family name ${name}: ${err.en}`)
    const prefix = join(fontAssetPath, name)
    const configFile = files[join(prefix, fontConfigFileName)]
    if (configFile == null) throw new Error(`font configuration not found for ${name}`)
    const source = await readConfig<RawFontConfig>(configFile)
    const { config } = source
    if (config.faces?.length !== 1) throw new Error(`font family ${name} must have exactly one face`)
    const path = config.faces[0].path
    if (path == null) throw new Error(`font file path not found for ${name}`)
    const file = files[resolve(prefix, path)]
    if (file == null) throw new Error(`font file not found for ${name}: ${path}`)
    const font = new FontFamily(name, file)
    font.source = source.bind(config)
    return font
  }

  static async loadAll(files: Files) {
    const names = listDirs(files, fontAssetPath)
    return Promise.all(names.map((name) => FontFamily.load(name, files)))
  }

  export(): Files {
    const prefix = join(fontAssetPath, this.name)
    const face = this.source?.original.faces?.[0]
    const filename = mediaPath(face?.path, 'font' + extname(this.file.name))
    const config: RawFontConfig = { faces: [{ ...face, path: filename }] }
    const file = writeConfig(fontConfigFileName, config, this.source)
    return addFiles({ [join(prefix, fontConfigFileName)]: file }, { [resolve(prefix, filename)]: this.file })
  }
}

export const basicChineseFontFamilyName = 'basic-chinese'

const basicChineseFontUrl = new URL('../../assets/fonts/basic-chinese/basic-chinese.ttf', import.meta.url).href

export function createBasicChineseFontFamily() {
  return new FontFamily(basicChineseFontFamilyName, createFileWithWebUrl(basicChineseFontUrl, 'basic-chinese.ttf'))
}
