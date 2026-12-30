<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useReducedMotion } from '@/utils/dom'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { useAsyncComputed } from '@/utils/utils'
import type { Sprite } from '@/models/game/sprite'
import { UIButton, UIChip, UIEditorSpriteItem, UIIcon, UIImg } from '@/components/ui'
import CostumesAutoPlayer from '@/components/common/CostumesAutoPlayer.vue'
import CheckerboardBackground from '@/components/editor/game/sprite/CheckerboardBackground.vue'

const props = defineProps<{ sprite: Sprite; inline?: boolean; review?: boolean }>()
const emit = defineEmits<{ progress: [seen: number, total: number] }>()

// The preview is keyed to one immutable library sprite. Keep its original animation order and timing.
const animations = props.sprite.animations.map((animation) => ({
  id: animation.id,
  name: animation.name,
  animation,
  costume: animation.costumes[0],
  image: useRenderableImageUrl(() => animation.costumes[0]?.img)[0]
}))
const costumes = props.sprite.costumes.map((costume) => ({
  id: costume.id,
  name: costume.name,
  animation: null,
  costume,
  image: useRenderableImageUrl(() => costume.img)[0]
}))
const groups = [
  { name: { zh: '造型', en: 'Costumes' }, items: costumes },
  { name: { zh: '动画', en: 'Animations' }, items: animations }
].filter((group) => group.items.length > 0)
const parts = [...animations, ...costumes]
const selected = ref((props.sprite.getDefaultAnimation() ?? animations[0] ?? props.sprite.defaultCostume)?.id)
const active = computed(() => parts.find((part) => part.id === selected.value) ?? parts[0])
const size = useAsyncComputed(async () => (props.inline ? active.value?.costume?.getRawSize() ?? null : null))
const reducedMotion = useReducedMotion()
const stopped = ref(reducedMotion.value)
const seen = ref(new Set<string>())

onMounted(() => emit('progress', 0, parts.length))

const { t } = useI18n()
function partLabel(part: (typeof parts)[number]) {
  return part.animation
    ? t({ zh: '动画 ' + part.name, en: 'Animation ' + part.name })
    : t({ zh: '造型 ' + part.name, en: 'Costume ' + part.name })
}

function select(id: string) {
  selected.value = id
  stopped.value = reducedMotion.value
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
      inline ? 'flex h-full items-center gap-3 tablet:gap-6' : 'overflow-hidden rounded-lg border border-grey-400'
    "
  >
    <div
      class="relative flex min-w-0 items-center justify-center overflow-hidden"
      :class="inline ? 'h-full w-2/5 shrink-0 rounded-md border border-grey-400 p-2 tablet:p-3' : 'h-48 p-5'"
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
    <div v-if="inline" class="h-44 max-h-full min-w-0 flex-1 overflow-y-auto overscroll-contain p-0.5 tablet:h-32">
      <div class="flex min-h-8 items-center gap-2 text-sm tablet:gap-4 tablet:text-base">
        <span class="shrink-0 text-text tablet:w-20">{{ $t({ zh: '尺寸', en: 'Size' }) }}</span>
        <span v-if="size" class="text-title tabular-nums">{{
          $t({
            zh: `${size.width} × ${size.height} 像素`,
            en: `${size.width} × ${size.height} px`
          })
        }}</span>
      </div>
      <section
        v-for="group in groups"
        :key="group.name.en"
        class="mt-2 flex flex-col gap-1 tablet:mt-3 tablet:min-h-8 tablet:flex-row tablet:items-start tablet:gap-4"
      >
        <h4 class="shrink-0 text-text tablet:w-20 tablet:leading-8">{{ $t(group.name) }}</h4>
        <span v-if="parts.length === 1 && !active.animation" class="truncate text-title tablet:leading-8">{{
          active.name
        }}</span>
        <div v-else class="flex min-w-0 flex-wrap gap-1.5 tablet:flex-1 tablet:gap-2">
          <UIChip
            v-for="part in group.items"
            :key="part.id"
            v-radar="{
              name: part.animation ? 'preview-animation' : 'preview-costume',
              attrs: { name: part.name },
              label: partLabel(part),
              desc: 'Preview this part of the sprite'
            }"
            :type="part === active ? 'primary' : 'boring'"
            class="max-w-full gap-1 px-1.5 text-title motion-reduce:transition-none tablet:px-3"
            :class="
              part === active
                ? 'border-primary-main bg-primary-200 ring-1 ring-primary-main'
                : 'border-grey-400 bg-white hover:bg-grey-300'
            "
            :aria-pressed="part === active"
            :title="part.name"
            @click="select(part.id)"
          >
            <UIIcon v-if="part.animation" type="play" class="hidden size-3 tablet:block" />
            <span class="truncate">{{ part.name }}</span>
          </UIChip>
        </div>
      </section>
    </div>
    <div v-else-if="parts.length > 1" class="flex gap-2 overflow-x-auto border-t border-grey-300 p-3">
      <UIEditorSpriteItem
        v-for="part in parts"
        :key="part.id"
        v-radar="{
          name: part.animation ? 'preview-animation' : 'preview-costume',
          attrs: { name: part.name },
          label: part.name,
          desc: 'Show this animation or costume'
        }"
        class="[&>button]:z-1"
        :name="part.name"
        :button-label="partLabel(part)"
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
        <UIIcon v-else-if="part.animation" type="play" class="absolute top-1 right-1 size-3 text-grey-700" />
      </UIEditorSpriteItem>
    </div>
  </div>
</template>
