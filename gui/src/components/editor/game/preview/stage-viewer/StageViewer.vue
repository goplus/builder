<template>
  <div
    ref="container"
    v-radar="{
      name: 'stage-viewer',
      desc: 'View and manipulate the stage and objects (sprites, widgets, etc.) on the stage. Click on object to select it.'
    }"
    class="stage-viewer relative w-full flex items-center justify-center bg-center bg-repeat bg-contain aspect-4/3"
    :class="{ 'cursor-ruler': rulerActive }"
    :style="{ backgroundImage: `url(${stageBgUrl})`, '--ruler-cursor': rulerCursor }"
    @mousemove="updateMousePos"
  >
    <v-stage v-if="stageConfig != null" ref="stageRef" :config="stageConfig" @wheel="handleWheel">
      <v-layer ref="mapRef" :config="mapConfig" @dragmove="handleMapDragMove" @dragend="handleMapDragEnd">
        <v-rect :config="konvaStageBackgroundRectConfig"></v-rect>
        <v-rect v-if="konvaBackdropRectConfig" :config="konvaBackdropRectConfig"></v-rect>
        <DecoratorNode
          v-for="(decorator, idx) in editorState.project.tilemap?.decorators ?? []"
          :key="idx"
          :decorator="decorator"
          :map-size="mapSize"
        />
        <v-group>
          <SpriteNode
            v-for="localConfig in visibleSpriteLocalConfigs"
            :key="localConfig.id"
            :local-config="localConfig"
            :selected="editorState.selectedSprite?.id === localConfig.id"
            :map-size="mapSize"
            :node-ready-map="nodeReadyMap"
            :simple-mode="simpleMode"
            @drag-move="handleSpriteDragMove"
            @drag-end="handleSpriteDragEnd"
            @selected="handleSpriteSelected(localConfig)"
            @mouseenter="showNameLabel"
            @mouseleave="hideNameLabel"
            @update-transform-op="handleSpriteUpdateTransformOp"
          />
        </v-group>
        <v-group ref="mapOverlaysRef">
          <SpritePivotMarker
            v-if="!simpleMode && localConfigRef instanceof SpriteLocalConfig"
            :position="localConfigRef"
            :map-size="mapSize"
            :map-scale="stageScale ?? 1"
          />
          <NameLabel
            v-if="simpleMode && labelTarget != null"
            :target="labelTarget"
            :map-scale="stageScale ?? 1"
            @mouseenter="hideNameLabel.cancel()"
            @mouseleave="hideNameLabel"
            @click="handleSpriteNameClick"
          />
        </v-group>
      </v-layer>
      <v-layer :config="{ listening: !simpleMode }">
        <WidgetNode
          v-for="localConfig in visibleWidgetLocalConfigs"
          :key="localConfig.id"
          :local-config="localConfig"
          :viewport-size="viewportSize"
          :node-ready-map="nodeReadyMap"
          @update-transform-op="handleSpriteUpdateTransformOp"
        />
      </v-layer>
      <v-layer v-if="!simpleMode">
        <NodeTransformer
          ref="nodeTransformerRef"
          :node-ready-map="nodeReadyMap"
          :target="editorState.selectedSprite ?? editorState.selectedWidget"
        />
      </v-layer>
      <StageRuler
        v-if="rulerActive"
        :active="rulerActive"
        :map-pos="mapPos"
        :map-size="mapSize"
        :viewport-size="viewportSize"
        :stage-scale="stageScale ?? 1"
        :simple-mode="simpleMode"
        :snap-targets="rulerSnapTargets"
        @cursor-outline-change="rulerCursorOutlined = $event"
      />
    </v-stage>
    <div v-if="!simpleMode && localConfigRef != null" class="absolute bottom-3 left-1/2 -translate-x-1/2">
      <QuickConfigWrapper ref="quickConfigRef">
        <SpriteQuickConfig
          v-if="localConfigRef instanceof SpriteLocalConfig"
          :local-config="localConfigRef"
          :project="editorState.project"
        />
        <WidgetQuickConfig
          v-else-if="localConfigRef instanceof WidgetLocalConfig"
          :local-config="localConfigRef"
          :project="editorState.project"
        />
      </QuickConfigWrapper>
    </div>

    <PositionIndicator v-if="!simpleMode" :position="mousePos" />
    <UILoading :visible="loading" cover />
  </div>
</template>

<script setup lang="ts">
import { debounce, throttle } from 'lodash'
import { computed, onUnmounted, reactive, ref, shallowRef, watch, watchEffect } from 'vue'
import Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import type { StageConfig } from 'konva/lib/Stage'
import type { LayerConfig } from 'konva/lib/Layer'
import type { RectConfig } from 'konva/lib/shapes/Rect'

import { useMessageHandle } from '@/utils/exception'
import { useContentSize } from '@/utils/dom'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { untilTaskScheduled, until, untilNotNull } from '@/utils/utils'
import { getCleanupSignal } from '@/utils/disposable'
import { fromBlob } from '@/models/common/file'
import { MapMode } from '@/models/game/stage'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { UILoading } from '@/components/ui'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import { useDirectory } from '@/components/editor/local/context'
import { useCodeEditor } from '@/components/editor/game/spx-code-editor'
import NodeTransformer from '@/components/editor/game/common/viewer/NodeTransformer.vue'
import { getNodeId, toMapPosition } from '@/components/editor/game/common/viewer/common'
import SpriteNode, { type CameraScrollNotifyFn } from '@/components/editor/game/common/viewer/SpriteNode.vue'
import SpritePivotMarker from '@/components/editor/game/common/viewer/SpritePivotMarker.vue'
import NameLabel, { type LabelTarget } from '@/components/editor/game/common/viewer/NameLabel.vue'
import SpriteQuickConfig from '@/components/editor/game/common/viewer/quick-config/SpriteQuickConfig.vue'
import WidgetQuickConfig from '@/components/editor/game/common/viewer/quick-config/WidgetQuickConfig.vue'
import DecoratorNode from '@/components/editor/game/common/viewer/DecoratorNode.vue'
import PositionIndicator from '@/components/editor/game/common/viewer/PositionIndicator.vue'
import QuickConfigWrapper, {
  type ConfigType
} from '@/components/editor/game/common/viewer/quick-config/QuickConfigWrapper.vue'
import { SpriteLocalConfig, WidgetLocalConfig } from '@/components/editor/game/common/viewer/quick-config/utils'
import type { TransformOp } from '@/components/editor/game/common/viewer/custom-transformer'

import WidgetNode from './widgets/WidgetNode.vue'
import StageRuler from './ruler/StageRuler.vue'
import { rulerCursors } from './ruler/ruler-cursor'

const props = withDefaults(
  defineProps<{
    simpleMode?: boolean
    rulerActive?: boolean
  }>(),
  {
    simpleMode: false,
    rulerActive: false
  }
)

const editorState = useGameEditorState()
const codeEditor = useCodeEditor()
const container = ref<HTMLDivElement | null>(null)
const containerSizeRef = useContentSize(container)
// Konva canvas cannot have a width or height of zero
const containerSize = shallowRef(containerSizeRef.value)
watchEffect(() => {
  const value = containerSizeRef.value
  if (value != null && value.width !== 0 && value.height !== 0) {
    containerSize.value = value
  }
})

type Pos = { x: number; y: number }

const stageRef = ref<{
  getStage(): Konva.Stage
}>()
const mapRef = ref<{
  getNode(): Konva.Layer
}>()
const viewportSize = computed(() => editorState.project.viewportSize)
const mapSize = computed(() => editorState.project.stage.getMapSize())
const nodeTransformerRef = ref<InstanceType<typeof NodeTransformer>>()
const mapOverlaysRef = ref<KonvaNodeInstance<Konva.Group>>()
// Target bounds use map-layer coordinates (origin at the top left, Y down).
const labelTarget = shallowRef<LabelTarget | null>(null)
const hideNameLabel = debounce(() => {
  labelTarget.value = null
}, 120)

function showNameLabel(target: LabelTarget) {
  hideNameLabel.cancel()
  labelTarget.value = target
}

onUnmounted(() => hideNameLabel.cancel())

const nodeReadyMap = reactive(new Map<string, boolean>())
const mousePos = ref<Pos | null>(null)

const updateMousePos = throttle(() => {
  // Event `mousemove` may be triggered when mouse is out of stage with negative mouse position, we ignore such case.
  const pointerPosOnStage = stageRef.value?.getStage().getPointerPosition()
  if (pointerPosOnStage == null || pointerPosOnStage.x < 0 || pointerPosOnStage.y < 0) return

  const pointerPos = mapRef.value?.getNode().getRelativePointerPosition()
  if (pointerPos == null) return
  mousePos.value = {
    x: Math.round(pointerPos.x - mapSize.value.width / 2),
    y: Math.round(mapSize.value.height / 2 - pointerPos.y)
  }
}, 50)

/** containerSize / viewportSize */
const stageScale = computed(() => {
  if (containerSize.value == null) return null
  const widthScale = containerSize.value.width / viewportSize.value.width
  const heightScale = containerSize.value.height / viewportSize.value.height
  return Math.min(widthScale, heightScale)
})

const stageConfig = computed(() => {
  if (stageScale.value == null || viewportSize.value == null || container.value == null) return null
  const width = viewportSize.value.width * stageScale.value
  const height = viewportSize.value.height * stageScale.value
  return {
    container: container.value,
    width,
    height,
    scale: {
      x: stageScale.value,
      y: stageScale.value
    }
  } satisfies StageConfig
})

const mapPosLimit = computed(() => {
  return {
    minX: viewportSize.value.width - mapSize.value.width,
    maxX: 0,
    minY: viewportSize.value.height - mapSize.value.height,
    maxY: 0
  }
})

/** The position to be applied on the map node to achieve camera effect */
const mapPos = ref<Pos>({ x: 0, y: 0 })
const rulerCursorOutlined = ref(false)
const rulerCursor = computed(() => {
  if (props.simpleMode) return rulerCursorOutlined.value ? rulerCursors.simpleOutlined : rulerCursors.simple
  return rulerCursorOutlined.value ? rulerCursors.normalOutlined : rulerCursors.normal
})
const rulerSnapTargets = computed(() =>
  editorState.project.sprites.map((sprite) => ({
    ...toMapPosition(sprite, mapSize.value),
    heading: sprite.heading
  }))
)

function getValidMapPos(pos: Pos) {
  return {
    x: Math.min(Math.max(pos.x, mapPosLimit.value.minX), mapPosLimit.value.maxX),
    y: Math.min(Math.max(pos.y, mapPosLimit.value.minY), mapPosLimit.value.maxY)
  }
}

function setMapPos(pos: Pos) {
  mapPos.value = getValidMapPos(pos)
  return mapPos.value
}

async function setMapPosWithTransition(pos: Pos, durationInMs: number) {
  if (mapRef.value == null) {
    setMapPos(pos)
    return
  }
  const mapNode = mapRef.value.getNode()
  const newMapPos = getValidMapPos(pos)
  return new Promise<void>((resolve) => {
    new Konva.Tween({
      node: mapNode,
      duration: durationInMs / 1000,
      x: newMapPos.x,
      y: newMapPos.y,
      onFinish: () => {
        setMapPos(newMapPos)
        resolve()
      }
    }).play()
  })
}

/** Check if given position (in game) is in viewport */
function inViewport({ x, y }: Pos) {
  const xInViewport = x + mapSize.value.width / 2 + mapPos.value.x
  const yInViewport = -y + mapSize.value.height / 2 + mapPos.value.y
  return (
    xInViewport >= 0 &&
    xInViewport <= viewportSize.value.width &&
    yInViewport >= 0 &&
    yInViewport <= viewportSize.value.height
  )
}

// Update map position (to a valid position) when viewport size or map size changes
watch([viewportSize, mapSize], () => setMapPos(mapPos.value))

// If camera enabled, update camera behavior when selected sprite changes
watch(
  // After undo/redo, every sprite instance is replaced, so reference equality always changes.
  // Watch by id instead, and skip the handler when the same sprite is still selected,
  // to avoid spurious camera-follow history entries on undo/redo.
  () => editorState.selectedSprite?.id,
  async (selectedSpriteId, _, onCleanup) => {
    const project = editorState.project
    if (!project.isCameraEnabled) return

    await untilTaskScheduled('user-visible', getCleanupSignal(onCleanup))
    const selectedSprite = editorState.selectedSprite
    // Center map to selected sprite if it's out of viewport
    if (selectedSprite != null && !inViewport(selectedSprite)) {
      const mapPosForSprite = {
        x: -(mapSize.value.width / 2 + selectedSprite.x - viewportSize.value.width / 2),
        y: -(mapSize.value.height / 2 - selectedSprite.y - viewportSize.value.height / 2)
      }
      await setMapPosWithTransition(mapPosForSprite, 300)
    }

    // Set camera follow sprite
    if (project.cameraFollowSprite?.id !== selectedSpriteId) {
      editorState.history.doAction({ name: { en: 'Set camera follow', zh: '设置相机跟随' } }, () =>
        project.setCameraFollowSprite(selectedSpriteId ?? null)
      )
    }
  },
  { immediate: true }
)

const mapConfig = computed(() => {
  return {
    ...mapPos.value,
    draggable: true,
    imageSmoothingEnabled: false
  } satisfies LayerConfig
})

watch(mapConfig, updateMousePos)

function handleMapDragMove(e: KonvaEventObject<MouseEvent>) {
  const map = e.target
  const { x, y } = getValidMapPos({ x: map.x(), y: map.y() })
  map.x(x)
  map.y(y)
}

function handleMapDragEnd(e: KonvaEventObject<MouseEvent>) {
  const map = e.target
  setMapPos({ x: map.x(), y: map.y() })
}

const backdropImg = ref<HTMLImageElement | null>(null)
const [backdropSrc, backdropSrcLoading] = useRenderableImageUrl(() => editorState.project.stage.defaultBackdrop?.img)
watchEffect(() => {
  if (backdropSrc.value == null) return
  const img = new Image()
  img.src = backdropSrc.value
  img.addEventListener('load', () => {
    backdropImg.value = img
  })
})

const konvaStageBackgroundRectConfig = computed(() => {
  return {
    // Keep the stage white base aligned with SPX when there is no backdrop or the backdrop is transparent.
    width: mapSize.value.width,
    height: mapSize.value.height,
    fill: '#fff'
  } satisfies RectConfig
})

const konvaBackdropRectConfig = computed(() => {
  if (backdropImg.value == null || stageConfig.value == null) {
    return null
  }

  const backdrop = editorState.project.stage.defaultBackdrop
  if (backdrop == null) {
    return null
  }

  const stageWidth = mapSize.value.width
  const stageHeight = mapSize.value.height
  const imageWidth = backdropImg.value.width
  const imageHeight = backdropImg.value.height
  if (imageWidth <= 0 || imageHeight <= 0) {
    return null
  }

  if (editorState.project.stage.mapMode === MapMode.fillRatio) {
    const scaleX = stageWidth / imageWidth
    const scaleY = stageHeight / imageHeight
    const scale = Math.max(scaleX, scaleY) // Use max to cover the entire stage

    const width = imageWidth * scale
    const height = imageHeight * scale
    const x = (stageWidth - width) / 2
    const y = (stageHeight - height) / 2

    return {
      fillPatternImage: backdropImg.value,
      width: stageWidth,
      height: stageHeight,
      fillPatternRepeat: 'no-repeat',
      fillPatternX: x,
      fillPatternY: y,
      fillPatternScaleX: scale,
      fillPatternScaleY: scale
    }
  } else if (editorState.project.stage.mapMode === MapMode.repeat) {
    const patternScale = 1 / backdrop.bitmapResolution
    return {
      fillPatternImage: backdropImg.value,
      width: stageWidth,
      height: stageHeight,
      fillPatternRepeat: 'repeat',
      fillPatternX: 0,
      fillPatternY: 0,
      fillPatternScaleX: patternScale,
      fillPatternScaleY: patternScale
    }
  } else if (editorState.project.stage.mapMode === MapMode.actualSize) {
    const patternScale = 1 / backdrop.bitmapResolution
    return {
      fillPatternImage: backdropImg.value,
      width: stageWidth,
      height: stageHeight,
      fillPatternRepeat: 'no-repeat',
      fillPatternX: stageWidth / 2 - backdrop.pivot.x,
      fillPatternY: stageHeight / 2 - backdrop.pivot.y,
      fillPatternScaleX: patternScale,
      fillPatternScaleY: patternScale
    }
  }
  console.warn('Unsupported map mode:', editorState.project.stage.mapMode)
  return null
})

const loading = computed(() => {
  const backdropExists = editorState.project.stage.defaultBackdrop != null
  if (backdropExists && (backdropSrcLoading.value || !backdropImg.value)) return true
  if (editorState.project.sprites.some((s) => !nodeReadyMap.get(getNodeId(s)))) return true
  if (editorState.project.stage.widgets.some((w) => !nodeReadyMap.get(getNodeId(w)))) return true
  return false
})

const visibleSpriteLocalConfigs = computed(() => {
  const { zorder, sprites } = editorState.project
  return zorder
    .map((id) => sprites.find((s) => s.id === id))
    .filter(Boolean)
    .map((sprite) => new SpriteLocalConfig(sprite!, editorState.history)) as SpriteLocalConfig[]
})

const handleSpriteNameClick = useMessageHandle(
  (spriteName: string) => {
    const ui = codeEditor.getAttachedUI()
    if (ui == null) return
    return editorState.history.doAction({ name: { en: 'Insert code', zh: '插入代码' } }, () =>
      ui.insertInlineText(spriteName)
    )
  },
  { en: 'Failed to insert sprite name', zh: '插入精灵名称失败' }
).fn

const visibleWidgetLocalConfigs = computed(() => {
  const { widgetsZorder, widgets } = editorState.project.stage
  return widgetsZorder
    .map((id) => widgets.find((w) => w.id === id))
    .filter(Boolean)
    .map((widget) => new WidgetLocalConfig(widget!, editorState.history)) as WidgetLocalConfig[]
})

let cameraEdgeScrollCheckTimer: ReturnType<typeof setInterval> | null = null

function clearCameraEdgeScrollCheckTimer() {
  if (cameraEdgeScrollCheckTimer == null) return
  clearInterval(cameraEdgeScrollCheckTimer)
  cameraEdgeScrollCheckTimer = null
}

const cameraEdgeScrollConfig = {
  edgeThreshold: 50, // px
  scrollSpeed: 20, // px per interval
  interval: 50 // ms
}

const handleSpriteDragMove = throttle(
  function handleSpriteDragMove(notifyCameraScroll: CameraScrollNotifyFn) {
    if (cameraEdgeScrollCheckTimer != null) return
    if (stageRef.value == null) return
    const stage = stageRef.value.getStage()
    const { edgeThreshold, scrollSpeed, interval } = cameraEdgeScrollConfig

    cameraEdgeScrollCheckTimer = setInterval(() => {
      const pointerPos = stage.getPointerPosition()
      if (pointerPos == null) {
        clearCameraEdgeScrollCheckTimer()
        return
      }

      const oldMapPos = mapPos.value
      const targetMapPos = { ...oldMapPos }
      if (pointerPos.x < edgeThreshold) {
        targetMapPos.x += (scrollSpeed / edgeThreshold) * (edgeThreshold - pointerPos.x)
      } else if (pointerPos.x > stage.width() - edgeThreshold) {
        targetMapPos.x -= (scrollSpeed / edgeThreshold) * (pointerPos.x - (stage.width() - edgeThreshold))
      }
      if (pointerPos.y < edgeThreshold) {
        targetMapPos.y += (scrollSpeed / edgeThreshold) * (edgeThreshold - pointerPos.y)
      } else if (pointerPos.y > stage.height() - edgeThreshold) {
        targetMapPos.y -= (scrollSpeed / edgeThreshold) * (pointerPos.y - (stage.height() - edgeThreshold))
      }
      const newMapPos = setMapPos(targetMapPos)
      notifyCameraScroll({
        x: newMapPos.x - oldMapPos.x,
        y: newMapPos.y - oldMapPos.y
      })
    }, interval)
  },
  100,
  {
    trailing: false // Ensure cameraEdgeScrollCheckTimer properly cleared in handleSpriteDragEnd
  }
)

// quick config
const localConfigRef = computed(() => {
  const sprite = editorState.selectedSprite
  if (sprite != null) return visibleSpriteLocalConfigs.value.find(({ id }) => id === sprite.id) ?? null
  const widget = editorState.selectedWidget
  if (widget != null) return visibleWidgetLocalConfigs.value.find(({ id }) => id === widget.id) ?? null
  return null
})

const quickConfigRef = ref<InstanceType<typeof QuickConfigWrapper> | null>(null)
function handleUpdateConfigType(configType: ConfigType) {
  quickConfigRef.value?.updateConfigType(configType)
}
function handleSpriteUpdateTransformOp(op: TransformOp | null) {
  if (op == null) return
  if (op === 'move') {
    handleUpdateConfigType('pos')
  } else if (op === 'rotate' || op === 'flip') {
    handleUpdateConfigType('rotation')
  } else if (op === 'scale') {
    handleUpdateConfigType('size')
  }
}

function handleSpriteDragEnd() {
  clearCameraEdgeScrollCheckTimer()
}

function handleSpriteSelected(localConfig: SpriteLocalConfig) {
  editorState.selectSprite(localConfig.id)
}

function handleWheel(e: KonvaEventObject<WheelEvent>) {
  const mpos = mapPos.value
  e.evt.preventDefault()
  setMapPos({
    x: mpos.x - e.evt.deltaX,
    y: mpos.y - e.evt.deltaY
  })
}

// TODO: implement a standalone screenshot taker which does not depend on StageViewer
// See details in https://github.com/goplus/builder/issues/1807 .
const canTakeScreenshot = computed(() => stageConfig.value != null)

function ensureCanTakeScreenshot() {
  if (!canTakeScreenshot.value) throw new Error('stage viewer is not renderable for screenshot')
}

async function takeScreenshot(name: string, signal?: AbortSignal) {
  ensureCanTakeScreenshot()
  const stage = await untilNotNull(stageRef, signal)
  await until(() => !loading.value, signal)
  ensureCanTakeScreenshot()
  const takeBlob = () =>
    stage.getStage().toBlob({
      mimeType: 'image/jpeg',
      // @ts-expect-error: field missing in type definition, see details in https://github.com/konvajs/konva/issues/1977
      imageSmoothingEnabled: false
    }) as Promise<Blob>
  // Omit editor-only controls when taking screenshot.
  const takeWithoutMapOverlays = () => {
    const overlays = mapOverlaysRef.value?.getNode()
    if (overlays == null) return takeBlob()
    overlays.hide()
    try {
      // takeBlob() copies the stage to a separate canvas before returning its promise.
      // Return without `await` so `finally` can show the overlays while Konva encodes the JPEG from that copy.
      return takeBlob()
    } finally {
      overlays.show()
    }
  }
  const nodeTransformer = nodeTransformerRef.value
  let blob: Blob
  // Simple Mode does not mount a NodeTransformer.
  if (nodeTransformer == null) {
    blob = await takeWithoutMapOverlays()
  } else {
    blob = await nodeTransformer.withHidden(takeWithoutMapOverlays)
  }
  return fromBlob(`${name}.jpg`, blob)
}

const directory = useDirectory()
watchEffect((onCleanup) => {
  if (directory || !canTakeScreenshot.value) return
  const unbind = editorState.project.bindScreenshotTaker(takeScreenshot)
  onCleanup(unbind)
})
</script>

<style scoped>
.cursor-ruler,
.cursor-ruler :deep(canvas) {
  cursor: var(--ruler-cursor);
}
</style>
