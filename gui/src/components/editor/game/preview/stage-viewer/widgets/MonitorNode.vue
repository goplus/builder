<template>
  <v-group
    ref="groupNodeRef"
    :config="groupConfig"
    @dragmove="handleDragMove"
    @dragend="handleDragEnd"
    @transformstart="handleTransformStart"
    @transform="handleTransform"
    @transformend="handleTransformEnd"
    @click="handleClick"
  >
    <v-rect :config="rectConfig" />
    <v-text ref="labelTextRef" :config="labelTextConfig" />
    <v-shape v-if="!localConfig.isDefaultReadout" :config="labelValueSepConfig" />
    <v-rect :config="valueBgConfig" />
    <v-text ref="valueTextRef" :config="valueTextConfig" />
  </v-group>
</template>
<script lang="ts" setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { TextConfig, Text } from 'konva/lib/shapes/Text'
import type { RectConfig } from 'konva/lib/shapes/Rect'
import type { Group, GroupConfig } from 'konva/lib/Group'
import type { ShapeConfig } from 'konva/lib/Shape'
import type { Size } from '@/models/common'
import { round, useAsyncComputed } from '@/utils/utils'
import { useUIVariables } from '@/components/ui'
import { useEditorCtx } from '@/components/editor/game/EditorContextProvider.vue'
import { getNodeId } from '@/components/editor/game/common/viewer/common'
import type { WidgetLocalConfig } from '@/components/editor/game/common/viewer/quick-config/utils'
import type { TransformOp } from '@/components/editor/game/common/viewer/custom-transformer'
import type { KonvaEventObject } from 'konva/lib/Node'
import type Konva from 'konva'

type ConfigGetter = {
  get x(): number
  get y(): number
  get size(): number
  get visible(): boolean
}

const props = defineProps<{
  localConfig: WidgetLocalConfig
  viewportSize: Size
}>()

const emits = defineEmits<{
  updateTransformOp: [op: TransformOp | null]
}>()

const uiVariables = useUIVariables()
const editorCtx = useEditorCtx()

const nodeId = computed(() => getNodeId(props.localConfig))
const groupNodeRef = ref<KonvaNodeInstance<Group>>()
const labelTextRef = ref<KonvaNodeInstance<Text>>()
const valueTextRef = ref<KonvaNodeInstance<Text>>()
const labelTextWidth = ref(0)
const valueTextWidth = ref(0)

const snapshotRef = ref<ConfigGetter | null>(null)
const configGetter = computed(() => {
  if (snapshotRef.value != null) return snapshotRef.value
  return props.localConfig
})

// text change triggers node-size change, we need to trigger transformer update manually.
// It's a Transformer bug that it doesn't update correctly when attached node size changed caused by text content change.
async function triggerTransformerUpdate() {
  await nextTick()
  // The Transformer binds some events after selecting a node, and we use these events to force a transformer update.
  groupNodeRef.value?.getNode().fire('widthChange')
}

const minLabelTextWidth = 16 // px, minimum width when label is empty

function updateLabelTextWidth() {
  if (labelTextRef.value == null) return
  labelTextWidth.value = Math.max(labelTextRef.value.getNode().getWidth(), minLabelTextWidth)
  triggerTransformerUpdate()
}

const minValueTextWidth = 32 // px, minimum width when variableName is empty

function updateValueTextWidth() {
  if (valueTextRef.value == null) return
  const width = valueTextRef.value.getNode().getWidth()
  valueTextWidth.value = props.localConfig.isDefaultReadout ? width : Math.max(width, minValueTextWidth)
  triggerTransformerUpdate()
}

onMounted(() => {
  updateLabelTextWidth()
  updateValueTextWidth()

  // The default readout must keep its label above the frame regardless of widget order.
  if (props.localConfig.isDefaultReadout) return

  // Fix wrong zIndex after renaming
  // TODO: get rid of warning when renaming:
  // ```
  // Konva warning: Node has no parent. zIndex parameter is ignored.
  // Konva warning: Unexpected value 2 for zIndex property. zIndex is just index of a node in children of its parent. Expected value is from 0 to 1.
  // ```
  const zIndex = editorCtx.project.stage.widgetsZorder.indexOf(props.localConfig.id)
  if (zIndex >= 0) {
    labelTextRef.value!.getNode().zIndex(zIndex)
  }
})

function syncLocalConfigByShape(node: Konva.Node) {
  const localConfig = props.localConfig
  localConfig.setSize(toSize(node))
  const { x, y } = toPosition(node)
  localConfig.setX(x)
  localConfig.setY(y)
  props.localConfig.sync()
}

function handleDragMove(e: KonvaEventObject<unknown>) {
  const localConfig = props.localConfig
  const { x, y } = toPosition(e.target)
  localConfig.setX(x)
  localConfig.setY(y)
  emits('updateTransformOp', 'move')
}
function handleDragEnd(e: KonvaEventObject<unknown>) {
  syncLocalConfigByShape(e.target)
}

function handleTransformStart() {
  snapshotRef.value = {
    x: props.localConfig.x,
    y: props.localConfig.y,
    size: props.localConfig.size,
    visible: props.localConfig.visible
  }
}
function handleTransform(e: KonvaEventObject<unknown>) {
  const localConfig = props.localConfig
  const { size: oldSize, x: oldX, y: oldY } = configGetter.value
  const size = toSize(e.target)
  if (oldSize !== size) {
    localConfig.setSize(size)
    emits('updateTransformOp', 'scale')
  }
  const { x, y } = toPosition(e.target)
  if (oldX !== x || oldY !== y) {
    localConfig.setX(x)
    localConfig.setY(y)
  }
}
function handleTransformEnd(e: KonvaEventObject<unknown>) {
  syncLocalConfigByShape(e.target)
  snapshotRef.value = null
}

const paddingX = 6 // px
const paddingY = 5 // px
const fontSize = 12 // px
const lineHeight = 1.5 // ratio
const labelValueSepWidth = 13 // px
const labelValueSepGap = 2 // px, gap between [label, sep, value]
const height = fontSize * lineHeight + paddingY * 2

const labelSectionWidth = computed(() => {
  return labelTextWidth.value + labelValueSepGap + labelValueSepWidth + labelValueSepGap
})

const groupConfig = computed<GroupConfig>(() => {
  const { visible, x, y, size } = configGetter.value
  return {
    nodeId: nodeId.value,
    visible,
    draggable: true,
    x: props.viewportSize.width / 2 + x,
    y: props.viewportSize.height / 2 - y,
    scaleX: size,
    scaleY: size
  }
})

// Match the BG branch of SPX's UiMonitor.tscn. Godot scales its local coordinates by 0.45.
const readoutScale = 0.45
const readoutLabelX = 22 * readoutScale
const readoutInset = 9 * readoutScale
const readoutValueHeight = 50 * readoutScale
const readoutHeight = readoutValueHeight + 2 * readoutInset
const readoutFont = useAsyncComputed(async () => {
  const { isDefaultReadout, label, target, variableName } = props.localConfig
  if (!isDefaultReadout) return null
  // Konva caches widths. Switch families only after the faces needed by this readout load.
  try {
    await document.fonts.load('14px SpxMonitor', `0${label}${target}${variableName}`)
    return 'SpxMonitor, sans-serif'
  } catch {
    return null
  }
})
const readoutText = computed<TextConfig>(() => ({
  fontFamily: readoutFont.value ?? 'sans-serif',
  fontSize: 31 * readoutScale,
  height: readoutHeight,
  verticalAlign: 'middle'
}))
const readoutValueX = computed(
  () => readoutLabelX + Math.max(36 * readoutScale, labelTextWidth.value) + 18 * readoutScale
)
const readoutValueWidth = computed(() => Math.max(80 * readoutScale, valueTextWidth.value + 32 * readoutScale))

const rectConfig = computed<RectConfig>(() => {
  if (props.localConfig.isDefaultReadout) {
    // Konva centers the stroke on the path. Keep it inside the widget bounds.
    const strokeWidth = 3 * readoutScale
    return {
      x: strokeWidth / 2,
      y: strokeWidth / 2,
      width: readoutValueX.value + readoutValueWidth.value + readoutInset - strokeWidth,
      height: readoutHeight - strokeWidth,
      fill: uiVariables.color.grey[100],
      stroke: uiVariables.color.grey[700],
      strokeWidth,
      cornerRadius: 22 * readoutScale - strokeWidth / 2
    }
  }
  const width = paddingX + labelSectionWidth.value + valueTextWidth.value + paddingX
  return {
    width,
    height,
    fill: uiVariables.color.blue.main,
    cornerRadius: 8
  }
})

const labelTextConfig = computed<TextConfig>(() => {
  const { label } = props.localConfig
  if (props.localConfig.isDefaultReadout) {
    return { ...readoutText.value, text: label, x: readoutLabelX, fill: uiVariables.color.grey[1000] }
  }
  return {
    text: label,
    x: paddingX,
    y: paddingY,
    lineHeight,
    fill: uiVariables.color.grey[100]
  }
})

watch(labelTextConfig, () => nextTick().then(updateLabelTextWidth))

const labelValueSepConfig = computed<ShapeConfig>(() => {
  return {
    x: paddingX + labelTextWidth.value + labelValueSepGap,
    y: 0,
    sceneFunc: function (context, shape) {
      // Draw a triangle as separator
      context.beginPath()
      context.moveTo(labelValueSepWidth, 0)
      context.lineTo(labelValueSepWidth, height)
      context.lineTo(0, height)
      context.closePath()
      context.fillStrokeShape(shape)
    },
    fill: uiVariables.color.turquoise[200]
  }
})

const valueBgConfig = computed<RectConfig>(() => {
  if (props.localConfig.isDefaultReadout) {
    return {
      x: readoutValueX.value,
      y: readoutInset,
      width: readoutValueWidth.value,
      height: readoutValueHeight,
      fill: uiVariables.color.blue[700],
      cornerRadius: 14 * readoutScale
    }
  }
  return {
    x: paddingX + labelSectionWidth.value - labelValueSepGap,
    y: 0,
    width: labelValueSepGap + valueTextWidth.value + paddingX,
    height,
    fill: uiVariables.color.turquoise[200],
    cornerRadius: [0, 8, 8, 0]
  }
})

const valueTextConfig = computed<TextConfig>(() => {
  const { target, variableName } = props.localConfig
  let text: string
  if (variableName === '') {
    text = ''
  } else {
    const prefix = target !== '' ? `${target}.` : ''
    text = `{${prefix}${variableName}}`
  }
  if (props.localConfig.isDefaultReadout) {
    return {
      ...readoutText.value,
      text,
      x: readoutValueX.value + (readoutValueWidth.value - valueTextWidth.value) / 2,
      fill: uiVariables.color.grey[100]
    }
  }
  return {
    text,
    x: paddingX + labelSectionWidth.value,
    y: paddingY,
    lineHeight,
    fill: uiVariables.color.blue.main
  }
})

watch(valueTextConfig, () => nextTick().then(updateValueTextWidth))

function toPosition(node: Konva.Node) {
  const x = round(node.x() - props.viewportSize.width / 2)
  const y = round(props.viewportSize.height / 2 - node.y())
  return { x, y }
}

function toSize(node: Konva.Node) {
  const size = round(node.scaleX(), 2)
  return size
}

function handleClick() {
  editorCtx.state.selectWidget(props.localConfig.id)
}
</script>

<style scoped>
@font-face {
  font-family: SpxMonitor;
  src: url('@/assets/fonts/default/default.ttf') format('truetype');
}

@font-face {
  font-family: SpxMonitor;
  src: url('@/assets/fonts/basic-chinese/basic-chinese.ttf') format('truetype');
  unicode-range: U+2E80-303F, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF, U+FF00-FFEF;
}
</style>
