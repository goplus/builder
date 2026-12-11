<script setup lang="ts">
import { computed, ref } from 'vue'
import { useHovered } from '@/utils/dom'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { useMessageHandle } from '@/utils/exception'
import { useDragDroppable } from '@/utils/drag-and-drop'
import { Sprite } from '@/models/game/sprite'
import { Costume } from '@/models/game/costume'
import { Animation } from '@/models/game/animation'
import { UIImg, UIEditorSpriteItem, UIMenuItem } from '@/components/ui'
import CostumesAutoPlayer from '@/components/common/CostumesAutoPlayer.vue'
import { useRenameSprite } from '@/components/asset'
import GenerationIndicator from '@/components/asset/gen/common/GenerationIndicator.vue'
import {
  SaveAssetToLibraryMenuItem,
  RenameMenuItem,
  RemoveMenuItem,
  DuplicateMenuItem
} from '@/components/editor/game/common/'
import { useEditorCtx } from '../EditorContextProvider.vue'
import CornerMenu from '../common/CornerMenu.vue'

const props = withDefaults(
  defineProps<{
    sprite: Sprite
    selectable?: false | { selected: boolean }
    /** `operable: true` means the sprite can be published & removed */
    operable?: boolean
    autoplay?: boolean
    /** If droppable for dragging items like costumes and animations, etc. */
    droppable?: boolean
  }>(),
  {
    selectable: false,
    operable: false,
    autoplay: false,
    droppable: false
  }
)

const editorCtx = useEditorCtx()

const [imgSrc, imgLoading] = useRenderableImageUrl(() => props.sprite.defaultCostume?.img)
const wrapperRef = ref<InstanceType<typeof UIEditorSpriteItem>>()
const hovered = useHovered(() => wrapperRef.value?.$el ?? null)
const animation = computed(() => props.sprite.getDefaultAnimation())
const generating = computed(() =>
  editorCtx.state.genState.spriteResources.gens.some((item) => item.spriteId === props.sprite.id && item.busy)
)

const radarNodeMeta = computed(() => {
  const desc = props.selectable ? 'Click to select the sprite and view more options' : ''
  return { name: 'sprite-item', desc, attrs: { name: props.sprite.name } }
})

function toggleSpriteVisible() {
  const name = props.sprite.name
  const action = {
    name: {
      en: `${props.sprite.visible ? 'Hide' : 'Show'} sprite ${name}`,
      zh: `${props.sprite.visible ? '隐藏' : '显示'}精灵 ${name}`
    }
  }
  editorCtx.state.history.doAction(action, () => props.sprite.setVisible(!props.sprite.visible))
}

const { fn: handleDuplicate } = useMessageHandle(
  async () => {
    const sprite = props.sprite
    const action = { name: { en: `Duplicate sprite ${sprite.name}`, zh: `复制精灵 ${sprite.name}` } }
    await editorCtx.state.history.doAction(action, () => {
      const newSprite = sprite.clone()
      // Offset the new sprite a bit to avoid being exactly overlapped with the original one
      newSprite.setX(newSprite.x + 10)
      newSprite.setY(newSprite.y - 10)
      editorCtx.project.addSpriteAfter(newSprite, sprite.id)
      editorCtx.state.selectSprite(newSprite.id)
    })
  },
  {
    en: 'Failed to duplicate sprite',
    zh: '复制精灵失败'
  }
)

const handleRemove = useMessageHandle(
  async () => {
    const spriteId = props.sprite.id
    const spriteName = props.sprite.name
    const action = { name: { en: `Remove sprite ${spriteName}`, zh: `删除精灵 ${spriteName}` } }
    await editorCtx.state.history.doAction(action, () => editorCtx.project.removeSprite(spriteId))
  },
  {
    en: 'Failed to remove sprite',
    zh: '删除精灵失败'
  }
).fn

const duplicateCostume = useMessageHandle(
  async (costume: Costume) => {
    const action = { name: { en: `Duplicate costume`, zh: `复制造型` } }
    await editorCtx.state.history.doAction(action, async () => {
      const newCostume = costume.clone()
      props.sprite.addCostume(newCostume)
      props.sprite.setDefaultCostume(newCostume.id)
    })
  },
  {
    en: 'Failed to duplicate costume',
    zh: '复制造型失败'
  }
).fn

const renameSprite = useRenameSprite()
const { fn: handleRename } = useMessageHandle(() => renameSprite(props.sprite), {
  en: 'Failed to rename sprite',
  zh: '重命名精灵失败'
})

const duplicateAnimation = useMessageHandle(
  async (animation: Animation) => {
    const action = { name: { en: `Duplicate animation`, zh: `复制动画` } }
    await editorCtx.state.history.doAction(action, async () => {
      const newAnimation = animation.clone()
      props.sprite.addAnimation(newAnimation)
      if (animation.sprite != null) {
        const boundStates = animation.sprite.getAnimationBoundStates(animation.id)
        props.sprite.setAnimationBoundStates(newAnimation.id, boundStates, false)
      }
    })
  },
  {
    en: 'Failed to duplicate animation',
    zh: '复制动画失败'
  }
).fn

useDragDroppable(() => (props.droppable ? wrapperRef.value?.$el : null), {
  // Now styles for `ui-block-item-droppable-accept` & `ui-block-item-droppable-over` are implemented in `UIBlockItem`.
  // While the ideal way to control `UIBlockItem` is passing prop `droppable`, instead of using its internal classes directly.
  // TODO: Update API `useDragDroppable` (& `useDragSortable`) to control props instead of classes.
  acceptClass: 'ui-block-item-droppable-accept',
  overClass: 'ui-block-item-droppable-over',
  accept: (item) => {
    if (item instanceof Costume) return !props.sprite.costumes.includes(item)
    if (item instanceof Animation) return !props.sprite.animations.includes(item)
    return false
  },
  onDrop: async (item) => {
    if (item instanceof Costume) duplicateCostume(item)
    else if (item instanceof Animation) duplicateAnimation(item)
  }
})
</script>

<template>
  <UIEditorSpriteItem
    ref="wrapperRef"
    v-radar="radarNodeMeta"
    :name="sprite.name"
    :selectable="selectable"
    :visible="sprite.visible"
  >
    <GenerationIndicator v-if="generating" />
    <template #img="{ style }">
      <CostumesAutoPlayer
        v-if="animation != null && (autoplay || hovered)"
        :style="style"
        :costumes="animation.costumes"
        :duration="animation.duration"
        :placeholder-img="imgSrc"
      />
      <UIImg v-else :style="style" :src="imgSrc" :loading="imgLoading" />
    </template>
    <CornerMenu v-if="operable && selectable && selectable.selected">
      <UIMenuItem
        v-radar="{ name: 'visibility', desc: 'Click to toggle visibility the sprite' }"
        @click="toggleSpriteVisible"
      >
        {{ $t({ en: `${sprite.visible ? 'Hide' : 'Show'}`, zh: `${sprite.visible ? '隐藏' : '显示'}` }) }}
      </UIMenuItem>
      <DuplicateMenuItem
        v-radar="{ name: 'duplicate', desc: 'Click to duplicate the sprite' }"
        @click="handleDuplicate"
      />
      <RenameMenuItem v-radar="{ name: 'rename', desc: 'Click to rename the sprite' }" @click="handleRename" />
      <SaveAssetToLibraryMenuItem :item="sprite" />
      <RemoveMenuItem v-radar="{ name: 'remove', desc: 'Click to remove the sprite' }" @click="handleRemove" />
    </CornerMenu>
  </UIEditorSpriteItem>
</template>
