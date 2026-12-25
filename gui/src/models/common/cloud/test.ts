import { Visibility, type ProjectData } from '@/apis/project'
import { makeProject } from '@/apis/project-test'
import { CloudProject } from './storage'

export function mockProjectData(fields: Partial<ProjectData> = {}): ProjectData {
  return { ...makeProject('project'), id: 'project-id', owner: 'owner', visibility: Visibility.Private, ...fields }
}

export function mockCloudProject(fields: Partial<ProjectData> = {}) {
  const cloudProject = new CloudProject(mockProjectData(fields))
  cloudProject.loadLocalBackup = async () => null
  cloudProject.saveLocalBackup = async () => {}
  cloudProject.clearLocalBackup = async () => {}
  return cloudProject
}
