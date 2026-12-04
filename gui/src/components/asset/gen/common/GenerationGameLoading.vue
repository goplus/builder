<script lang="ts">
import { fieldDots, type LoadingDot } from './dot-field'
import { gameCellSize, gameGrid, gameLayout, type Game } from './generation-game'

const mazeBlendMs = 240
const pelletFadeMs = 160

function pelletAlpha(game: Game, row: number, column: number, reduced: boolean, now: number) {
  // Out-of-range columns would alias a neighboring row's cell key. Rows need no bound check:
  // with columns in range, keys of different rows never alias, so a missing row simply misses.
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

function gameAnimationEnd(game: Game | null, reduced: boolean) {
  if (reduced) return 0
  if (game == null) return Infinity
  let end = game.startedAt + mazeBlendMs
  for (const eatenAt of game.eaten.values()) end = Math.max(end, eatenAt + pelletFadeMs)
  return end
}

/**
 * One frame of the playable loading dot field, blending smoothly into maze pellets when active.
 * @returns The dots to paint, or null when the viewport is too small to draw.
 */
export function gameLoadingDots(options: {
  width: number
  height: number
  seed: number
  /** Light-field start in the same clock as `now`; the field freezes once a game starts. */
  started: number
  reduced: boolean
  now: number
  game: Game | null
}): LoadingDot[] | null {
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
    targetAlpha: game == null ? undefined : (row, column) => pelletAlpha(game, row, column, reduced, now)
  })
}
</script>

<script setup lang="ts">
import { computed, ref, toRaw, watch } from 'vue'
import { useContentSize } from '@/utils/dom'
import { useUIVariables } from '@/components/ui'
import { dotFramesPerSecond, paintDots, prepareCanvas, useReducedMotion } from './dot-field'
import GenerationGame from './GenerationGame.vue'

const props = withDefaults(
  defineProps<{
    cover?: boolean
    visible?: boolean
    completed?: boolean
  }>(),
  {
    cover: false,
    visible: true,
    completed: false
  }
)

const game = ref<Game | null>(null)
// Keep mounted during win celebration only while loading is still running or completed (never on failure).
const celebrating = computed(
  () =>
    (props.visible || props.completed) &&
    (game.value?.status === 'won' || (props.completed && game.value?.status === 'playing'))
)
const reducedMotion = useReducedMotion()
const canvas = ref<HTMLCanvasElement | null>(null)
const size = useContentSize(canvas)
const uiVariables = useUIVariables()
// Keep one motion seed per loading session, including when the preview resizes.
const motion = ref<{ seed: number; started: number } | null>(null)
watch(canvas, (el) => {
  motion.value = el == null ? null : { seed: Math.random() * 1024, started: performance.now() }
})

watch([motion, size, reducedMotion, game], ([motion, dimensions, reduced, current], _, onCleanup) => {
  const el = canvas.value
  if (el == null || motion == null || dimensions == null) return
  const ctx = prepareCanvas(el, dimensions)
  if (ctx == null) return
  const { width, height } = dimensions
  const { seed, started } = motion
  const rawGame = toRaw(current)
  let frame: number | null = null
  let lastPaintedFrame = -1
  let animateUntil = gameAnimationEnd(rawGame, reduced)

  const draw = (now: number) => {
    frame = null
    const frameIndex = Math.floor((now * dotFramesPerSecond) / 1000)
    if (frameIndex > lastPaintedFrame || now >= animateUntil) {
      const dots = gameLoadingDots({
        width,
        height,
        seed,
        started,
        reduced,
        now,
        game: rawGame
      })
      ctx.clearRect(0, 0, width, height)
      if (dots == null) return
      paintDots(ctx, uiVariables.color.primary.main, dots)
      lastPaintedFrame = frameIndex
    }
    if (now < animateUntil) frame = requestAnimationFrame(draw)
  }

  // Once the maze is visible, only newly eaten dots need more frames.
  const stop =
    current == null
      ? null
      : watch(
          () => current.eaten.size,
          () => {
            const now = performance.now()
            if (!reduced) animateUntil = Math.max(animateUntil, now + pelletFadeMs)
            if (frame == null) draw(now)
          }
        )
  draw(performance.now())
  onCleanup(() => {
    stop?.()
    if (frame != null) cancelAnimationFrame(frame)
  })
})
</script>

<template>
  <Transition name="generation" :css="!reducedMotion" :duration="reducedMotion ? 0 : { enter: 0, leave: 500 }">
    <div v-if="visible || celebrating" class="gen-loading" :class="{ cover }">
      <canvas ref="canvas" class="flow" aria-hidden="true"></canvas>
      <GenerationGame
        v-if="size != null"
        :enabled="visible"
        :completed="completed"
        :viewport="size"
        @change="game = $event"
      />
      <div
        v-if="($slots.default != null || game != null) && game?.status !== 'won'"
        class="message text-xs text-hint-2"
      >
        <div v-if="$slots.default != null" class="min-w-0" role="status" aria-live="polite"><slot></slot></div>
        <div v-if="game?.status === 'playing'" class="flex shrink-0 items-center gap-2 text-text tabular-nums">
          <span class="sr-only">
            {{
              $t({
                en: `Dots: ${game.eaten.size} of ${game.pellets.size}`,
                zh: `豆子：${game.eaten.size} / ${game.pellets.size}`
              })
            }}
          </span>
          <span class="w-1.5 h-1.5 rounded-full bg-primary-main" aria-hidden="true"></span>
          <span class="font-semibold" aria-hidden="true">{{ game.eaten.size }}</span>
          <span class="text-hint-2" aria-hidden="true">/ {{ game.pellets.size }}</span>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.gen-loading {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: var(--ui-border-radius-md);
  background: var(--ui-color-grey-200);
}

.gen-loading.cover {
  position: absolute;
  inset: 0;
  border-radius: inherit;
}

.flow {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.message {
  position: absolute;
  bottom: 8px;
  left: 16px;
  right: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  text-align: left;
}

.generation-leave-active,
.generation-leave-active * {
  pointer-events: none;
}

.generation-leave-active {
  transition: opacity 500ms ease-in-out;
}

.generation-leave-to {
  opacity: 0;
}
</style>
