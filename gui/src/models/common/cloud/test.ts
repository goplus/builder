import { Visibility, type ProjectRecordData } from '@/apis/project'
import { makeProject } from '@/apis/project-test'
import type { SignedIn } from '@/stores/user'
import { makeSignedInMock } from '@/stores/user/test'
import { CloudRecordWithLocalBackup } from './storage'

export function mockProjectRecordData(fields: Partial<ProjectRecordData> = {}): ProjectRecordData {
  return { ...makeProject('project'), id: 'project-id', owner: 'owner', visibility: Visibility.Private, ...fields }
}

export class TestCloudRecord extends CloudRecordWithLocalBackup {
  constructor(fields: Partial<ProjectRecordData> = {}, signedIn: SignedIn = makeSignedInMock(fields.owner ?? 'owner')) {
    super(signedIn, mockProjectRecordData(fields))
  }

  get backup() {
    return this['localBackup']
  }
}

export function mockCloudRecord(fields: Partial<ProjectRecordData> = {}, signedIn?: SignedIn) {
  const record = new TestCloudRecord(fields, signedIn)
  record.backup.load = async () => null
  record.backup.save = async () => {}
  record.backup.clear = async () => {}
  record.backup.updateRecord = async () => {}
  return record
}
