import { inject, type App, type InjectionKey } from 'vue'
import type { Visibility } from '@/apis/project'
import { CloudRecord, CloudRecordWithLocalBackup } from '@/models/common/cloud/storage'
import type { ProjectSerialized } from '@/models/project'
import type { SignedIn } from './user'

/**
 * Application-wide factory for independent project handles. Selects the implementation
 * and supplies dependencies. Opening the same project twice must not share revision state.
 */
export class CloudStorage {
  constructor(private readonly signedIn: SignedIn) {}

  open(owner: string, name: string, signal?: AbortSignal) {
    return CloudRecord.open(this.signedIn, owner, name, signal)
  }

  /** Enable recovery and backup maintenance. Opening alone does not restore a draft. */
  openWithLocalBackup(owner: string, name: string, signal?: AbortSignal) {
    return CloudRecordWithLocalBackup.openWithLocalBackup(this.signedIn, owner, name, signal)
  }

  create(project: ProjectSerialized, name: string, visibility: Visibility, signal?: AbortSignal) {
    return CloudRecord.create(this.signedIn, project, name, visibility, signal)
  }
}

const cloudStorageKey: InjectionKey<CloudStorage> = Symbol('CloudStorage')

export function initCloudStorage(app: App, signedIn: SignedIn) {
  app.provide(cloudStorageKey, new CloudStorage(signedIn))
}

export function useCloudStorage() {
  const storage = inject(cloudStorageKey)
  if (storage == null) throw new Error('CloudStorage not initialized')
  return storage
}
