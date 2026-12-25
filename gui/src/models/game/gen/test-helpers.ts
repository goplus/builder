import { vi } from 'vitest'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import type { TaskType } from '@/apis/aigc'
import * as cloud from '@/models/common/cloud/file'
import type { MockAigcApis } from './aigc-mock'

export function mockSaveFile() {
  cloud.cloudFileHelpers.setConfig({
    baseUrl: 'https://bucket.example.com',
    bucket: 'mock-bucket'
  })
  return vi.spyOn(cloud, 'saveFile').mockImplementation(async (file) => {
    return `kodo://mock-bucket/${file.name}`
  })
}

export function blockFirstTask(aigcMock: MockAigcApis, taskType: TaskType) {
  let release!: () => void
  const blocked = new Promise<void>((resolve) => {
    release = resolve
  })
  let first = true
  aigcMock.registerTaskHandler(taskType, async function* (_task, _params, defaultHandler) {
    if (first) {
      first = false
      await blocked
    }
    yield* defaultHandler()
  })
  return release
}

export function injectTaskNotFound(aigcMock: MockAigcApis) {
  aigcMock.injectErrorOnce(
    'subscribeTaskEvents',
    new ApiException(ApiExceptionCode.errorNotFound, 'task not found', {
      req: new Request('https://example.com/aigc/tasks/missing/events')
    })
  )
}
