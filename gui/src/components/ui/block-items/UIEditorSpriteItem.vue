<template>
  <UIBlockItem :active="selected" :loading="loading" :interactive="!!selectable">
    <slot name="img" :style="imgStyle"></slot>
    <UIBlockItemTitle size="medium" :title="name">
      {{ name }}
      <template v-if="visible === false" #suffix>
        <UIIcon
          class="size-3.5 flex-none cursor-auto text-grey-700"
          type="eyeOff"
          :title="$t({ en: 'Invisible', zh: '不可见' })"
        />
      </template>
    </UIBlockItemTitle>
    <slot></slot>
  </UIBlockItem>
</template>
<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'
import UIBlockItem, { type DroppableState } from './UIBlockItem.vue'
import UIBlockItemTitle from './UIBlockItemTitle.vue'
import UIIcon from '../icons/UIIcon.vue'

const props = withDefaults(
  defineProps<{
    name: string
    selectable?: false | { selected: boolean }
    droppable?: DroppableState | false
    visible?: boolean | null
    loading?: boolean
  }>(),
  {
    selectable: false,
    droppable: false,
    visible: null,
    loading: false
  }
)

const selected = computed(() => props.selectable && props.selectable.selected)

const imgStyle: CSSProperties = {
  marginBottom: '2px',
  height: '60px',
  width: '60px'
}
</script>
