<script lang="ts">
import { fieldDots, type LoadingDot } from './dot-field'
import { gameCellSize, gameGrid, gameLayout, type Game } from './generation-game'
import type { DotFrame } from './GenLoading.vue'

const mazeBlendMs = 240
const pelletFadeMs = 160

function pelletAlpha(game: Game, row: number, column: number, reduced: boolean, now: number) {
  // Out-of-range columns would alias a neighboring row's cell key.
  if (column < 0 || column >= game.columns) return 0
  const key = row * game.columns + column
  if (!game.pellets.has(key)) return 0
  const eatenAt = game.eaten.get(key)
  if (eatenAt == null) return 0.65
  if (reduced) return 0
  const opacity = Math.max(0, Math.min(1, 1 - (now - eatenAt) / pelletFadeMs))
  return 0.65 * opacity
}

function gameBlend(game: Game | null, reduced: boolean, now: number) {
  if (game == null) return 0
  return reduced ? 1 : Math.max(0, Math.min(1, (now - game.startedAt) / mazeBlendMs))
}

/**
 * One frame of the playable loading dot field, blending smoothly into maze pellets when active.
 * @returns The dots to paint, or null when the viewport is too small to draw.
 */
export function gameLoadingDots(options: DotFrame & { game: Game | null }): LoadingDot[] | null {
  const { width, height, seed, started, reduced, now, game } = options
  const layout = game != null ? { ...game, ...gameLayout(game, width, height) } : gameGrid(width, height)
  return fieldDots({
    width,
    height,
    grid: {
      columns: layout.columns,
      rows: layout.rows,
      spacing: gameCellSize * layout.scale,
      x: layout.x,
      y: layout.y
    },
    clipped: false,
    radius: 1.7 * layout.scale,
    seed,
    time: reduced ? 0 : ((game?.startedAt ?? now) - started) / 1000,
    reduced,
    blend: gameBlend(game, reduced, now),
    targetAlpha: game == null ? null : (row, column) => pelletAlpha(game, row, column, reduced, now)
  })
}
</script>

<script setup lang="ts">
import { computed, ref, toRaw, watch } from 'vue'
import GenLoading from './GenLoading.vue'
import GenerationGame from './GenerationGame.vue'

const props = withDefaults(
  defineProps<{
    cover?: boolean
    visible?: boolean
    playable?: boolean | null
    completed?: boolean
  }>(),
  {
    cover: false,
    visible: true,
    playable: null,
    completed: false
  }
)

const game = ref<Game | null>(null)
const pelletFadeEnd = ref(0)
watch(
  () => game.value?.eaten.size ?? 0,
  (size) => {
    pelletFadeEnd.value = size === 0 ? 0 : performance.now() + pelletFadeMs
  }
)

// Keep mounted during win celebration only while loading is still running or completed (never on failure).
const celebrating = computed(
  () =>
    (props.visible || props.completed) &&
    (game.value?.status === 'won' || (props.completed && game.value?.status === 'playing'))
)

const animateUntil = computed(() => {
  const current = game.value
  if (current == null) return Infinity
  return Math.max(current.startedAt + mazeBlendMs, pelletFadeEnd.value)
})

// Recreate the renderer when `game` switches between null and active so GenLoading repaints immediately.
const renderDots = computed(() => {
  const rawGame = toRaw(game.value)
  return (frame: DotFrame) => gameLoadingDots({ ...frame, game: rawGame })
})
</script>

<template>
  <GenLoading :cover="cover" :visible="visible || celebrating" :dots="renderDots" :animate-until="animateUntil">
    <template #overlay="{ size }">
      <GenerationGame
        v-if="size != null"
        :enabled="playable ?? visible"
        :completed="completed"
        :viewport="size"
        @change="game = $event"
      />
      <div
        v-if="($slots.default != null || game != null) && game?.status !== 'won'"
        class="message absolute right-4 bottom-2 left-4 flex items-center justify-between gap-4 text-left text-xs text-hint-2"
      >
        <div v-if="$slots.default != null" class="min-w-0" role="status" aria-live="polite"><slot></slot></div>
        <div v-if="game?.status === 'playing'" class="flex flex-none items-center gap-2 text-text tabular-nums">
          <span class="sr-only">
            {{
              $t({
                en: `Dots: ${game.eaten.size} of ${game.pellets.size}`,
                zh: `豆子：${game.eaten.size} / ${game.pellets.size}`
              })
            }}
          </span>
          <span class="h-1.5 w-1.5 rounded-full bg-primary-main" aria-hidden="true"></span>
          <span class="font-semibold" aria-hidden="true">{{ game.eaten.size }}</span>
          <span class="text-hint-2" aria-hidden="true">/ {{ game.pellets.size }}</span>
        </div>
      </div>
    </template>
  </GenLoading>
</template>
