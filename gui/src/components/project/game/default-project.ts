import { filename } from '@/utils/path'
import { FS } from '@/models/common/fs'
import { createFileWithWebUrl } from '@/models/common/cloud/file'
import type { Files } from '@/models/common/file'
import { Backdrop } from '@/models/game/backdrop'
import { basicChineseFontFamilyName, createBasicChineseFontFamily } from '@/models/game/font'
import { GameProject } from '@/models/game/project'
import { Sound } from '@/models/game/sound'
import { Sprite } from '@/models/game/sprite'

const templateAssetUrls = import.meta.glob('./default-project/assets/**/*', {
  eager: true,
  import: 'default',
  query: '?url'
}) as Record<string, string>

const thumbnailUrl = new URL('./default-project/thumbnail.jpeg', import.meta.url).href
const templateAssetPrefix = './default-project/'

function getTemplateAssets(): Files {
  return Object.fromEntries(
    Object.entries(templateAssetUrls).map(([path, url]) => {
      const assetPath = path.slice(templateAssetPrefix.length)
      return [assetPath, createFileWithWebUrl(url, filename(assetPath))]
    })
  )
}

export async function createDefaultProject(fontPreferences: string[]) {
  const project = new GameProject(new FS())
  const files = getTemplateAssets()
  const backdropFile = files['assets/grass.svg']!
  project.stage.addBackdrop(await Backdrop.create('grass', backdropFile))
  project.stage.setExtraConfig({ autoSetCollisionLayer: true, stretchMode: true })

  const sounds = await Sound.loadAll(files)
  sounds.forEach((sound) => project.addSound(sound))

  const sprite = await Sprite.load('Squirrel', files, { sounds })
  if (sprite == null) throw new Error('default sprite not found')
  project.addSprite(sprite)

  project.setThumbnail(createFileWithWebUrl(thumbnailUrl, 'thumbnail.jpeg'))
  project.setFontPreferences(fontPreferences)
  if (fontPreferences.includes(basicChineseFontFamilyName)) {
    project.addFont(createBasicChineseFontFamily())
  }
  return project
}
