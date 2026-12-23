<script lang="ts">
import { CollisionShapeType } from '@/models/game/sprite'

const collisionShapeOptions = [
  { type: CollisionShapeType.Auto, icon: 'colliderAuto', label: { en: 'Automatic', zh: '自动' } },
  { type: CollisionShapeType.Rect, icon: 'colliderRect', label: { en: 'Rectangle', zh: '矩形' } },
  { type: CollisionShapeType.Circle, icon: 'colliderCircle', label: { en: 'Circle', zh: '圆形' } },
  { type: CollisionShapeType.Capsule, icon: 'colliderCapsule', label: { en: 'Capsule', zh: '胶囊形' } }
] as const
</script>

<script setup lang="ts">
import type { History } from '@/components/editor/common/history'
import { computed, ref, watch, watchEffect } from 'vue'
import type { Circle } from 'konva/lib/shapes/Circle'
import type { StageConfig } from 'konva/lib/Stage'
import type { ImageConfig } from 'konva/lib/shapes/Image'
import type { Text, TextConfig } from 'konva/lib/shapes/Text'
import type { KonvaEventObject } from 'konva/lib/Node'
import type { GroupConfig } from 'konva/lib/Group'
import type { LayerConfig } from 'konva/lib/Layer'
import type { Rect, RectConfig } from 'konva/lib/shapes/Rect'
import { useAsyncComputed } from '@/utils/utils'
import { useI18n } from '@/utils/i18n'
import { useRenderableImage } from '@/utils/img-rendering'
import { useContentSize } from '@/utils/dom'
import { useMessageHandle } from '@/utils/exception'
import { isDeveloperMode } from '@/utils/developer-mode'
import type { Sprite } from '@/models/game/sprite'
import type { Pivot as CostumePivot } from '@/models/game/costume'
import { UIButton, UIButtonGroup, UIButtonGroupItem, UIIcon, UITooltip } from '@/components/ui'
import type { CustomTransformer, CustomTransformerConfig } from '../../common/viewer/custom-transformer'
import { getPivotMarkerConfigs } from '../../common/pivot-marker'
import {
  applyPivotCollisionEdit,
  getAutomaticColliderBounds,
  getColliderGeometry,
  isColliderEditable,
  type ColliderBounds
} from './collider'
import CheckerboardBackground from '../CheckerboardBackground.vue'

const props = defineProps<{
  history: History
  signal: AbortSignal
  sprite: Sprite
  collisionEditingEnabled: boolean
}>()

const emits = defineEmits<{
  updateSuccess: []
}>()

const i18n = useI18n()
const wrapper = ref<HTMLDivElement | null>(null)
const wrapperSize = useContentSize(wrapper)

const defaultCostume = computed(() => {
  const c = props.sprite.defaultCostume
  if (c == null) throw new Error('Sprite has no default costume')
  return c
})
const [image] = useRenderableImage(() => defaultCostume.value.img)
const costumeSize = useAsyncComputed(() => defaultCostume.value.getSize())
const canvasSize = computed(() => {
  if (costumeSize.value == null) return null
  return { width: costumeSize.value.width * 2, height: costumeSize.value.height * 2 }
})

/** Whether the values have been modified */
const dirty = ref(false)
const colliderDirty = ref(false)
const collisionShapeType = ref(props.sprite.collisionShapeType)
const showCollisionShapeControl = computed(() => isDeveloperMode.value && props.collisionEditingEnabled)
const isAutoShapeSelected = computed(
  () => showCollisionShapeControl.value && collisionShapeType.value === CollisionShapeType.Auto
)
const canEditCollider = computed(
  () => props.collisionEditingEnabled && isColliderEditable(collisionShapeType.value) && !isAutoShapeSelected.value
)
const isCircle = computed(() => collisionShapeType.value === CollisionShapeType.Circle)
const polygonPoints = ref<number[]>([])
/** Position of the pivot in the layer */
const pivotPos = ref<CostumePivot>({ x: 0, y: 0 })
/** Size of the collider bounding box in the layer */
const colliderSize = ref({ width: 0, height: 0 })
/** Position of collider bounding box in the layer */
const colliderPos = ref({ x: 0, y: 0 })
let automaticBounds: ColliderBounds | null = null
let lastManualCollider: { type: CollisionShapeType; bounds: ColliderBounds } | null = null

const { fn: changeCollisionShape, isLoading: changingCollisionShape } = useMessageHandle(
  async (value: string) => {
    if (!showCollisionShapeControl.value) return
    const option = collisionShapeOptions.find((option) => option.type === value)
    if (option == null || option.type === collisionShapeType.value) return
    if (option.type === CollisionShapeType.Auto) {
      automaticBounds ??= await getAutomaticColliderBounds(props.sprite)
      lastManualCollider =
        colliderSize.value.width > 0 && colliderSize.value.height > 0
          ? { type: collisionShapeType.value, bounds: { ...colliderPos.value, ...colliderSize.value } }
          : null
      const { x, y, width, height } = automaticBounds
      colliderPos.value = { x, y }
      colliderSize.value = { width, height }
    } else {
      const restored = collisionShapeType.value === CollisionShapeType.Auto ? lastManualCollider : null
      let bounds = restored?.bounds ?? { ...colliderPos.value, ...colliderSize.value }
      if (bounds.width <= 0 || bounds.height <= 0) {
        bounds = automaticBounds ??= await getAutomaticColliderBounds(props.sprite)
        if (bounds.width <= 0 || bounds.height <= 0) {
          bounds = { x: 0, y: 0, ...(await defaultCostume.value.getSize()) }
        }
        if (bounds.width <= 0 || bounds.height <= 0) {
          throw new Error('Cannot create a collider without positive costume bounds')
        }
      }
      const centerX = bounds.x + bounds.width / 2
      const centerY = bounds.y + bounds.height / 2
      let { width, height } = bounds
      if (restored?.type !== option.type) {
        if (option.type === CollisionShapeType.Circle) {
          width = height = Math.max(width, height)
        } else if (option.type === CollisionShapeType.Capsule) {
          width = Math.min(width, height / 2)
        }
      }
      colliderSize.value = { width, height }
      colliderPos.value = { x: centerX - width / 2, y: centerY - height / 2 }
    }
    collisionShapeType.value = option.type
  },
  { en: 'Failed to change collision shape', zh: '切换碰撞体形状失败' }
)

async function resetValues() {
  const sprite = props.sprite
  const { bounds, polygonPoints: points } = await getColliderGeometry(sprite)
  pivotPos.value = defaultCostume.value.pivot
  colliderSize.value = { width: bounds?.width ?? 0, height: bounds?.height ?? 0 }
  colliderPos.value = { x: bounds?.x ?? 0, y: bounds?.y ?? 0 }
  polygonPoints.value = points
  collisionShapeType.value = sprite.collisionShapeType
  automaticBounds = sprite.collisionShapeType === CollisionShapeType.Auto ? bounds : null
  lastManualCollider = null
  colliderDirty.value = false
  dirty.value = false
}

watch(
  [pivotPos, colliderSize, colliderPos, collisionShapeType],
  () => {
    dirty.value = true
  },
  { flush: 'sync' }
)

watch(
  [colliderSize, colliderPos],
  () => {
    colliderDirty.value = true
  },
  { flush: 'sync' }
)

watch(() => props.sprite, resetValues, { immediate: true })

const stageScale = computed(() => {
  if (canvasSize.value == null || wrapperSize.value == null) return 1
  const scaleX = wrapperSize.value.width / canvasSize.value.width
  const scaleY = wrapperSize.value.height / canvasSize.value.height
  return Math.min(scaleX, scaleY)
})

const stageConfig = computed<StageConfig | null>(() => {
  if (wrapper.value == null || canvasSize.value == null || wrapperSize.value == null) return null
  const scale = stageScale.value
  const x = (wrapperSize.value.width - canvasSize.value.width * scale) / 2
  const y = (wrapperSize.value.height - canvasSize.value.height * scale) / 2
  return {
    container: wrapper.value,
    width: wrapperSize.value.width,
    height: wrapperSize.value.height,
    scale: { x: scale, y: scale },
    x,
    y
  }
})

const layerConfig = computed<LayerConfig | null>(() => {
  if (canvasSize.value == null || costumeSize.value == null) return null
  return {
    x: (canvasSize.value.width - costumeSize.value.width) / 2,
    y: (canvasSize.value.height - costumeSize.value.height) / 2,
    imageSmoothingEnabled: false
  }
})

const imgConfig = computed(() => {
  if (image.value == null || costumeSize.value == null || canvasSize.value == null) return null
  return {
    image: image.value ?? undefined,
    width: costumeSize.value.width,
    height: costumeSize.value.height,
    x: 0,
    y: 0,
    opacity: 0.6
  } satisfies ImageConfig
})

const pivotGroupConfig = computed(() => {
  // Keep size (of circle & title) unchanged when stage is scaled
  const scale = 1 / stageScale.value
  return {
    x: pivotPos.value.x,
    y: pivotPos.value.y,
    draggable: true,
    scale: {
      x: scale,
      y: scale
    }
  } satisfies GroupConfig
})

const pivotMarkerConfigs = getPivotMarkerConfigs({ interactive: true })

function handlePivotCircleGroupDragEnd(e: KonvaEventObject<unknown>) {
  pivotPos.value = { x: e.target.x(), y: e.target.y() }
}

const pivotTitleConfig = computed(
  () =>
    ({
      text: i18n.t({ en: 'Pivot', zh: '参考点' }),
      fontSize: 12,
      fill: '#333',
      width: 80,
      offsetX: 40,
      offsetY: 24,
      align: 'center'
    }) satisfies TextConfig
)

const colliderNode = ref<KonvaNodeInstance<Rect | Circle>>()

const colliderConfig = computed(
  () =>
    ({
      width: colliderSize.value.width,
      height: colliderSize.value.height,
      x: colliderPos.value.x,
      y: colliderPos.value.y,
      draggable: canEditCollider.value,
      fill: 'rgba(0, 128, 255, 0.1)',
      stroke: '#0080ff',
      strokeWidth: 1,
      strokeScaleEnabled: false,
      cornerRadius: collisionShapeType.value === CollisionShapeType.Capsule ? colliderSize.value.width / 2 : 0
    }) satisfies RectConfig
)

const colliderTitle = ref<KonvaNodeInstance<Text>>()

const colliderTitleConfig = computed(() => {
  // Keep title size unchanged when stage is scaled
  const scale = 1 / stageScale.value
  return {
    text: i18n.t({ en: 'Collider', zh: '碰撞体' }),
    fontSize: 12,
    fill: '#333',
    x: colliderPos.value.x,
    y: colliderPos.value.y,
    offsetY: 24,
    scale: {
      x: scale,
      y: scale
    }
  } satisfies TextConfig
})

const colliderTransformer = ref<KonvaNodeInstance<CustomTransformer>>()

const colliderTransformerConfig = computed<CustomTransformerConfig>(() => ({
  rotationStyle: 'none',
  centeredScaling: false,
  keepRatio: isCircle.value
}))

watchEffect(() => {
  if (colliderNode.value == null || colliderTransformer.value == null) return
  const node = colliderNode.value.getNode()
  const transformerNode = colliderTransformer.value.getNode()
  transformerNode.nodes([node])
  transformerNode.boundBoxFunc((oldBounds, newBounds) => {
    if (
      collisionShapeType.value === CollisionShapeType.Capsule &&
      Math.abs(newBounds.width) > Math.abs(newBounds.height)
    ) {
      return oldBounds
    }
    return newBounds
  })
})

function syncColliderTitlePos(e: KonvaEventObject<unknown>) {
  const node = e.target
  const titleNode = colliderTitle.value?.getNode()
  if (titleNode == null) return
  titleNode.x(node.x() - (isCircle.value ? (node.width() * node.scaleX()) / 2 : 0))
  titleNode.y(node.y() - (isCircle.value ? (node.height() * node.scaleY()) / 2 : 0))
}

function handleColliderDragEnd(e: KonvaEventObject<unknown>) {
  colliderPos.value = {
    x: e.target.x() - (isCircle.value ? colliderSize.value.width / 2 : 0),
    y: e.target.y() - (isCircle.value ? colliderSize.value.height / 2 : 0)
  }
}

function handleColliderTransformEnd(e: KonvaEventObject<unknown>) {
  const node = e.target
  const width = node.width() * node.scaleX()
  const height = isCircle.value ? width : node.height() * node.scaleY()
  colliderSize.value = { width, height }
  colliderPos.value = isCircle.value
    ? { x: node.x() - width / 2, y: node.y() - height / 2 }
    : { x: node.x(), y: node.y() }
  node.scaleX(1)
  node.scaleY(1)
}

async function save() {
  await props.history.doAction(
    {
      name: props.collisionEditingEnabled
        ? { en: 'Update sprite pivot and collision', zh: '更新精灵参考点和碰撞体' }
        : { en: 'Update sprite pivot', zh: '更新精灵参考点' }
    },
    () =>
      applyPivotCollisionEdit(props.sprite, {
        shapeType: props.collisionEditingEnabled ? collisionShapeType.value : props.sprite.collisionShapeType,
        pivot: pivotPos.value,
        bounds:
          props.collisionEditingEnabled && colliderDirty.value && !isAutoShapeSelected.value
            ? { ...colliderPos.value, ...colliderSize.value }
            : null
      }),
    () => {
      props.signal.throwIfAborted()
      props.sprite.getSignal().throwIfAborted()
    }
  )
  dirty.value = false
  colliderDirty.value = false
  emits('updateSuccess')
}

const { fn: savePivot } = useMessageHandle(
  save,
  { en: 'Failed to update sprite pivot', zh: '更新精灵参考点失败' },
  { en: 'Save sprite pivot successfully', zh: '更新精灵参考点成功' }
)

const { fn: savePivotAndCollision } = useMessageHandle(
  save,
  { en: 'Failed to update sprite pivot or collision', zh: '更新精灵参考点或碰撞体失败' },
  { en: 'Save sprite pivot and collision successfully', zh: '更新精灵参考点和碰撞体成功' }
)
</script>

<template>
  <div class="h-full w-full flex flex-col items-center gap-xl">
    <div v-if="showCollisionShapeControl" class="w-full flex flex-none items-center gap-4">
      <div class="whitespace-nowrap">{{ $t({ en: 'Collision shape', zh: '碰撞体形状' }) }}</div>
      <UIButtonGroup
        v-radar="{ name: 'collision-shape-control', desc: 'Select the sprite collision shape' }"
        role="group"
        :value="collisionShapeType"
        @update:value="(value) => !changingCollisionShape && changeCollisionShape(value)"
      >
        <UITooltip v-for="option in collisionShapeOptions" :key="option.type">
          {{ $t(option.label) }}
          <template #trigger>
            <UIButtonGroupItem
              v-radar="{
                name: 'collision-shape-option',
                attrs: { name: option.type },
                label: $t(option.label),
                desc:
                  option.type === CollisionShapeType.Auto
                    ? 'Use the bounding box of non-transparent pixels in the default costume'
                    : 'Use an adjustable collision shape'
              }"
              class="focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-400"
              :value="option.type"
            >
              <UIIcon :type="option.icon" aria-hidden="true" />
            </UIButtonGroupItem>
          </template>
        </UITooltip>
      </UIButtonGroup>
    </div>
    <div ref="wrapper" class="relative h-full w-full flex-1 overflow-hidden rounded-md">
      <CheckerboardBackground class="absolute inset-0" />
      <v-stage v-if="stageConfig != null" :config="stageConfig">
        <v-layer v-if="layerConfig != null" :config="layerConfig">
          <v-image v-if="imgConfig != null" :config="imgConfig" />
          <template v-if="collisionEditingEnabled && collisionShapeType !== CollisionShapeType.None">
            <v-text ref="colliderTitle" :config="colliderTitleConfig" />
            <v-circle
              v-if="isCircle"
              ref="colliderNode"
              :config="{
                ...colliderConfig,
                x: colliderPos.x + colliderSize.width / 2,
                y: colliderPos.y + colliderSize.height / 2,
                radius: colliderSize.width / 2
              }"
              @dragmove="syncColliderTitlePos"
              @dragend="handleColliderDragEnd"
              @transform="syncColliderTitlePos"
              @transformend="handleColliderTransformEnd"
            />
            <v-line
              v-else-if="collisionShapeType === CollisionShapeType.Polygon"
              :config="{
                points: polygonPoints,
                closed: true,
                fill: colliderConfig.fill,
                stroke: colliderConfig.stroke,
                strokeWidth: 1,
                strokeScaleEnabled: false
              }"
            />
            <v-rect
              v-else
              ref="colliderNode"
              :config="colliderConfig"
              @dragmove="syncColliderTitlePos"
              @dragend="handleColliderDragEnd"
              @transform="syncColliderTitlePos"
              @transformend="handleColliderTransformEnd"
            />
            <v-custom-transformer
              v-if="canEditCollider"
              ref="colliderTransformer"
              :config="colliderTransformerConfig"
            />
          </template>
          <v-group :config="pivotGroupConfig" @dragend="handlePivotCircleGroupDragEnd">
            <v-group :config="pivotMarkerConfigs.drawingGroup">
              <template v-for="(shape, idx) in pivotMarkerConfigs.shapes" :key="`pivot-marker-${idx}`">
                <v-circle v-if="shape.kind === 'circle'" :config="shape.config" />
                <v-rect v-else :config="shape.config" />
              </template>
            </v-group>
            <v-text :config="pivotTitleConfig" />
          </v-group>
        </v-layer>
      </v-stage>
    </div>
    <UIButton
      v-radar="{
        name: 'save-button',
        desc: collisionEditingEnabled ? 'Save sprite pivot and collision' : 'Save sprite pivot'
      }"
      type="green"
      :disabled="!dirty || changingCollisionShape"
      @click="collisionEditingEnabled ? savePivotAndCollision() : savePivot()"
    >
      {{ $t({ en: 'Save', zh: '保存' }) }}
    </UIButton>
  </div>
</template>
