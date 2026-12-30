<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { Sprite } from '@/models/game/sprite'
import { UIButton, UIEditorSpriteItem, UIIcon, UIImg } from '@/components/ui'
import CostumesAutoPlayer from '@/components/common/CostumesAutoPlayer.vue'
import CheckerboardBackground from '@/components/editor/game/sprite/CheckerboardBackground.vue'

const props = defineProps<{ sprite: Sprite; expanded?: boolean; review?: boolean }>()
const emit = defineEmits<{ progress: [seen: number, total: number] }>()

// The preview is keyed to one immutable library sprite. Keep its original animation order and timing.
const animations = props.sprite.animations.map((animation) => ({
  id: animation.id,
  name: animation.name,
  animation,
  image: useRenderableImageUrl(() => animation.costumes[0]?.img)[0]
}))
const costumes = props.sprite.costumes.map((costume) => ({
  id: costume.id,
  name: costume.name,
  animation: null,
  image: useRenderableImageUrl(() => costume.img)[0]
}))
const groups = [
  { name: { zh: '动画', en: 'Animations' }, items: animations },
  { name: { zh: '造型', en: 'Costumes' }, items: costumes }
].filter((group) => group.items.length > 0)
const parts = [...animations, ...costumes]
const selected = ref((props.sprite.getDefaultAnimation() ?? animations[0] ?? props.sprite.defaultCostume)?.id)
const active = computed(() => parts.find((part) => part.id === selected.value) ?? parts[0])
const stopped = ref(false)
const seen = ref(new Set<string>())

onMounted(() => emit('progress', 0, parts.length))

function select(id: string) {
  selected.value = id
  stopped.value = false
}

function markSeen(id: string) {
  if (!props.review || seen.value.has(id)) return
  seen.value.add(id)
  emit('progress', seen.value.size, parts.length)
}
</script>

<template>
  <div
    v-if="active"
    :class="
      expanded
        ? 'flex h-full min-h-0 flex-col gap-4 tablet:flex-row tablet:gap-6'
        : 'overflow-hidden rounded-lg border border-grey-400'
    "
  >
    <div
      class="relative flex min-w-0 items-center justify-center overflow-hidden"
      :class="expanded ? 'flex-1 rounded-lg border border-grey-400 p-5 tablet:p-12' : 'h-48 p-5'"
    >
      <CheckerboardBackground class="absolute inset-0" />
      <CostumesAutoPlayer
        v-if="active.animation && !stopped"
        :key="active.id"
        :costumes="active.animation.costumes"
        :duration="active.animation.duration"
        :placeholder-img="active.image.value"
        class="size-full"
        @cycle="markSeen(active.id)"
      />
      <img
        v-else-if="active.image.value"
        :key="active.id"
        :src="active.image.value"
        :alt="active.name"
        class="relative size-full object-contain [image-rendering:pixelated]"
        @load="!active.animation && markSeen(active.id)"
      />
      <UIButton
        v-if="active.animation"
        v-radar="{
          name: 'toggle-animation',
          label: stopped ? $t({ zh: '播放', en: 'Play' }) : $t({ zh: '停止', en: 'Stop' }),
          desc: 'Toggle the selected animation'
        }"
        class="absolute! right-3 bottom-3"
        shape="circle"
        type="white"
        :icon="stopped ? 'play' : 'stop'"
        @click="stopped = !stopped"
      />
    </div>
    <div
      v-if="parts.length > 1"
      :class="
        expanded
          ? 'max-h-1/2 shrink-0 space-y-6 overflow-y-auto tablet:max-h-full tablet:w-85'
          : 'flex gap-2 overflow-x-auto border-t border-grey-300 p-3'
      "
    >
      <section v-for="group in groups" :key="group.name.en" :class="expanded ? '' : 'contents'">
        <h3 v-if="expanded" class="mb-3 flex items-center gap-2 text-lg font-medium text-title">
          {{ $t(group.name) }}<span class="text-base font-normal text-grey-800">{{ group.items.length }}</span>
        </h3>
        <div class="flex gap-2" :class="expanded ? 'flex-wrap' : 'contents'">
          <UIEditorSpriteItem
            v-for="part in group.items"
            :key="part.id"
            v-radar="{
              name: part.animation ? 'preview-animation' : 'preview-costume',
              attrs: { name: part.name },
              label: part.name,
              desc: 'Show this animation or costume'
            }"
            class="[&>button]:z-1"
            :name="part.name"
            :button-label="
              part.animation
                ? $t({ zh: '动画 ' + part.name, en: 'Animation ' + part.name })
                : $t({ zh: '造型 ' + part.name, en: 'Costume ' + part.name })
            "
            :selectable="{ selected: part.id === selected }"
            @click="select(part.id)"
          >
            <template #img="{ style }"
              ><UIImg :style="style" :src="part.image.value" :loading="!part.image.value"
            /></template>
            <UIIcon
              v-if="review && seen.has(part.id)"
              type="check"
              class="absolute top-1 right-1 size-3 text-primary-700"
            />
            <UIIcon
              v-else-if="!expanded && part.animation"
              type="play"
              class="absolute top-1 right-1 size-3 text-grey-700"
            />
          </UIEditorSpriteItem>
        </div>
      </section>
    </div>
  </div>
</template>
