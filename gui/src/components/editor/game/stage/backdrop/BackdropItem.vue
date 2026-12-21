<script setup lang="ts">
import { computed } from 'vue'
import { UIEditorBackdropItem } from '@/components/ui'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { Backdrop } from '@/models/game/backdrop'
import { useEditorCtx } from '../../EditorContextProvider.vue'
import CornerMenu from '../../common/CornerMenu.vue'
import { useMessageHandle } from '@/utils/exception'
import { useRenameBackdrop } from '@/components/asset'
import {
  SaveAssetToLibraryMenuItem,
  RenameMenuItem,
  RemoveMenuItem,
  DuplicateMenuItem
} from '@/components/editor/game/common/'

const props = withDefaults(
  defineProps<{
    backdrop: Backdrop
    selectable?: false | { selected: boolean }
    /** `operable: true` means the backdrop can be published & removed */
    operable?: boolean
  }>(),
  {
    selectable: false,
    operable: false
  }
)

const editorCtx = useEditorCtx()
const [imgSrc, imgLoading] = useRenderableImageUrl(() => props.backdrop.img)

const radarNodeMeta = computed(() => {
  const desc = props.selectable ? 'Click to select the backdrop and view more options' : ''
  return { name: 'backdrop-item', desc, attrs: { name: props.backdrop.name } }
})

const stageRef = computed(() => {
  const stage = props.backdrop.stage
  if (stage == null) throw new Error('stage expected')
  return stage
})
const removable = computed(() => stageRef.value.backdrops.length > 1)

const { fn: handleDuplicate } = useMessageHandle(
  async () => {
    const backdrop = props.backdrop
    const action = { name: { en: `duplicate backdrop ${backdrop.name}`, zh: `复制背景 ${backdrop.name}` } }
    await editorCtx.state.history.doAction(action, () => {
      const stage = stageRef.value
      const newBackdrop = backdrop.clone()
      stage.addBackdropAfter(newBackdrop, backdrop.id)
      editorCtx.state.selectBackdrop(newBackdrop.id)
    })
  },
  {
    en: 'Failed to duplicate backdrop',
    zh: '复制背景失败'
  }
)

const loading = computed(() => editorCtx.state.genState.isEditBusy('backdrop', props.backdrop.id))

const handleRemove = useMessageHandle(
  async () => {
    const name = props.backdrop.name
    const action = { name: { en: `Remove backdrop ${name}`, zh: `删除背景 ${name}` } }
    await editorCtx.state.history.doAction(action, () => {
      void editorCtx.state.genState.cancelEdit('backdrop', props.backdrop.id)
      stageRef.value.removeBackdrop(props.backdrop.id)
    })
  },
  {
    en: 'Failed to remove backdrop',
    zh: '删除背景失败'
  }
).fn

const renameBackdrop = useRenameBackdrop()
const { fn: handleRename } = useMessageHandle(() => renameBackdrop(props.backdrop), {
  en: 'Failed to rename backdrop',
  zh: '重命名背景失败'
})
</script>

<template>
  <UIEditorBackdropItem
    v-radar="radarNodeMeta"
    :img-src="imgSrc"
    :img-loading="imgLoading"
    :name="backdrop.name"
    :selectable="selectable"
    :loading="loading"
  >
    <CornerMenu v-if="operable && selectable && selectable.selected">
      <DuplicateMenuItem
        v-radar="{ name: 'duplicate', desc: 'Click to duplicate the backdrop' }"
        @click="handleDuplicate"
      />
      <RenameMenuItem v-radar="{ name: 'rename', desc: 'Click to rename the backdrop' }" @click="handleRename" />
      <SaveAssetToLibraryMenuItem :item="backdrop" />
      <RemoveMenuItem
        v-radar="{ name: 'remove', desc: 'Click to remove the backdrop' }"
        :disabled="!removable"
        @click="handleRemove"
      />
    </CornerMenu>
  </UIEditorBackdropItem>
</template>
