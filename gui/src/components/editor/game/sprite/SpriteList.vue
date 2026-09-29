<script setup lang="ts">
import { type ComponentPublicInstance, computed, onBeforeUnmount, ref, shallowReactive, useSlots } from 'vue'
import { Sprite } from '@/models/game/sprite'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { useMessageHandle } from '@/utils/exception'
import { untilNotNull } from '@/utils/utils'
import { type DragSortableOptions, useDragSortable } from '@/utils/drag-and-drop'

import { useSpriteGenModal } from '@/components/asset'
import { useEditorCtx } from '@/components/editor/game/EditorContextProvider.vue'
import SpriteGenItem from '@/components/asset/gen/sprite/SpriteGenItem.vue'
import SpriteItem from '@/components/editor/game/sprite/SpriteItem.vue'
import { UIEmpty } from '@/components/ui'

const props = withDefaults(defineProps<{ layout?: 'wrap' | 'vertical' }>(), { layout: 'wrap' })
const emit = defineEmits<{ select: [] }>()
const slots = useSlots()

const editorCtx = useEditorCtx()
const sprites = computed(() => editorCtx.project.sprites)
const selectedSprite = computed(() => editorCtx.state.selectedSprite)

function isSelected(sprite: Sprite) {
  return sprite.id === selectedSprite.value?.id
}

function handleSpriteClick(sprite: Sprite) {
  editorCtx.state.selectSprite(sprite.id)
  emit('select')
}

const spriteGenItemRefs = shallowReactive(new Map<string, HTMLElement>())
function setSpriteGenItemRef(ref: Element | ComponentPublicInstance | null, gen: SpriteGen) {
  if (ref != null && '$el' in ref && ref.$el instanceof HTMLElement) spriteGenItemRefs.set(gen.id, ref.$el)
  else spriteGenItemRefs.delete(gen.id)
}

onBeforeUnmount(
  editorCtx.state.genState.registerSpritePosProvider(async (gen) => {
    const el = await untilNotNull(() => spriteGenItemRefs.get(gen.id))
    el.scrollIntoView({ block: 'nearest' })
    const rect = el.getBoundingClientRect()
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2
    }
  })
)

const addItem = Symbol('add-sprite')
const list = computed(() => [
  ...editorCtx.project.sprites,
  ...editorCtx.state.genState.sprites,
  ...(slots.add == null ? [] : [addItem])
])
const listWrapper = ref<HTMLElement | null>(null)

const sortableOptions: Pick<DragSortableOptions, 'filterItem' | 'filterMove'> = {
  filterItem: (item: unknown) => {
    return item instanceof SpriteGen || item === addItem
  },
  filterMove: (oldIndex: number, newIndex: number) => {
    const totalList = list.value
    // spriteGens cannot be moved
    const fromItem = totalList[oldIndex]
    if (fromItem instanceof SpriteGen || fromItem === addItem) return true
    // sprites can only be moved to positions before spriteGens, i.e., cannot be moved to positions of spriteGens or after
    const toItem = totalList[newIndex]
    if (toItem instanceof SpriteGen || toItem === addItem) return true
    return false
  }
}

const handleSorted = useMessageHandle(
  // sprites are always before spriteGens, so the index is correct theoretically
  async (oldIdx: number, newIdx: number) => {
    const action = { name: { en: 'Update sprite order', zh: '更新精灵顺序' } }
    await editorCtx.state.history.doAction(action, () => editorCtx.project.moveSprite(oldIdx, newIdx))
  },
  {
    en: 'Failed to update sprite order',
    zh: '更新精灵顺序失败'
  }
).fn

useDragSortable(list, listWrapper, {
  ghostClass: 'sortable-ghost-item',
  onSorted(oldIdx, newIdx) {
    handleSorted(oldIdx, newIdx)
  },
  ...sortableOptions
})

const invokeSpriteGenModal = useSpriteGenModal()

const handleSpriteGenClick = useMessageHandle(
  async (gen: SpriteGen) => {
    const result = await invokeSpriteGenModal(editorCtx.project, gen)

    await editorCtx.state.history.doAction({ name: { en: 'Add sprite', zh: '添加精灵' } }, async () => {
      editorCtx.project.addSprite(result)
      await result.autoFit()
    })
    editorCtx.state.selectSprite(result.id)
    emit('select')
  },
  {
    en: 'Failed to add generated sprite',
    zh: '添加生成的精灵失败'
  }
).fn
</script>

<template>
  <div
    ref="listWrapper"
    class="sprite-list overflow-y-auto m-0 gap-2"
    :class="props.layout === 'vertical' ? 'flex flex-col flex-nowrap' : 'flex flex-wrap content-start'"
  >
    <UIEmpty v-if="list.length === 0" size="medium">
      {{ $t({ en: 'Click + to add sprite', zh: '点击 + 号添加精灵' }) }}
    </UIEmpty>
    <SpriteItem
      v-for="sprite in sprites"
      :key="sprite.id"
      :sprite="sprite"
      :selectable="{ selected: isSelected(sprite) }"
      operable
      droppable
      @click="handleSpriteClick(sprite)"
    />
    <SpriteGenItem
      v-for="gen in editorCtx.state.genState.sprites"
      :key="gen.id"
      :ref="(el) => setSpriteGenItemRef(el, gen)"
      :gen="gen"
      @click="handleSpriteGenClick(gen)"
    />
    <slot name="add"></slot>
  </div>
</template>

<style scoped>
.sprite-list {
  flex: 1 0 112px; /* 112px: 1 row of sprite items height */
  padding: 12px 0 12px 12px; /* no right padding to allow optional scrollbar */
  scrollbar-width: thin;
}

/* Shadow-like effect */
/* TODO: Use other tools like svg-filter to achieve shadow-like effect, to avoid coupling here with `UIBlockItem` */
:deep(.sortable-ghost-item) {
  border-color: var(--ui-color-grey-400) !important;
  background-color: var(--ui-color-grey-400) !important;
}
:deep(.sortable-ghost-item *) {
  visibility: hidden;
}
</style>
