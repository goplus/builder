import { vi } from 'vitest'
import { reactive, toRaw } from 'vue'
import { ProjectType } from '@/apis/project'
import { FS } from './fs'
import { Project } from '@/models/project'
import { File, fromText, type Files } from '../common/file'
import { createFileWithUniversalUrl } from './cloud/file'

export function mockFile(name = 'mocked') {
  return fromText(name, Math.random() + '')
}

export class MockProject extends Project {
  readonly type = ProjectType.Game
  constructor(private files: Files = {}) {
    super(new FS())
    vi.spyOn(this as MockProject, 'load')
    return reactive(this) as this
  }

  setFile(path: string, file: File) {
    this.files = { ...this.files, [path]: file }
  }

  protected exportFiles() {
    return toRaw(this.files)
  }

  protected async loadFiles(files: Files) {
    this.files = { ...files }
  }
}

/** Serialize and deserialize config */
export function sndConfig<T>(config: T): T {
  return JSON.parse(JSON.stringify(config))
}

/** Serialize and deserialize files */
export function sndFiles(files: Files): Files {
  const newFiles: Files = {}
  for (const [path, file] of Object.entries(files)) {
    if (file == null) continue
    if (file.meta.universalUrl != null) {
      newFiles[path] = createFileWithUniversalUrl(file.meta.universalUrl)
    } else {
      newFiles[path] = new File(file.name, (signal?: AbortSignal) => file.arrayBuffer(signal), {
        type: file.type,
        lastModified: file.lastModified,
        meta: { ...file.meta }
      })
    }
  }
  return newFiles
}
