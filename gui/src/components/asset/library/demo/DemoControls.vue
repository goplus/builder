<script setup lang="ts">
import { UIButton } from '@/components/ui'
import type { Role } from './model'

defineProps<{ role: Role }>()
const emit = defineEmits<{ switch: [role: Role]; reset: [] }>()
const roles = {
  creator: { zh: '小禾 · 作者', en: 'Creator' },
  visitor: { zh: '阿远 · 使用者', en: 'Visitor' }
}
</script>

<template>
  <div class="ml-auto flex items-center gap-3 px-2">
    <span class="text-grey-700">{{ $t({ zh: '演示身份', en: 'Demo role' }) }}</span>
    <div class="flex gap-1 rounded-md bg-grey-200 p-1">
      <button
        v-for="(label, key) in roles"
        :key="key"
        v-radar="{ name: 'demo-role', attrs: { role: key }, label: $t(label), desc: 'Switch demo role' }"
        type="button"
        :aria-pressed="key === role"
        class="rounded px-3 py-1 cursor-pointer border-0 whitespace-nowrap"
        :class="key === role ? 'bg-white text-primary-700 shadow-sm' : 'bg-transparent text-grey-800 hover:bg-grey-300'"
        @click="emit('switch', key)"
      >
        {{ $t(label) }}
      </button>
    </div>
    <a
      v-radar="{ name: 'open-review-demo', desc: 'Open the demo review console in a new tab' }"
      class="link-primary whitespace-nowrap"
      href="/admin/assets/demo"
      target="_blank"
      rel="noopener"
    >
      {{ $t({ zh: '素材审核 ↗', en: 'Review console ↗' }) }}
    </a>
    <UIButton
      v-radar="{ name: 'reset-demo', desc: 'Restore the original demo project and library' }"
      type="white"
      size="small"
      @click="emit('reset')"
    >
      {{ $t({ zh: '重置演示', en: 'Reset demo' }) }}
    </UIButton>
  </div>
</template>
