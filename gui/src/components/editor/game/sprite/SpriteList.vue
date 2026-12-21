<script setup lang="ts">
import { type ComponentPublicInstance, computed, onBeforeUnmount, ref, shallowReactive } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { untilNotNull } from '@/utils/utils'
import { type DragSortableOptions, useDragSortable } from '@/utils/drag-and-drop'
import { Sprite } from '@/models/game/sprite'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { UIEmpty, UIScrollArea } from '@/components/ui'
import { useAddSpriteByGen } from '@/components/asset'
import SpriteGenItem from '@/components/asset/gen/sprite/SpriteGenItem.vue'
import { useEditorCtx } from '@/components/editor/game/EditorContextProvider.vue'
import SpriteItem from '@/components/editor/game/sprite/SpriteItem.vue'

const editorCtx = useEditorCtx()
const sprites = computed(() => editorCtx.project.sprites)
const selectedSprite = computed(() => editorCtx.state.selectedSprite)

function isSelected(sprite: Sprite) {
  return sprite.id === selectedSprite.value?.id
}

function handleSpriteClick(sprite: Sprite) {
  editorCtx.state.selectSprite(sprite.id)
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

const list = computed(() => [...editorCtx.project.sprites, ...editorCtx.project.spriteGens])
const listWrapper = ref<HTMLElement | null>(null)

const sortableOptions: Pick<DragSortableOptions, 'filterItem' | 'filterMove'> = {
  filterItem: (item: unknown) => {
    return item instanceof SpriteGen
  },
  filterMove: (oldIndex: number, newIndex: number) => {
    const totalList = list.value
    // spriteGens cannot be moved
    const fromItem = totalList[oldIndex]
    if (fromItem instanceof SpriteGen) return true
    // sprites can only be moved to positions before spriteGens, i.e., cannot be moved to positions of spriteGens or after
    const toItem = totalList[newIndex]
    if (toItem instanceof SpriteGen) return true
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

const addSpriteByGen = useAddSpriteByGen()

function isSpriteGenerating(sprite: Sprite) {
  return (
    sprite.costumeGens.some((g) => editorCtx.state.genState.isBusy(g)) ||
    sprite.animationGens.some((g) => editorCtx.state.genState.isBusy(g)) ||
    sprite.costumes.some((c) => editorCtx.state.genState.isEditBusy('costume', c.id))
  )
}

const handleSpriteGenClick = useMessageHandle(
  async (gen: SpriteGen) => {
    const { sprite } = await addSpriteByGen(editorCtx.project, gen)
    editorCtx.state.selectSprite(sprite.id)
  },
  {
    en: 'Failed to add generated sprite',
    zh: '添加生成的精灵失败'
  }
).fn
</script>

<template>
  <UIScrollArea class="flex-[1_0_96px]">
    <UIEmpty v-if="list.length === 0" size="medium">
      {{ $t({ en: 'Click + to add sprite', zh: '点击 + 号添加精灵' }) }}
    </UIEmpty>
    <div v-else ref="listWrapper" class="min-h-full flex flex-wrap content-start gap-2 overflow-x-clip px-2 py-3">
      <SpriteItem
        v-for="sprite in sprites"
        :key="sprite.id"
        :sprite="sprite"
        :selectable="{ selected: isSelected(sprite) }"
        :loading="isSpriteGenerating(sprite)"
        operable
        droppable
        @click="handleSpriteClick(sprite)"
      />
      <SpriteGenItem
        v-for="gen in editorCtx.project.spriteGens"
        :key="gen.id"
        :ref="(el) => setSpriteGenItemRef(el, gen)"
        :gen="gen"
        @click="handleSpriteGenClick(gen)"
      />
    </div>
  </UIScrollArea>
</template>

<style scoped>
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
