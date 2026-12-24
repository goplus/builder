<!-- eslint-disable vue/no-v-html -->

<template>
  <UIDropdownForm
    v-radar="{ name: 'bound-state-editor-dropdown-form', desc: 'Dropdown form for editing animation bound state' }"
    :title="$t(actionName)"
    style="width: 272px"
    @cancel="emit('close')"
    @confirm="handleConfirm"
  >
    <ul class="flex-[1_1_0] flex flex-wrap content-start gap-3">
      <UIBlockItem
        v-radar="{ name: 'state-default', desc: 'Click to select state \u0022default\u0022' }"
        :active="isBound(State.Default)"
        @click="handleStateItemClick(State.Default)"
      >
        <div class="h-11.5 w-11.5 flex-none [&>svg]:size-full" v-html="iconStateDefault"></div>
        <p class="w-full overflow-hidden px-2 py-0.75 text-center text-2xs whitespace-nowrap text-ellipsis text-title">
          {{ $t({ en: 'Default', zh: '默认' }) }}
        </p>
        <UICornerIcon v-show="isBound(State.Default)" type="check" />
      </UIBlockItem>
      <UIBlockItem
        v-radar="{ name: 'state-step', desc: 'Click to select state \u0022step\u0022' }"
        :active="isBound(State.Step)"
        @click="handleStateItemClick(State.Step)"
      >
        <div class="h-11.5 w-11.5 flex-none [&>svg]:size-full" v-html="iconStateStep"></div>
        <p class="w-full overflow-hidden px-2 py-0.75 text-center text-2xs whitespace-nowrap text-ellipsis text-title">
          {{ $t({ en: 'Step', zh: '行走' }) }}
        </p>
        <UICornerIcon v-show="isBound(State.Step)" type="check" />
      </UIBlockItem>
      <UIBlockItem
        v-radar="{ name: 'state-die', desc: 'Click to select state \u0022die\u0022' }"
        :active="isBound(State.Die)"
        @click="handleStateItemClick(State.Die)"
      >
        <div class="h-11.5 w-11.5 flex-none [&>svg]:size-full" v-html="iconStateDie"></div>
        <p class="w-full overflow-hidden px-2 py-0.75 text-center text-2xs whitespace-nowrap text-ellipsis text-title">
          {{ $t({ en: 'Die', zh: '死亡' }) }}
        </p>
        <UICornerIcon v-show="isBound(State.Die)" type="check" />
      </UIBlockItem>
    </ul>
  </UIDropdownForm>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import type { Animation } from '@/models/game/animation'
import { State } from '@/models/game/sprite'
import { UIDropdownForm, UICornerIcon, UIBlockItem } from '@/components/ui'
import { useEditorState } from '@/components/editor/common/EditorStateProvider.vue'
import iconStateDefault from './default.svg?raw'
import iconStateStep from './step.svg?raw'
import iconStateDie from './die.svg?raw'

const props = defineProps<{
  animation: Animation
}>()

const emit = defineEmits<{
  close: []
}>()

const editorState = useEditorState()
const actionName = { en: 'Bind state', zh: '绑定状态' }
const boundStates = ref(props.animation.sprite?.getAnimationBoundStates(props.animation.id) ?? [])

function isBound(state: State) {
  return boundStates.value.includes(state)
}

function handleStateItemClick(state: State) {
  boundStates.value = boundStates.value.includes(state)
    ? boundStates.value.filter((s) => s !== state)
    : [...boundStates.value, state]
}

async function handleConfirm() {
  await editorState.history.doAction({ name: actionName }, () => {
    const sprite = props.animation.sprite
    if (sprite == null) throw new Error('Animation has no associated sprite')
    sprite.setAnimationBoundStates(props.animation.id, boundStates.value)
  })
  emit('close')
}
</script>
