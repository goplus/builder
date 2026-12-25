<script setup lang="ts">
import { ref } from 'vue'

import { type GameProject } from '@/models/game/project'
import { headingToLeftRight, LeftRight, leftRightToHeading, RotationStyle, type Sprite } from '@/models/game/sprite'
import { UIButtonGroup, UIButtonGroupItem, UIDropdown, UIIcon, UINumberInput, UITooltip } from '@/components/ui'
import { useEditorState } from '@/components/editor/common/EditorStateProvider.vue'
import AnglePicker from '@/components/editor/game/common/AnglePicker.vue'

import { wrapUpdateHandler } from '../utils'

const props = defineProps<{
  sprite: Sprite
  project: GameProject
}>()

const editorState = useEditorState()

const rotateDropdownVisible = ref(false)

const spriteContext = () => ({
  sprite: props.sprite,
  history: editorState.history
})

const rotationStyleTips = {
  normal: {
    en: 'Normal: the sprite can be rotated to any heading',
    zh: '正常旋转：精灵可以被旋转到任意方向'
  },
  leftRight: {
    en: 'Left-Right: the sprite can only be flipped horizontally',
    zh: '左右翻转：精灵只可以在水平方向翻转'
  },
  none: {
    en: "Don't Rotate: the sprite will not be rotated",
    zh: '不旋转：精灵不会被旋转'
  }
}

const handleRotationStyleUpdate = wrapUpdateHandler(
  (style: RotationStyle) => {
    props.sprite.setRotationStyle(style)
    if (style === RotationStyle.None) props.sprite.setHeading(90)
    if (style === RotationStyle.LeftRight) {
      // normalize heading to 90 / -90
      const normalizedHeading = leftRightToHeading(headingToLeftRight(props.sprite.heading))
      props.sprite.setHeading(normalizedHeading)
    }
  },
  spriteContext,
  false
)
const handleHeadingUpdate = wrapUpdateHandler(
  (h: number | null) => props.sprite.setHeading(h ?? 0),
  spriteContext,
  false
)
</script>

<!-- eslint-disable vue/no-v-html -->
<template>
  <div class="flex items-center gap-3">
    <UIButtonGroup
      v-radar="{ name: 'rotation-style-control', desc: 'Control to set sprite rotation style' }"
      :value="sprite.rotationStyle"
      @update:value="(v) => handleRotationStyleUpdate(v as RotationStyle)"
    >
      <UITooltip>
        {{ $t(rotationStyleTips.normal) }}
        <template #trigger>
          <UIButtonGroupItem :value="RotationStyle.Normal">
            <UIIcon type="rotateAround" />
          </UIButtonGroupItem>
        </template>
      </UITooltip>
      <UITooltip>
        {{ $t(rotationStyleTips.leftRight) }}
        <template #trigger>
          <UIButtonGroupItem :value="RotationStyle.LeftRight">
            <UIIcon type="leftRight" />
          </UIButtonGroupItem>
        </template>
      </UITooltip>
      <UITooltip>
        {{ $t(rotationStyleTips.none) }}
        <template #trigger>
          <UIButtonGroupItem :value="RotationStyle.None">
            <UIIcon type="notRotate" />
          </UIButtonGroupItem>
        </template>
      </UITooltip>
    </UIButtonGroup>
    <UIDropdown
      v-if="sprite.rotationStyle !== RotationStyle.LeftRight"
      trigger="manual"
      placement="top"
      :visible="rotateDropdownVisible"
      :disabled="sprite.rotationStyle === RotationStyle.None"
      @click-outside="rotateDropdownVisible = false"
    >
      <template #trigger>
        <UINumberInput
          v-radar="{ name: 'heading-input', desc: 'Input to set sprite heading angle' }"
          class="flex-1 basis-30"
          :disabled="sprite.rotationStyle === RotationStyle.None"
          :min="-180"
          :max="180"
          :value="sprite.heading"
          @update:value="handleHeadingUpdate"
          @focus="rotateDropdownVisible = true"
        >
          <template #prefix>{{ $t({ en: 'Heading', zh: '朝向' }) }}</template>
        </UINumberInput>
      </template>
      <div class="flex flex-col items-center gap-3 p-3">
        <AnglePicker :model-value="sprite.heading" @update:model-value="handleHeadingUpdate" />
      </div>
    </UIDropdown>
    <UIButtonGroup
      v-show="sprite.rotationStyle === RotationStyle.LeftRight"
      v-radar="{ name: 'direction-control', desc: 'Control to set sprite left or right direction' }"
      type="text"
      :value="headingToLeftRight(sprite.heading)"
      @update:value="(v) => handleHeadingUpdate(leftRightToHeading(v as LeftRight))"
    >
      <UIButtonGroupItem :value="LeftRight.left">
        {{ $t({ en: 'Left', zh: '左' }) }}
      </UIButtonGroupItem>
      <UIButtonGroupItem :value="LeftRight.right">
        {{ $t({ en: 'Right', zh: '右' }) }}
      </UIButtonGroupItem>
    </UIButtonGroup>
  </div>
</template>
