<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { UIButton, UIFullWidthButton, UIIcon, UIModalClose, UIModalDialog } from '@/components/ui'
import { getProvider, type ProviderName, type ProviderResult, type Purpose } from './data'

const props = withDefaults(
  defineProps<{ visible: boolean; provider: ProviderName; result: ProviderResult; purpose?: Purpose }>(),
  { purpose: 'login' }
)
const emit = defineEmits<{ continue: [result: ProviderResult]; cancel: []; fail: [] }>()
const selected = ref<ProviderResult>('bound')
const provider = computed(() => getProvider(props.provider))
watch(
  () => props.visible,
  (visible) => {
    if (visible) selected.value = props.result
  }
)
const results = computed<{ value: ProviderResult; title: string; description: string; initial: string }[]>(() => [
  { value: 'bound', title: '已有账号 · Jia Lin', description: '第三方身份已绑定到 @lin_jia', initial: 'J' },
  {
    value: 'unbound',
    title: props.purpose === 'verify' || props.purpose === 'unlink' ? '未验证到已有账号' : '尚未绑定账号',
    description:
      props.purpose === 'verify' || props.purpose === 'unlink'
        ? '返回后改用其他验证方式'
        : props.purpose === 'bind'
          ? '验证当前账号后确认绑定'
          : '进入创建账号或绑定已有账号的流程',
    initial: 'R'
  },
  { value: 'other', title: '其他账号 · Alex Chen', description: '验证结果属于 @alex_c', initial: 'A' }
])
</script>

<template>
  <UIModalDialog
    :visible="visible"
    size="medium"
    class="w-125! max-w-[calc(100vw-32px)]!"
    @update:visible="emit('cancel')"
  >
    <div class="flex flex-col gap-5 p-6">
      <header class="flex items-center justify-between gap-3">
        <span class="flex items-center gap-2 text-sm text-hint-1"
          ><UIIcon type="tutorial" class="h-4 w-4" />原型演示 · 第三方返回</span
        ><UIModalClose @click="emit('cancel')" />
      </header>
      <div class="flex items-center gap-3">
        <img :src="provider.logo" alt="" class="h-9 w-9" />
        <div>
          <h2 class="m-0 text-xl font-semibold text-title">{{ provider.label }} 验证结果</h2>
          <p class="m-0 mt-1 text-sm text-hint-1">选择结果，继续体验对应的账号流程。</p>
        </div>
      </div>
      <div class="flex flex-col gap-3">
        <button
          v-for="option in results"
          :key="option.value"
          v-radar="{ name: 'provider-result-option', label: option.title, desc: option.description }"
          type="button"
          :aria-pressed="selected === option.value"
          class="flex w-full cursor-pointer items-center gap-3 rounded-lg border p-3 text-left transition-colors"
          :class="
            selected === option.value
              ? 'border-turquoise-500 bg-turquoise-100'
              : 'border-grey-500 bg-white hover:bg-grey-300'
          "
          @click="selected = option.value"
        >
          <span
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-turquoise-200 text-lg text-turquoise-700"
            >{{ option.initial }}</span
          >
          <span class="min-w-0 flex-1"
            ><span class="block text-sm font-medium text-title">{{ option.title }}</span
            ><span class="mt-1 block text-xs text-hint-1">{{ option.description }}</span></span
          >
          <UIIcon v-if="selected === option.value" type="check" class="h-5 w-5 text-turquoise-700" />
        </button>
      </div>
      <UIFullWidthButton primary @click="emit('continue', selected)"
        ><span class="text-base">继续</span></UIFullWidthButton
      >
      <div class="flex justify-center gap-6">
        <UIButton type="white" size="small" @click="emit('cancel')">模拟取消</UIButton
        ><UIButton type="white" size="small" @click="emit('fail')">模拟验证失败</UIButton>
      </div>
    </div>
  </UIModalDialog>
</template>
