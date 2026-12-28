<script setup lang="ts">
import { computed } from 'vue'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { useMessageHandle } from '@/utils/exception'
import type { Costume } from '@/models/game/costume'
import { Sprite } from '@/models/game/sprite'
import { UIImg, UIEditorSpriteItem } from '@/components/ui'
import { useRenameCostume } from '@/components/asset'
import { RenameMenuItem, RemoveMenuItem, DuplicateMenuItem } from '@/components/editor/game/common/'
import { useGameEditorState } from '../GameEditorStateProvider.vue'
import CornerMenu from '../common/CornerMenu.vue'

const props = withDefaults(
  defineProps<{
    costume: Costume
    selectable?: false | { selected: boolean }
    operable?: boolean
    loading?: boolean
  }>(),
  {
    selectable: false,
    selected: false,
    operable: false,
    loading: false
  }
)

const editorState = useGameEditorState()
const [imgSrc, imgLoading] = useRenderableImageUrl(() => props.costume.img)

const radarNodeMeta = computed(() => {
  const desc = props.selectable ? 'Click to select the costume and view more options' : ''
  return { name: 'costume-item', desc, attrs: { name: props.costume.name } }
})

const parent = computed(() => {
  const parent = props.costume.parent
  if (parent == null) throw new Error('parent expected')
  return parent
})

const removable = computed(() => {
  const costumes = parent.value.costumes
  return costumes.length > 1
})

const { fn: handleDuplicate } = useMessageHandle(
  async () => {
    const costume = props.costume
    const parent = costume.parent
    if (!(parent instanceof Sprite)) {
      throw new Error('Only costumes whose parent is Sprite can be duplicated')
    }
    const action = { name: { en: `Duplicate costume ${costume.name}`, zh: `复制造型 ${costume.name}` } }
    await editorState.history.doAction(action, async () => {
      const newCostume = costume.clone()
      parent.addCostumeAfter(newCostume, costume.id)
      editorState.selectCostume(parent.id, newCostume.id)
    })
  },
  {
    en: 'Failed to duplicate costume',
    zh: '复制造型失败'
  }
)

const handleRemove = useMessageHandle(
  async () => {
    const name = props.costume.name
    const action = { name: { en: `Remove costume ${name}`, zh: `删除造型 ${name}` } }
    await editorState.history.doAction(action, () => {
      if (parent.value instanceof Sprite) {
        void editorState.genState.cancelEdit(props.costume)
        parent.value.removeCostume(props.costume.id)
        return
      }
      throw new Error('parent expected to be Sprite')
    })
  },
  {
    en: 'Failed to remove costume',
    zh: '删除造型失败'
  }
).fn

const renameCostume = useRenameCostume()
const { fn: handleRename } = useMessageHandle(() => renameCostume(props.costume), {
  en: 'Failed to rename costume',
  zh: '重命名造型失败'
})
</script>

<template>
  <UIEditorSpriteItem v-radar="radarNodeMeta" :selectable="selectable" :loading="loading" :name="costume.name">
    <template #img="{ style }">
      <UIImg :style="style" :src="imgSrc" :loading="imgLoading" />
    </template>
    <CornerMenu v-if="operable && selectable && selectable.selected">
      <DuplicateMenuItem
        v-radar="{ name: 'duplicate', desc: 'Click to duplicate the costume' }"
        @click="handleDuplicate"
      />
      <RenameMenuItem v-radar="{ name: 'rename', desc: 'Click to rename the costume' }" @click="handleRename" />
      <RemoveMenuItem
        v-radar="{ name: 'remove', desc: 'Click to remove the costume' }"
        :disabled="!removable"
        @click="handleRemove"
      />
    </CornerMenu>
  </UIEditorSpriteItem>
</template>
