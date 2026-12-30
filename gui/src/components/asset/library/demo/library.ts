import localforage from 'localforage'
import { computed, onScopeDispose, shallowRef } from 'vue'
import { type AssetData, AssetType } from '@/apis/asset'
import { type File, type Files, toNativeFile } from '@/models/common/file'
import { hashFileCollection } from '@/models/common/hash'
import type { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { Sound } from '@/models/game/sound'
import {
  asset2Backdrop,
  asset2Sound,
  asset2Sprite,
  humanizeAssetType,
  type AssetModel
} from '@/models/game/common/asset'
import { canUseLink, initialState, samples, share, type Audience, type Sample, type Submission } from './model'

const storageKey = 'builder-asset-demo-v3'
const changed = 'asset-library-changed'
const assets = localforage.createInstance({ name: 'builder-asset-demo', storeName: 'assets' })

export function isLocalEditor(project: GameProject) {
  return project.owner == null && project.name === 'assets'
}

// Opening a share link uses a different library from the original creator.
export function localOwnerName() {
  return new URLSearchParams(window.location.search).has('asset') ? '访客' : '小禾'
}

function load() {
  const stored = localStorage.getItem(storageKey)
  if (stored != null) {
    const state = JSON.parse(stored) as Record<string, Submission>
    // Legacy links never included consent to public discovery.
    for (const [id, submission] of Object.entries(state)) {
      if (submission.audience != null) continue
      submission.audience = samples.find((s) => s.id === id)?.initialAudience ?? 'link'
      if (submission.audience === 'link' && canUseLink(submission.status)) submission.status = 'shared'
    }
    return { ...initialState(), ...state }
  }
  const state = initialState()
  localStorage.setItem(storageKey, JSON.stringify(state))
  return state
}

function persist(state: Record<string, Submission>) {
  localStorage.setItem(storageKey, JSON.stringify(state))
  window.dispatchEvent(new Event(changed))
}

async function dataUrl(file: File) {
  const blob = await toNativeFile(file)
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

// Only the built-in, signed-out editor needs a substitute for cloud file storage.
export async function saveLocalFiles(files: Files) {
  const entries = await Promise.all(
    Object.entries(files).map(async ([path, file]) => [path, await dataUrl(file!)] as const)
  )
  const fileCollection = Object.fromEntries(entries)
  return { fileCollection, fileCollectionHash: await hashFileCollection(fileCollection) }
}

export function submissionId(asset: AssetData) {
  return samples.some((item) => item.id === asset.id) ? asset.id : `asset-${asset.id}-${asset.filesHash}`
}

export async function registerAsset(asset: AssetData, model?: AssetModel) {
  const id = submissionId(asset)
  if (load()[id]) return id
  const source =
    model ??
    (await (asset.type === AssetType.Sprite
      ? asset2Sprite(asset)
      : asset.type === AssetType.Sound
        ? asset2Sound(asset)
        : asset2Backdrop(asset)))
  // Keep only a cover here. The asset itself contains the animation groups, timing and pivots.
  const cover =
    source instanceof Sprite
      ? (source.defaultCostume ?? source.getAllCostumes()[0])?.img
      : source instanceof Sound
        ? source.file
        : source.img
  const frames = cover ? [await dataUrl(cover)] : []
  const sample: Sample = {
    id,
    asset,
    type: asset.type,
    owner: asset.owner,
    frames,
    initial: 'private',
    name: { zh: asset.displayName, en: asset.displayName },
    tags: [humanizeAssetType(asset.type)],
    result: frames.length === 0 ? 'incomplete' : asset.type === AssetType.Sound ? 'uncertain' : 'safe'
  }
  await assets.setItem(id, sample)
  const latest = load()
  latest[id] ??= { status: 'private', audience: 'link', history: [] }
  persist(latest)
  return id
}

export function useDemoLibrary() {
  const state = shallowRef(load())
  const extra = shallowRef<Sample[]>([])
  const catalog = computed(() => [...samples, ...extra.value])
  let loaded = ''
  async function sync() {
    state.value = load()
    const ids = Object.keys(state.value).filter((id) => id.startsWith('asset-'))
    const key = ids.join(',')
    if (key === loaded) return
    loaded = key
    const records = await Promise.all(ids.map((id) => assets.getItem<Sample>(id)))
    if (key === loaded) extra.value = records.filter((record): record is Sample => record != null)
  }
  function onStorage(event: StorageEvent) {
    if (event.key === storageKey) void sync()
  }
  const ready = sync()
  window.addEventListener('storage', onStorage)
  window.addEventListener(changed, sync)
  onScopeDispose(() => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(changed, sync)
  })

  function store(id: string, change: Partial<Submission>) {
    const latest = load()
    const current = state.value[id]
    if (
      latest[id]?.status !== current.status ||
      latest[id].audience !== current.audience ||
      latest[id].submittedAt !== current.submittedAt
    ) {
      void sync()
      return false
    }
    persist({ ...latest, [id]: { ...latest[id], ...change } })
    return true
  }

  function submit(sample: Sample, audience: Audience) {
    if (state.value[sample.id].status === 'private')
      store(sample.id, { status: share(sample), audience, submittedAt: Date.now() })
  }
  return { state, store, catalog, ready, submit }
}
