import { filename } from '@/utils/path'
import { createFileWithWebUrl } from '@/models/common/cloud'
import type { Files } from '@/models/common/file'
import { Backdrop } from '@/models/spx/backdrop'
import { basicChineseFontFamilyName, createBasicChineseFontFamily } from '@/models/spx/font'
import { SpxProject } from '@/models/spx/project'
import { Sound } from '@/models/spx/sound'
import { Sprite } from '@/models/spx/sprite'

const templateAssetUrls = import.meta.glob('./default-project/assets/**/*', {
  eager: true,
  import: 'default',
  query: '?url'
}) as Record<string, string>

export const defaultProjectThumbnailUrl = new URL('./default-project/thumbnail.jpeg', import.meta.url).href
export const defaultProjectThumbnail = createFileWithWebUrl(defaultProjectThumbnailUrl, 'thumbnail.jpeg')
const templateAssetPrefix = './default-project/'

function getTemplateAssets(): Files {
  return Object.fromEntries(
    Object.entries(templateAssetUrls).map(([path, url]) => {
      const assetPath = path.slice(templateAssetPrefix.length)
      return [assetPath, createFileWithWebUrl(url, filename(assetPath))]
    })
  )
}

export async function createDefaultProject(owner: string, name: string, fontPreferences: string[]) {
  const project = new SpxProject(owner, name)
  const files = getTemplateAssets()
  const backdropFile = files['assets/grass.svg']!
  project.stage.addBackdrop(await Backdrop.create('grass', backdropFile))
  project.stage.setExtraConfig({ autoSetCollisionLayer: true, stretchMode: true })

  const sounds = await Sound.loadAll(files)
  sounds.forEach((sound) => project.addSound(sound))

  const sprite = await Sprite.load('Squirrel', files, { sounds })
  if (sprite == null) throw new Error('default sprite not found')
  project.addSprite(sprite)

  project.setThumbnail(defaultProjectThumbnail)
  project.setFontPreferences(fontPreferences)
  if (fontPreferences.includes(basicChineseFontFamilyName)) {
    project.addFont(createBasicChineseFontFamily())
  }
  return project
}
