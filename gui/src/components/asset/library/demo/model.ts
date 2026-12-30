import footsteps from '@/components/project/game/default-project/assets/sounds/grass footsteps/sound.wav?url'
import type { ByPage } from '@/apis/common'
import type { RawSpriteConfig } from '@/models/game/sprite'
import type { LocaleMessage } from '@/utils/i18n'
import { stringifyDataUrl } from '@/utils/universal-url'
import { AssetType, Visibility, type AssetData } from '@/apis/asset'

export type Status = 'private' | 'invalid' | 'pending' | 'returned' | 'shared' | 'skipped' | 'listed'
export type Audience = 'link' | 'everyone'
export type ReviewEntry = { decision: Decision; reviewer: string; time: number; reason: string }
export type Submission = {
  status: Status
  audience: Audience
  savedBy?: string[]
  history: ReviewEntry[]
  submittedAt?: number
}
export type Sample = {
  id: string
  type: AssetType
  name: LocaleMessage
  owner: string
  frames: string[]
  costumeNames?: LocaleMessage[]
  tags: LocaleMessage[]
  result: 'recommended' | 'uncertain' | 'incomplete' | 'safe'
  initial: Status
  initialAudience?: Audience
  asset?: AssetData
}

const image = (name: string) => new URL(`./images/${name}.png`, import.meta.url).href
const pixelArt = { zh: '像素风', en: 'Pixel art' }
const character = { zh: '角色', en: 'Character' }
const beach = { zh: '海滩', en: 'Beach' }
const effect = { zh: '音效', en: 'Effect' }
const steps = { zh: '脚步声', en: 'Footsteps' }
const chime = { zh: '提示音', en: 'Chime' }
export const recommendations = {
  [AssetType.Sprite]: [character, beach, pixelArt],
  [AssetType.Backdrop]: [beach, pixelArt],
  [AssetType.Sound]: [effect, steps, chime]
}

function sprite(id: string, zh: string, en: string, costumes?: [string, string, string][]): Sample {
  return {
    id,
    type: AssetType.Sprite,
    name: { zh, en },
    owner: '小禾',
    frames: costumes?.map(([file]) => image(file)) ?? [image(id)],
    costumeNames: costumes?.map(([, zh, en]) => ({ zh, en })),
    tags: [pixelArt],
    result: 'safe',
    initial: 'private'
  }
}

export const samples: Sample[] = [
  {
    id: 'crab',
    type: AssetType.Sprite,
    name: { zh: '小红蟹', en: 'Little Red Crab' },
    owner: '小禾',
    frames: Array.from({ length: 6 }, (_, i) => image(`crab${i}`)),
    tags: [character, { zh: '螃蟹', en: 'Crab' }, pixelArt],
    result: 'recommended',
    initial: 'private'
  },
  {
    id: 'fish',
    type: AssetType.Sprite,
    name: { zh: '蓝纹鱼', en: 'Blue Fish' },
    owner: '小禾',
    frames: [image('fish')],
    tags: [character, { zh: '鱼', en: 'Fish' }, pixelArt],
    result: 'uncertain',
    initial: 'private'
  },
  {
    id: 'star',
    type: AssetType.Sprite,
    name: { zh: '小海星', en: 'Starfish' },
    owner: '小禾',
    frames: [image('star')],
    tags: [beach, { zh: '海星', en: 'Starfish' }, pixelArt],
    result: 'safe',
    initial: 'shared',
    initialAudience: 'everyone'
  },
  {
    id: 'beach',
    type: AssetType.Backdrop,
    name: { zh: '晴日沙滩', en: 'Sunny beach' },
    owner: '小禾',
    frames: [image('beach')],
    tags: [beach, pixelArt],
    result: 'safe',
    initial: 'private'
  },
  {
    id: 'footsteps',
    type: AssetType.Sound,
    name: { zh: '草地脚步声', en: 'Grass footsteps' },
    owner: '小禾',
    frames: [new URL(footsteps, window.location.href).href],
    tags: [effect, steps],
    result: 'safe',
    initial: 'private'
  },
  {
    id: 'cloud',
    type: AssetType.Sprite,
    name: { zh: '云朵', en: 'Cloud' },
    owner: '小禾',
    frames: [image('cloud')],
    tags: [],
    result: 'incomplete',
    initial: 'private'
  },
  {
    id: 'shell',
    type: AssetType.Sprite,
    name: { zh: '粉贝壳', en: 'Pink Shell' },
    owner: '桃子',
    frames: [image('shell')],
    tags: [beach, pixelArt],
    result: 'safe',
    initial: 'listed',
    initialAudience: 'everyone'
  },
  {
    id: 'palm',
    type: AssetType.Sprite,
    name: { zh: '椰子树', en: 'Palm Tree' },
    owner: '阿木',
    frames: [image('palm')],
    tags: [beach, pixelArt],
    result: 'safe',
    initial: 'listed',
    initialAudience: 'everyone'
  },
  {
    id: 'shore',
    type: AssetType.Backdrop,
    name: { zh: '落日海岸', en: 'Sunset shore' },
    owner: '阿木',
    frames: [image('sunset')],
    tags: [beach, pixelArt],
    result: 'recommended',
    initial: 'shared',
    initialAudience: 'everyone'
  },
  {
    id: 'chime',
    type: AssetType.Sound,
    name: { zh: '拾取星星', en: 'Star pickup' },
    owner: '桃子',
    frames: [new URL('./chime.wav', import.meta.url).href],
    tags: [effect, chime],
    result: 'uncertain',
    initial: 'pending'
  },
  sprite('sun', '小太阳', 'Sun'),
  sprite('orange', '橘子', 'Orange'),
  sprite('melon', '西瓜', 'Watermelon'),
  sprite('jelly', '小水母', 'Jellyfish', [
    ['jelly', '紫色', 'Purple'],
    ['jelly-blue', '蓝色', 'Blue'],
    ['jelly-pink', '粉色', 'Pink']
  ]),
  sprite('ring', '救生圈', 'Life ring'),
  sprite('boat', '帆船', 'Sailboat'),
  sprite('bubble', '泡泡', 'Bubble'),
  sprite('flag', '红旗', 'Red flag'),
  sprite('cherry', '樱桃', 'Cherries'),
  sprite('cake', '小蛋糕', 'Cupcake'),
  sprite('heart', '爱心', 'Heart'),
  sprite('gem', '蓝宝石', 'Gem'),
  sprite('coin', '金币', 'Coin'),
  sprite('key', '金钥匙', 'Key'),
  sprite('treasure', '宝箱', 'Treasure chest', [
    ['treasure', '关闭', 'Closed'],
    ['treasure-open', '打开', 'Open']
  ])
]

export function initialState(): Record<string, Submission> {
  const now = Date.now()
  return Object.fromEntries(
    samples.map((s, i) => {
      const submittedAt = now - (i + 1) * 12 * 60_000
      const history: ReviewEntry[] =
        s.initial === 'listed'
          ? [{ decision: 'list', reviewer: '林老师', time: submittedAt + 5 * 60_000, reason: '' }]
          : []
      return [s.id, { status: s.initial, audience: s.initialAudience ?? 'link', history, submittedAt }]
    })
  )
}

export function canUseLink(status: Status) {
  return status === 'shared' || status === 'skipped' || status === 'listed'
}

export function inReviewQueue({ status, audience }: Submission) {
  return status === 'pending' || status === 'returned' || (audience === 'everyone' && canUseLink(status))
}

export function changeAudience(
  { status }: Submission,
  audience: Audience
): Pick<Submission, 'status' | 'audience' | 'submittedAt'> {
  // Consent can be withdrawn. A later opt-in always needs a fresh listing decision.
  return { audience, status: canUseLink(status) ? 'shared' : status, submittedAt: Date.now() }
}

export function share(sample: Sample): Status {
  if (sample.result === 'incomplete') return 'invalid'
  if (sample.result === 'uncertain') return 'pending'
  return 'shared'
}

export type Decision = 'allow' | 'return' | 'list' | 'skip' | 'delist'

export const decisions: Record<Decision, LocaleMessage> = {
  allow: { zh: '允许分享', en: 'Allow sharing' },
  return: { zh: '退回', en: 'Return' },
  list: { zh: '确认收录', en: 'List in search' },
  skip: { zh: '不收录', en: 'Keep unlisted' },
  delist: { zh: '取消收录', en: 'Remove from search' }
}

export function review({ status, audience }: Submission, decision: Decision, previewed: boolean): Status {
  if (status === 'pending') {
    if (decision === 'allow' && previewed) return 'shared'
    if (decision === 'return') return 'returned'
  }
  if (audience !== 'everyone') return status
  if (status === 'shared' || status === 'skipped') {
    if (decision === 'list' && previewed) return 'listed'
    if (decision === 'skip') return 'skipped'
  }
  if (status === 'listed' && decision === 'delist') return 'skipped'
  return status
}

export function search(
  state: Record<string, Submission>,
  source: 'public' | 'personal',
  keyword: string,
  type = AssetType.Sprite,
  catalog = samples,
  owner?: string,
  viewer = 'guest'
) {
  const query = keyword.trim().toLowerCase()
  return catalog.filter((s) => {
    if (s.type !== type) return false
    const { status, audience, savedBy } = state[s.id]
    if (
      source === 'public'
        ? audience !== 'everyone' || status !== 'listed'
        : s.owner !== owner && !(savedBy?.includes(viewer) && canUseLink(status))
    )
      return false
    return [s.name, ...s.tags].some(({ zh, en }) => zh.includes(query) || en.toLowerCase().includes(query))
  })
}

// Local submissions precede the remote library. Their count can shift a page boundary.
export async function libraryPage(
  assets: AssetData[],
  page: number,
  size: number,
  fetchPage: (page: number) => Promise<ByPage<AssetData>>
) {
  const offset = (page - 1) * size
  const data = assets.slice(offset, offset + size)
  const remoteOffset = Math.max(0, offset - assets.length)
  const remotePage = Math.floor(remoteOffset / size) + 1
  const result = await fetchPage(remotePage)
  data.push(...result.data.slice(remoteOffset % size, (remoteOffset % size) + size - data.length))
  if (data.length < size && remotePage * size < result.total) {
    const next = await fetchPage(remotePage + 1)
    data.push(...next.data.slice(0, size - data.length))
  }
  return { data, total: assets.length + result.total }
}

// Feed demo files through the same importers as library assets.
function filesFor(sample: Sample, displayName: string) {
  if (sample.type === AssetType.Sound) {
    const base = `assets/sounds/${displayName}`
    return {
      [`${base}/index.json`]: stringifyDataUrl('application/json', JSON.stringify({ path: 'clip.wav' })),
      [`${base}/clip.wav`]: sample.frames[0]
    }
  }
  if (sample.type === AssetType.Backdrop) {
    const config = { name: displayName, path: 'image.png', imageWidth: 960, imageHeight: 540 }
    return {
      'assets/__backdrop__.json': stringifyDataUrl('application/json', JSON.stringify(config)),
      'assets/image.png': sample.frames[0]
    }
  }
  const base = `assets/sprites/${displayName}`
  const files: Record<string, string> = {}
  sample.frames.forEach((url, index) => {
    files[`${base}/${index}.png`] = url
  })
  const zh = displayName === sample.name.zh
  const cover = { name: zh ? '默认' : 'Default', path: '0.png' }
  const config: RawSpriteConfig = { costumes: [cover] }
  if (sample.costumeNames) {
    config.costumes = sample.costumeNames.map((name, i) => ({ name: zh ? name.zh : name.en, path: `${i}.png` }))
  }
  if (sample.id === 'crab') {
    const [idle, walk, wave] = zh ? ['待机', '横走', '挥钳'] : ['Idle', 'Walk', 'Wave']
    config.costumes = [0, 0, 3, 1, 2, 3, 4, 5, 0, 5, 1, 5, 2].map((frame, index) => ({
      name: index === 0 ? cover.name : `frame${index}`,
      path: `${frame}.png`,
      x: 96,
      y: 68,
      imageWidth: 192,
      imageHeight: 136
    }))
    config.defaultAnimation = idle
    config.animBindings = { step: walk }
    config.fAnimations = {
      [idle]: { frameFrom: 'frame1', frameTo: 'frame2', frameFps: 2 },
      [walk]: { frameFrom: 'frame3', frameTo: 'frame8', frameFps: 10 },
      [wave]: { frameFrom: 'frame9', frameTo: 'frame12', frameFps: 5 }
    }
  }
  files[`${base}/index.json`] = stringifyDataUrl('application/json', JSON.stringify(config))
  return files
}

export function toAsset(sample: Sample, displayName: string, status = sample.initial): AssetData {
  if (sample.asset) return sample.asset
  return {
    id: sample.id,
    owner: sample.owner,
    displayName,
    files: filesFor(sample, displayName),
    filesHash: sample.id,
    type: sample.type,
    visibility: status === 'listed' ? Visibility.Public : Visibility.Private,
    description: '',
    extraSettings: {}
  }
}

export const statusLabels: Record<Status, LocaleMessage> = {
  private: { zh: '私有', en: 'Private' },
  invalid: { zh: '文件不完整', en: 'Incomplete files' },
  pending: { zh: '待安全复核', en: 'Safety review' },
  returned: { zh: '已退回', en: 'Returned' },
  shared: { zh: '待收录', en: 'Pending listing' },
  skipped: { zh: '未收录', en: 'Unlisted' },
  listed: { zh: '已收录', en: 'Listed' }
}
