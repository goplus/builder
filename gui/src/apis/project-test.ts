import { ProjectType, Visibility, type ProjectData } from './project'

export function makeProject(name: string): ProjectData {
  return {
    id: name,
    owner: 'alice',
    name,
    displayName: name,
    type: ProjectType.Game,
    visibility: Visibility.Public,
    description: 'A game about exploring',
    instructions: 'Use the arrow keys',
    thumbnail: '',
    files: {},
    revision: 1,
    releaseCount: 0,
    latestRelease: null,
    remixedFrom: null,
    extraSettings: {},
    viewCount: 20,
    likeCount: 3,
    remixCount: 2,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  }
}
