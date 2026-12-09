<template>
  <SpriteResourceDetailLayout
    v-radar="{
      name: 'item-detail',
      desc: `Detail view of the selected item \u0022${animation.name}\u0022`,
      attrs: { name: animation.name }
    }"
    :media-size="
      firstFrame == null
        ? { width: 1, height: 1 }
        : { width: firstFrame.naturalWidth, height: firstFrame.naturalHeight }
    "
    :controls-height="animationControlsHeight"
  >
    <template #header>
      <h4 class="flex w-full items-center justify-center gap-1">
        <AssetName>{{ animation.name }}</AssetName>
        <UIIcon
          v-radar="{ name: 'rename-button', desc: 'Click to rename the selected item' }"
          class="cursor-pointer text-grey-900 transition-colors hover:text-grey-800 active:text-grey-1000"
          :title="$t({ en: 'Rename', zh: '重命名' })"
          type="edit"
          @click="emit('rename')"
        />
      </h4>
    </template>
    <AnimationPlayer
      :costumes="animation.costumes"
      :sound="sound"
      :sound-playback="animation.soundPlayback"
      :duration="animation.duration"
      class="w-full"
      :style="{ height: `calc(100% - ${animationControlsHeight}px)` }"
    />
    <template #footer>
      <AnimationSettings :animation="animation" :sound-editable="soundEditable" />
    </template>
  </SpriteResourceDetailLayout>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRenderableImage } from '@/utils/img-rendering'
import type { Animation } from '@/models/game/animation'
import { UIIcon } from '@/components/ui'
import AssetName from '@/components/asset/AssetName.vue'
import { useEditorCtx } from '@/components/editor/game/EditorContextProvider.vue'
import AnimationPlayer from './animation/AnimationPlayer.vue'
import AnimationSettings from './animation/AnimationSettings.vue'
import SpriteResourceDetailLayout, { animationControlsHeight } from './SpriteResourceDetailLayout.vue'

const props = withDefaults(
  defineProps<{
    animation: Animation
    /** If it is supported to edit sound of the animation */
    soundEditable?: boolean
  }>(),
  {
    soundEditable: true
  }
)

const emit = defineEmits<{
  rename: []
}>()

const editorCtx = useEditorCtx()
const sound = computed(() => editorCtx.project.sounds.find((sound) => sound.id === props.animation.sound) ?? null)
const [firstFrame] = useRenderableImage(() => props.animation.costumes[0]?.img ?? null)
</script>
