import { computed, createApp, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '@/apis/project'
import { mockProjectRecordData } from '@/models/common/cloud/test'
import { makeSignedInMock } from '@/stores/user/test'
import { initCloudStorage, useCloudStorage } from './cloud'

afterEach(() => vi.restoreAllMocks())

describe('CloudStorage', () => {
  it('tracks ownership for each app across open, backed open, creation and account changes', async () => {
    const data = mockProjectRecordData()
    const get = vi.spyOn(api, 'getProject').mockResolvedValue(data)
    vi.spyOn(api, 'addProject').mockResolvedValue(data)
    const username = ref<string | null>(data.owner)
    const app = createApp({})
    const otherApp = createApp({})
    initCloudStorage(app, makeSignedInMock(null, username))
    initCloudStorage(otherApp, makeSignedInMock(null))
    const storage = app.runWithContext(useCloudStorage)
    expect(app.runWithContext(useCloudStorage)).toBe(storage)
    const other = await otherApp.runWithContext(useCloudStorage).open(data.owner, data.name)
    const draft = await storage.open(data.owner, data.name)
    const backed = await storage.openWithLocalBackup(data.owner, data.name)
    const created = await storage.create(await draft.read(), data.name, data.visibility)
    const owned = computed(() => [draft, backed, created, other].map((p) => p.isOwnedByCurrentUser))
    expect(owned.value).toEqual([true, true, true, false])
    username.value = 'other'
    expect(owned.value).toEqual([false, false, false, false])
    username.value = data.owner
    expect(owned.value).toEqual([true, true, true, false])
    username.value = null
    expect(owned.value).toEqual([false, false, false, false])
    expect(get).toHaveBeenCalledTimes(3)
  })
})
