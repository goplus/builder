<template>
  <div class="flex flex-col gap-5 text-grey-1000">
    <div v-if="scratchAssets.sprites.length">
      <h4 class="mb-2">{{ $t({ en: 'Sprites', zh: '精灵' }) }}</h4>
      <div class="grid grid-cols-6 gap-2">
        <div
          v-for="asset in scratchAssets.sprites"
          :key="asset.name"
          role="button"
          tabindex="0"
          @click="selectSprite(asset)"
        >
          <SpriteItem :asset="asset" :selected="selected.sprites.has(asset)" />
        </div>
      </div>
    </div>
    <div v-if="scratchAssets.sounds.length">
      <h4 class="mb-2">{{ $t({ en: 'Sounds', zh: '声音' }) }}</h4>
      <div class="grid grid-cols-6 gap-2">
        <div
          v-for="asset in scratchAssets.sounds"
          :key="asset.name"
          role="button"
          tabindex="0"
          @click="selectSound(asset)"
        >
          <SoundItem :asset="asset" :selected="selected.sounds.has(asset)" />
        </div>
      </div>
    </div>

    <div v-if="scratchAssets.backdrops.length">
      <h4 class="mb-2">{{ $t({ en: 'Backdrops', zh: '背景' }) }}</h4>
      <div class="grid grid-cols-6 gap-2">
        <div
          v-for="asset in scratchAssets.backdrops"
          :key="asset.name"
          role="button"
          tabindex="0"
          @click="selectBackdrop(asset)"
        >
          <BackdropItem :asset="asset" :selected="selected.backdrops.has(asset)" />
        </div>
      </div>
    </div>
    <UIButton
      v-radar="{ name: 'import-button', desc: 'Click to import selected assets from Scratch' }"
      size="large"
      class="self-end"
      :loading="importSelected.isLoading.value"
      @click="importSelected.fn"
    >
      {{
        $t({
          en: 'Import',
          zh: '导入'
        })
      }}
    </UIButton>
  </div>
</template>

<script setup lang="ts">
import type { History } from '@/components/editor/common/history'
import { shallowReactive, watch } from 'vue'
import { Sound } from '@/models/game/sound'
import { Sprite } from '@/models/game/sprite'
import { type ExportedScratchAssets, type ExportedScratchFile } from '@/utils/scratch'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { fromBlob } from '@/models/common/file'
import { useMessageHandle } from '@/utils/exception'
import { isSvgMimeType } from '@/utils/file'
import { getSVGViewBoxRect } from '@/utils/img'
import type { ExportedScratchCostume, ExportedScratchSound, ExportedScratchSprite } from '@/utils/scratch'
import { type GameProject } from '@/models/game/project'
import type { AssetModel } from '@/models/game/common/asset'
import { UIButton } from '@/components/ui'
import SoundItem from './SoundItem.vue'
import SpriteItem from './SpriteItem.vue'
import BackdropItem from './BackdropItem.vue'

const props = defineProps<{
  history: History
  signal: AbortSignal
  scratchAssets: ExportedScratchAssets
  project: GameProject
}>()

const emit = defineEmits<{
  imported: [AssetModel[]]
}>()

const selected = {
  backdrops: shallowReactive(new Set<ExportedScratchCostume>()),
  sounds: shallowReactive(new Set<ExportedScratchSound>()),
  sprites: shallowReactive(new Set<ExportedScratchSprite>())
}

watch(
  () => props.scratchAssets,
  () => {
    selected.backdrops.clear()
    selected.sounds.clear()
    selected.sprites.clear()
  }
)

const selectSprite = (sprite: ExportedScratchSprite) => {
  if (selected.sprites.has(sprite)) {
    selected.sprites.delete(sprite)
  } else {
    selected.sprites.add(sprite)
  }
}

const selectSound = (sound: ExportedScratchSound) => {
  if (selected.sounds.has(sound)) {
    selected.sounds.delete(sound)
  } else {
    selected.sounds.add(sound)
  }
}

const selectBackdrop = (backdrop: ExportedScratchCostume) => {
  if (selected.backdrops.has(backdrop)) {
    selected.backdrops.delete(backdrop)
  } else {
    selected.backdrops.add(backdrop)
  }
}

const scratchToSpxFile = (scratchFile: ExportedScratchFile) => {
  return fromBlob(`${scratchFile.name}.${scratchFile.extension}`, scratchFile.blob)
}

async function getPivotFromScratchCostume(asset: ExportedScratchCostume) {
  let x = asset.rotationCenterX
  let y = asset.rotationCenterY
  // Scratch stores SVG rotation centers in the SVG viewBox coordinate space.
  // Builder/SPX uses image-top-left as pivot origin, so subtract viewBox origin for SVG.
  if (isSvgMimeType(asset.blob.type)) {
    const svgText = await asset.blob.text()
    const viewBoxRect = getSVGViewBoxRect(svgText)
    x -= viewBoxRect.x
    y -= viewBoxRect.y
  }
  return {
    x: x / asset.bitmapResolution,
    y: y / asset.bitmapResolution
  }
}

const importSprite = async (asset: ExportedScratchSprite) => {
  const costumes = await Promise.all(
    asset.costumes.map(async (costume) => {
      const pivot = await getPivotFromScratchCostume(costume)
      return Costume.create(costume.name, scratchToSpxFile(costume), {
        bitmapResolution: costume.bitmapResolution,
        pivot
      })
    })
  )
  const sprite = Sprite.create(asset.name)
  for (const costume of costumes) {
    sprite.addCostume(costume)
  }
  return sprite
}

const importSound = async (asset: ExportedScratchSound) => {
  const file = scratchToSpxFile(asset)
  const sound = await Sound.create(asset.name, file)
  return sound
}

const importBackdrop = async (asset: ExportedScratchCostume) => {
  const file = scratchToSpxFile(asset)
  const pivot = await getPivotFromScratchCostume(asset)
  const backdrop = await Backdrop.create(asset.name, file, {
    bitmapResolution: asset.bitmapResolution,
    pivot
  })
  return backdrop
}

const importSelected = useMessageHandle(
  async () => {
    const { sprites, sounds, backdrops } = selected
    const action = { name: { en: 'Import from Scratch file', zh: '从 Scratch 项目文件导入' } }
    const imported = await Promise.all([
      ...Array.from(sprites).map(importSprite),
      ...Array.from(sounds).map(importSound),
      ...Array.from(backdrops).map(importBackdrop)
    ])
    await props.history.doAction(
      action,
      async () => {
        for (const item of imported) {
          if (item instanceof Sprite) props.project.addSprite(item)
          else if (item instanceof Sound) props.project.addSound(item)
          else props.project.stage.addBackdrop(item)
        }
        await Promise.all(imported.filter((item) => item instanceof Sprite).map((sprite) => sprite.autoFit()))
      },
      () => {
        props.signal.throwIfAborted()
        props.project.getSignal().throwIfAborted()
      }
    )
    emit('imported', imported)
  },
  // TODO: more detailed error message
  { en: 'Error encountered when importing assets', zh: '素材导入遇到错误' },
  { en: 'Assets imported', zh: '素材导入成功' }
)
</script>
