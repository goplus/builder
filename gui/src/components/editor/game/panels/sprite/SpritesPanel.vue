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
import { UIMenu, UIMenuItem } from '@/components/ui'
import { useAddAssetFromLibrary, useAddSpriteByGen, useAddSpriteFromLocalFile } from '@/components/asset'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import SpriteList from '@/components/editor/game/sprite/SpriteList.vue'
import PanelHeader from '../common/PanelHeader.vue'

const editorState = useGameEditorState()

const selectedSprite = computed(() => editorState.selectedSprite)

const addFromLocalFile = useAddSpriteFromLocalFile()

const handleAddFromLocalFile = useMessageHandle(
  async () => {
    const sprite = await addFromLocalFile(editorState.project)
    editorState.selectSprite(sprite.id)
  },
  {
    en: 'Failed to add sprite from local file',
    zh: '从本地文件添加失败'
  }
).fn

const addAssetFromLibrary = useAddAssetFromLibrary()
const handleAddFromAssetLibrary = useMessageHandle(
  async () => {
    const { models: sprites, generated } = await addAssetFromLibrary(editorState.project, AssetType.Sprite)
    editorState.selectSprite(sprites[0].id)
    if (generated) editorState.spriteState?.select('costumes')
  },
  {
    en: 'Failed to add sprite from asset library',
    zh: '从素材库添加失败'
  }
).fn

const addSpriteByGen = useAddSpriteByGen()
const handleGenerate = useMessageHandle(
  async () => {
    const { sprite, generated } = await addSpriteByGen(editorState.project)
    editorState.selectSprite(sprite.id)
    if (generated) editorState.spriteState?.select('costumes')
  },
  {
    en: 'Failed to generate sprite',
    zh: '生成精灵失败'
  }
).fn
</script>
