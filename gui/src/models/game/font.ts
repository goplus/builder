import { reactive } from 'vue'

import { extname, join, resolve } from '@/utils/path'
import { createFileWithWebUrl } from '../common/cloud/file'
import { File, listDirs, type Files } from '../common/file'
import { FS, type IFS, FSScope, type FileEntry, mediaFile, fixedFile } from '../common/fs'
import { ConfigFile, readConfig, writeConfig } from '../common/source'
import { validateFontName } from './common/asset-name'

export const fontAssetPath = 'assets/fonts'
const fontConfigFileName = 'index.json'

type RawFontConfig = {
  faces?: { path?: string }[]
}

export class FontFamily {
  name: string
  private readonly media: FileEntry
  readonly scope: FSScope
  get file(): File {
    return this.media.file!
  }

  mount(fs: IFS) {
    this.scope.moveTo(fs.cd(join(fontAssetPath, this.name)))
  }

  constructor(fs: IFS, name: string, file: File, original?: string) {
    const err = validateFontName(name)
    if (err != null) throw new Error(`invalid font family name ${name}: ${err.en}`)
    this.name = name
    this.scope = new FSScope(fs.cd(join(fontAssetPath, name)))
    const model = reactive(this) as this
    fixedFile(this.scope, fontConfigFileName, () => model.configFile, original != null)
    this.media = mediaFile(this.scope, file, 'font' + extname(file.name), original)

    return model
  }

  private source: ConfigFile<RawFontConfig> | null = null

  static async load(name: string, files: Files, fs: IFS = FS.fromFiles(files)) {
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
    const font = new FontFamily(fs, name, file, path)
    font.source = source.bind({ faces: [{ ...config.faces[0], path: font.media.path }] })
    return font
  }

  static async loadAll(files: Files, fs: IFS = FS.fromFiles(files)) {
    const names = listDirs(files, fontAssetPath)
    return Promise.all(names.map((name) => FontFamily.load(name, files, fs)))
  }

  private get configFile() {
    const face = this.source?.original.faces?.[0]
    const config: RawFontConfig = { faces: [{ ...face, path: this.media.path }] }
    return writeConfig(fontConfigFileName, config, this.source)
  }
}

export const basicChineseFontFamilyName = 'basic-chinese'

const basicChineseFontUrl = new URL('../../assets/fonts/basic-chinese/basic-chinese.ttf', import.meta.url).href

export function createBasicChineseFontFamily(fs: IFS = new FS()) {
  return new FontFamily(fs, basicChineseFontFamilyName, createFileWithWebUrl(basicChineseFontUrl, 'basic-chinese.ttf'))
}
