<script lang="ts">
import type { Direction, Game } from './generation-game'

const wasdDirections: Record<string, Direction> = {
  w: 'ArrowUp',
  a: 'ArrowLeft',
  s: 'ArrowDown',
  d: 'ArrowRight'
}

function hasModifier(event: KeyboardEvent) {
  return event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.matches('input, textarea, select')
}

function consume(event: KeyboardEvent) {
  event.preventDefault()
  event.stopPropagation()
}
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'
import { createGame, directions, gameCellSize, gameGrid, gameLayout, gameStepMs, stepGame } from './generation-game'

const props = defineProps<{ enabled: boolean; completed?: boolean; viewport: { width: number; height: number } }>()
const emit = defineEmits<{ change: [Game | null] }>()
const root = ref<HTMLElement | null>(null)
const board = ref<SVGSVGElement | null>(null)
const game = ref<Game | null>(null)
const layout = computed(() => {
  if (game.value == null) return null
  const next = gameLayout(game.value, props.viewport.width, props.viewport.height)
  return next.scale * gameCellSize < 1 ? null : next
})
const hasFinished = ref(false)
let previousFocus: HTMLElement | null = null
let timer: ReturnType<typeof setInterval> | null = null

function exit() {
  if (timer != null) clearInterval(timer)
  timer = null
  if (document.activeElement === board.value && previousFocus?.isConnected) previousFocus.focus()
  game.value = null
  emit('change', null)
}

watch(
  () => props.enabled,
  (enabled) => {
    if (!enabled) return
    hasFinished.value = false
    if (game.value?.status === 'won' || game.value?.status === 'caught') exit()
  }
)

// Exit immediately when loading stops without completing (e.g. failed) so error UI is never obscured.
watch(
  () => props.enabled || Boolean(props.completed),
  (active) => {
    if (!active && game.value != null) exit()
  }
)

watch(
  () => game.value?.status,
  (status, _, onCleanup) => {
    if (status !== 'caught' && status !== 'won') return
    hasFinished.value = true
    if (timer != null) clearInterval(timer)
    timer = null
    const timeout = setTimeout(exit, status === 'won' ? 5000 : 600)
    onCleanup(() => clearTimeout(timeout))
  }
)

watch(
  () => props.completed,
  (completed) => {
    if (completed && game.value?.status === 'playing') {
      game.value.status = 'won'
      game.value.finishedAt = performance.now()
    }
  }
)

function tick() {
  const current = game.value
  if (!props.enabled || current == null || document.hidden || document.activeElement !== board.value) return
  stepGame(current, performance.now())
}

function start(direction: Direction) {
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const { columns, rows } = gameGrid(props.viewport.width, props.viewport.height)
  game.value = createGame(direction, columns, rows, performance.now())
  emit('change', game.value)
  timer = setInterval(tick, gameStepMs)
}

function isShown() {
  const bounds = root.value?.getBoundingClientRect()
  return bounds != null && bounds.width !== 0 && bounds.height !== 0 && !document.hidden
}

function isWithinTopModal() {
  const modals = document.querySelectorAll('[aria-modal="true"]')
  const topModal = modals[modals.length - 1]
  return topModal == null || topModal.contains(root.value)
}

function acceptsKey(event: KeyboardEvent) {
  if (!props.enabled || event.defaultPrevented || event.isComposing || hasModifier(event) || !isShown()) return false
  return isWithinTopModal()
}

function handleResultKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || hasModifier(event) || !isShown() || !isWithinTopModal()) return
  if (isEditableTarget(event.target)) return
  if (event.key !== 'Escape' && event.key !== 'Enter') return
  consume(event)
  exit()
}

async function handleGameKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (game.value == null) return
    consume(event)
    exit()
    return
  }
  const direction = (wasdDirections[event.key.toLowerCase()] ?? event.key) as Direction
  if (hasFinished.value || !(direction in directions)) return
  if (game.value == null) {
    const grid = gameGrid(props.viewport.width, props.viewport.height)
    if (grid.scale * gameCellSize < 1) return
  }
  consume(event)
  if (game.value == null) start(direction)
  else game.value.turn = direction
  // Wait for the board to mount before moving keyboard focus.
  await nextTick()
  board.value?.focus()
}

async function handleKeydown(event: KeyboardEvent) {
  if (game.value?.status === 'won') handleResultKey(event)
  else if (acceptsKey(event)) await handleGameKey(event)
}

function handleDocumentKeydown(event: KeyboardEvent) {
  const inRoot = event.target instanceof Node && root.value?.contains(event.target)
  const pageOwnsFocus = document.activeElement === document.body || document.activeElement === document.documentElement
  const onPage = pageOwnsFocus && (event.target === document.body || event.target === document.documentElement)
  if (inRoot || onPage) void handleKeydown(event)
}

// Listen in capture phase so Escape/Enter dismisses an active game before enclosing UIModal Escape handlers run.
onMounted(() => document.addEventListener('keydown', handleDocumentKeydown, true))
onScopeDispose(() => {
  document.removeEventListener('keydown', handleDocumentKeydown, true)
  exit()
})
</script>

<template>
  <div
    ref="root"
    v-radar="{
      name: 'maze-game',
      label: $t({ en: 'Maze game', zh: '迷宫躲避' }),
      desc: $t({
        en: 'Use the arrow keys or WASD to start and move.',
        zh: '使用方向键或 WASD 开始并移动。'
      })
    }"
    class="absolute inset-0"
    role="group"
    :tabindex="enabled && !hasFinished && game == null ? 0 : -1"
    @keydown="handleKeydown"
  >
    <Transition name="characters">
      <svg
        v-if="game != null && layout != null"
        ref="board"
        v-radar="{
          name: 'maze-board',
          label: $t({ en: 'Maze game', zh: '迷宫躲避' }),
          desc: $t({
            en: 'Use arrow keys or WASD to move, Escape to exit.',
            zh: '方向键或 WASD 移动，Esc 退出。'
          })
        }"
        class="absolute inset-0 h-full w-full pointer-events-auto focus-visible:outline-2 focus-visible:outline-primary-main focus-visible:-outline-offset-2"
        :viewBox="`0 0 ${viewport.width} ${viewport.height}`"
        role="application"
        tabindex="0"
      >
        <g :transform="`translate(${layout.x} ${layout.y}) scale(${layout.scale})`">
          <path
            :d="game.walls"
            class="fill-none stroke-primary-300"
            :class="{ won: game.status === 'won' }"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <circle
            v-if="game.status === 'caught'"
            :cx="game.player.x * gameCellSize"
            :cy="game.player.y * gameCellSize"
            r="10"
            class="collision fill-none stroke-grey-800"
            stroke-width="2"
          />
          <g
            class="player"
            :class="{ reset: game.ticks === 0, caught: game.status === 'caught' }"
            :style="{
              transform: `translate(${game.player.x * gameCellSize}px, ${game.player.y * gameCellSize}px)`,
              '--move-duration': `${gameStepMs}ms`
            }"
          >
            <g :transform="`rotate(${directions[game.direction].angle})`">
              <path
                :d="game.ticks % 2 === 0 ? 'M0 0L4.2 -4.2A6 6 0 1 0 4.2 4.2Z' : 'M0 0L5.8 -1.5A6 6 0 1 0 5.8 1.5Z'"
                class="fill-primary-main"
              />
            </g>
          </g>
          <g
            v-for="(ghost, index) in game.ghosts"
            :key="index"
            class="ghost"
            :class="{ reset: game.ticks === 0 || ghost.restUntil > game.ticks * gameStepMs }"
            :style="{
              transform: `translate(${ghost.x * gameCellSize}px, ${ghost.y * gameCellSize}px)`,
              opacity: ghost.restUntil > game.ticks * gameStepMs ? 0.3 : 1,
              '--move-duration': `${gameStepMs * 2}ms`
            }"
          >
            <path d="M-5 5V0a5 5 0 0 1 10 0v5L2.5 3.5 0 5-2.5 3.5Z" class="fill-grey-900" />
            <circle cx="-1.8" cy="0" r="1.3" class="fill-grey-100" />
            <circle cx="1.8" cy="0" r="1.3" class="fill-grey-100" />
          </g>
        </g>
      </svg>
    </Transition>
    <span v-if="game?.status === 'caught'" class="sr-only" role="status">
      {{ $t({ en: 'Caught. Returning to loading.', zh: '被抓到了，返回加载。' }) }}
    </span>
    <div
      v-if="game != null && game.status === 'won'"
      class="game-result absolute inset-0 flex items-center justify-center pointer-events-auto"
    >
      <div class="result-backdrop absolute inset-0" aria-hidden="true"></div>
      <div class="relative flex flex-col items-center text-center" role="status">
        <span class="sr-only">
          {{ $t({ en: `You made it! Score: ${game.eaten.size}`, zh: `挑战成功，得分 ${game.eaten.size}` }) }}
        </span>
        <strong class="result-title font-semibold text-title" aria-hidden="true">
          {{ $t({ en: 'Complete', zh: '通关' }) }}
        </strong>
        <div class="result-score mt-5 flex flex-col items-center gap-2" aria-hidden="true">
          <span class="score-value font-semibold tabular-nums text-primary-main">{{ game.eaten.size }}</span>
          <span class="text-base text-grey-900">{{ $t({ en: 'Score', zh: '得分' }) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.game-result {
  container-type: inline-size;
}
.result-backdrop {
  background: var(--ui-color-grey-200);
  animation: backdrop-in 300ms 160ms ease-out both;
}
.result-title {
  font-size: clamp(28px, 6cqi, 40px);
  line-height: 1.2;
  animation: result-in 360ms 240ms cubic-bezier(0.2, 0, 0, 1) both;
}
.result-score {
  animation: result-in 400ms 340ms cubic-bezier(0.2, 0, 0, 1) both;
}
.score-value {
  font-size: clamp(48px, 12cqi, 80px);
  line-height: 1;
  letter-spacing: -0.04em;
}
@keyframes backdrop-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 0.96;
  }
}
@keyframes result-in {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.94);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
.won {
  animation: maze-complete 500ms ease-out both;
}
@keyframes maze-complete {
  35% {
    stroke: var(--ui-color-primary-main);
  }
}
.collision {
  transform-box: fill-box;
  transform-origin: center;
  animation: collision 400ms ease-out both;
}
@keyframes collision {
  to {
    transform: scale(2);
    opacity: 0;
  }
}
.player,
.ghost {
  transition:
    transform var(--move-duration) linear,
    opacity 180ms ease-out;
}
.reset {
  transition: opacity 180ms ease-out;
}
.caught {
  opacity: 0;
}
.characters-enter-active,
.characters-leave-active {
  transition: opacity 240ms ease-out;
}
.characters-enter-from,
.characters-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .result-backdrop {
    animation: none;
    opacity: 0.96;
  }
  .result-title,
  .result-score,
  .collision,
  .won {
    animation: none;
  }
  .player,
  .ghost,
  .characters-enter-active,
  .characters-leave-active {
    transition: none;
  }
}
</style>
