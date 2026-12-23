<script setup lang="ts">
import { ref, watch } from 'vue'
import { UIButton, UIModalClose, UIModalDialog } from '@/components/ui'
import flowchartUrl from './interaction-flow.png'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ close: [] }>()
const zoom = ref(100)
watch(
  () => props.visible,
  (visible) => {
    if (visible) zoom.value = 100
  }
)
</script>

<template>
  <UIModalDialog
    :visible="visible"
    size="large"
    class="max-h-[90dvh]"
    aria-labelledby="prototype-flowchart-title"
    @update:visible="emit('close')"
  >
    <header class="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-grey-400 px-5 py-4">
      <h2 id="prototype-flowchart-title" class="m-0 text-lg font-semibold text-title">交互流程图</h2>
      <div class="flex items-center gap-2">
        <UIButton
          type="white"
          size="small"
          icon="zoomOut"
          :disabled="zoom <= 50"
          aria-label="缩小流程图"
          @click="zoom -= 25"
        />
        <span class="min-w-10 text-center text-xs text-hint-1" aria-live="polite">{{ zoom }}%</span>
        <UIButton
          type="white"
          size="small"
          icon="zoomIn"
          :disabled="zoom >= 200"
          aria-label="放大流程图"
          @click="zoom += 25"
        />
        <UIModalClose aria-label="关闭流程图" @click="emit('close')" />
      </div>
    </header>
    <div class="min-h-0 overflow-auto bg-white p-4" tabindex="0" aria-label="可滚动的交互流程图">
      <img
        :src="flowchartUrl"
        alt="交互流程图：F01 选择登录方式；本地验证进入 F02，跨入口验证经过 F03、F05、F06、F07、F04、F08 后回到 F02；处理已有账号、创建账号、绑定或切换账号，最后确认授权并返回原应用。"
        class="mx-auto block h-auto max-w-none"
        :style="{ width: `${zoom}%` }"
      />
    </div>
  </UIModalDialog>
</template>
