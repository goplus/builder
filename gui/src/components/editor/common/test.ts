import { vi, onTestFinished } from 'vitest'
import { type WatchSource } from 'vue'
import * as projectApi from '@/apis/project'
import * as cloud from '@/models/common/cloud/file'
import type { LocalBackupData } from '@/models/common/cloud/local-backup'
import { mockCloudRecord, mockProjectRecordData } from '@/models/common/cloud/test'
import { mockFile, MockProject } from '@/models/common/test'
import { defaultProjectMetadata, type IProject } from '@/models/project'
import { makeSignedInMock, makeSignedInUser, makeSignedInUserQuery } from '@/stores/user/test'
import { CloudEditing } from './editing'

function makeFiles() {
  return {
    'file1.txt': mockFile('file1.txt'),
    'file2.txt': mockFile('file2.txt'),
    'file3.txt': mockFile('file3.txt')
  }
}

export function makeProject() {
  return new MockProject(makeFiles())
}

export function makeCloudData(owner: string, name: string, revision = 1) {
  return {
    record: mockProjectRecordData({ owner, name, revision }),
    project: {
      metadata: { ...defaultProjectMetadata, displayName: name },
      files: { 'main.spx': mockFile('main.spx') }
    }
  }
}
export function makeLocalBackupData(owner: string, name: string, revision?: number): LocalBackupData {
  return { project: makeCloudData(owner, name).project, record: { owner, name, revision } }
}

export function mockCloudWrites() {
  vi.spyOn(cloud, 'saveFiles').mockResolvedValue({ fileCollection: {}, fileCollectionHash: 'hash' })
  vi.spyOn(cloud, 'saveFile').mockResolvedValue('https://example.com/cover.png')
  return vi
    .spyOn(projectApi, 'updateProject')
    .mockImplementation(async (owner, name, params) =>
      mockProjectRecordData({ owner, name, revision: params.expectedRevision + 1 })
    )
}

export function makeBackupStore(data: LocalBackupData | null = null) {
  return {
    load: vi.fn(async () => data),
    save: vi.fn(async (serialized: LocalBackupData, _signal?: AbortSignal) => {
      void _signal
      data = serialized
    }),
    updateRecord: vi.fn(async (record: LocalBackupData['record']) => {
      if (data) data.record = record
    }),
    clear: vi.fn(async () => {
      data = null
    })
  }
}

type UIHelpers = ConstructorParameters<typeof CloudEditing>[2]

export function makeUIHelpers(overrides?: Partial<UIHelpers>): UIHelpers {
  return {
    confirmDiscardOtherBackup: vi.fn().mockResolvedValue(true),
    confirmDiscardStaleBackup: vi.fn().mockResolvedValue(true),
    openProject: vi.fn(),
    ...overrides
  }
}

export function makeEditing({
  project = makeProject(),
  cloudData = makeCloudData('owner', 'project'),
  isOnline = () => true,
  backupStore = makeBackupStore(),
  uiHelpers = makeUIHelpers(),
  userQuery = makeSignedInUserQuery(makeSignedInUser(cloudData?.record.owner ?? null))
}: Partial<{
  project: IProject
  cloudData: ReturnType<typeof makeCloudData> | null
  isOnline: WatchSource<boolean>
  backupStore: ReturnType<typeof makeBackupStore>
  uiHelpers: UIHelpers
  userQuery: ReturnType<typeof makeSignedInUserQuery>
}> = {}) {
  if (!project.displayName) project.setDisplayName('Draft')
  const cloudRecord = cloudData && mockCloudRecord(cloudData.record, makeSignedInMock(userQuery))
  if (cloudRecord && cloudData) {
    Object.assign(cloudRecord.backup, backupStore)
    vi.spyOn(cloudRecord, 'read').mockResolvedValue(cloudData.project)
  }
  const editing = new CloudEditing(project, isOnline, uiHelpers, cloudRecord)
  onTestFinished(() => editing.dispose())
  return { editing, cloudRecord, project, backupStore, uiHelpers }
}

export const autoSaveToCloudDelay = 1500 + 1 // 1.5s + 1ms

export function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
