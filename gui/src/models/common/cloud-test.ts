import type { CloudProjectRecord } from './cloud'
import { Visibility } from '@/apis/project'
export function mockRecord(fields: Partial<CloudProjectRecord> = {}): CloudProjectRecord {
  return {
    id: 'project-id',
    owner: 'owner',
    name: 'project',
    revision: 1,
    visibility: Visibility.Private,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    remixedFrom: null,
    viewCount: 0,
    likeCount: 0,
    releaseCount: 0,
    remixCount: 0,
    ...fields
  }
}
