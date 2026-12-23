<script lang="ts" setup>
import { computed } from 'vue'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { CostumeGen } from '@/models/game/gen/costume-gen'
import { UIBlockItemTitle, UIImg } from '@/components/ui'
import { useGameEditorContext } from '@/components/editor/game/EditorContextProvider.vue'
import CornerMenu from '@/components/editor/game/common/CornerMenu.vue'
import RenameMenuItem from '@/components/editor/game/common/corner-menu-item/RenameMenuItem.vue'
import RemoveMenuItem from '@/components/editor/game/common/corner-menu-item/RemoveMenuItem.vue'
import GenItem from '../common/GenItem.vue'
import costumeSVG from '../common/costume.svg?raw'

export type Operable = {
  removable: boolean
}

const props = defineProps<{
  gen: CostumeGen
  active: boolean
  // TODO: implement isDefault style
  isDefault: boolean
  operable: false | Operable
}>()

const emit = defineEmits<{
  click: []
  rename: []
  remove: []
}>()

const editorCtx = useGameEditorContext()
const [url, imageLoading] = useRenderableImageUrl(() => props.gen.result?.img)

const isLoading = computed(() => editorCtx.state.genState.isBusy(props.gen) || imageLoading.value)
const highlight = computed(() => editorCtx.state.genState.getGenerateState(props.gen).status === 'finished')
</script>

<template>
  <GenItem
    v-radar="{
      name: 'costume-generation-item',
      desc: `Click to view generation settings and preview for costume '${gen.name}'`,
      attrs: { name: gen.name }
    }"
    :placeholder="costumeSVG"
    :active="active"
    :loading="isLoading"
    :highlight="highlight"
    @click="emit('click')"
  >
    <template v-if="gen.result != null" #preview>
      <UIImg class="h-full w-full" :src="url" :loading="imageLoading" />
    </template>
    <UIBlockItemTitle :class="{ 'text-turquoise-500': isDefault }" :title="gen.name">{{ gen.name }}</UIBlockItemTitle>
    <CornerMenu v-if="operable && active">
      <RenameMenuItem v-radar="{ name: 'rename', desc: 'Click to rename the costume' }" @click="emit('rename')" />
      <RemoveMenuItem
        v-radar="{ name: 'remove', desc: 'Click to remove the costume' }"
        :disabled="!operable.removable"
        @click="emit('remove')"
      />
    </CornerMenu>
  </GenItem>
</template>
