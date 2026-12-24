<template>
  <EditorItemDetail :name="animation.name" @rename="emit('rename')">
    <AnimationPlayer
      :key="animation.id"
      :costumes="animation.costumes"
      :sound="sound"
      :sound-playback="animation.soundPlayback"
      :duration="animation.duration"
      class="mx-auto w-full max-w-160 flex-[1_1_0]"
    />
    <AnimationSettings :animation="animation" :sound-editable="soundEditable" />
  </EditorItemDetail>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { Animation } from '@/models/game/animation'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import EditorItemDetail from '../common/EditorItemDetail.vue'
import AnimationPlayer from './animation/AnimationPlayer.vue'
import AnimationSettings from './animation/AnimationSettings.vue'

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

const editorState = useGameEditorState()
const sound = computed(() => editorState.project.sounds.find((sound) => sound.id === props.animation.sound) ?? null)
</script>
