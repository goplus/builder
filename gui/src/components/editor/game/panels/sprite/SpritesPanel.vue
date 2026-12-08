<template>
  <div class="h-full w-full overflow-hidden">
    <section
      v-radar="{ name: 'sprites-panel', desc: 'Panel for managing project sprites' }"
      class="h-full flex flex-col overflow-hidden"
    >
      <PanelHeader class="flex-none" :active="selectedSprite != null">
        {{ $t({ en: 'Sprites', zh: '精灵' }) }}
        <template #add-options>
          <UIMenu>
            <UIMenuItem
              v-radar="{ name: 'add-from-local-file', desc: 'Click to add sprite from local file' }"
              @click="handleAddFromLocalFile"
            >
              {{ $t({ en: 'Select local file', zh: '选择本地文件' }) }}
            </UIMenuItem>
            <UIMenuItem
              v-radar="{ name: 'add-from-asset-library', desc: 'Click to add sprite from asset library' }"
              @click="handleAddFromAssetLibrary"
            >
              {{ $t({ en: 'Choose from asset library', zh: '从素材库选择' }) }}
            </UIMenuItem>
            <UIMenuItem
              v-radar="{ name: 'generate-sprite', desc: 'Click to generate sprite with AI' }"
              @click="handleGenerate"
            >
              {{ $t({ en: 'Generate with AI', zh: '使用 AI 生成' }) }}
            </UIMenuItem>
          </UIMenu>
        </template>
      </PanelHeader>
      <SpriteList />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { AssetType } from '@/apis/asset'
import type { Sprite } from '@/models/game/sprite'
import { UIMenu, UIMenuItem } from '@/components/ui'
import { useAddAssetFromLibrary, useAddSpriteFromLocalFile, useGenerateSprite } from '@/components/asset'
import { useEditorCtx } from '@/components/editor/game/EditorContextProvider.vue'
import SpriteList from '@/components/editor/game/sprite/SpriteList.vue'
import PanelHeader from '../common/PanelHeader.vue'

const editorCtx = useEditorCtx()

const selectedSprite = computed(() => editorCtx.state.selectedSprite)

const addFromLocalFile = useAddSpriteFromLocalFile()

const handleAddFromLocalFile = useMessageHandle(
  async () => {
    const sprite = await addFromLocalFile(editorCtx.project)
    editorCtx.state.selectSprite(sprite.id)
  },
  {
    en: 'Failed to add sprite from local file',
    zh: '从本地文件添加失败'
  }
).fn

const addAssetFromLibrary = useAddAssetFromLibrary()
const handleAddFromAssetLibrary = useMessageHandle(
  async () => {
    let generatedSprite: Sprite | null = null
    const sprites = await addAssetFromLibrary(editorCtx.project, AssetType.Sprite, {
      onGenerated: (sprite) => {
        generatedSprite = sprite
      }
    })
    editorCtx.state.selectSprite(sprites[0].id)
    if (generatedSprite != null && sprites[0] === generatedSprite) {
      editorCtx.state.spriteState?.select('costumes')
    }
  },
  {
    en: 'Failed to add sprite from asset library',
    zh: '从素材库添加失败'
  }
).fn

const generateSprite = useGenerateSprite()
const handleGenerate = useMessageHandle(
  async () => {
    let generated = false
    const sprite = await generateSprite(null, {
      onGenerated: () => {
        generated = true
      }
    })
    editorCtx.state.selectSprite(sprite.id)
    if (generated) {
      editorCtx.state.spriteState?.select('costumes')
    }
  },
  {
    en: 'Failed to generate sprite',
    zh: '生成精灵失败'
  }
).fn
</script>
