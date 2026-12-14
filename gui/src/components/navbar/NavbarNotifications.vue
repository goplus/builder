<script setup lang="ts">
import { ref } from 'vue'

import { useUnreadNotificationCounts } from '@/stores/notification'
import { UIDropdown, UIIcon, UITooltip } from '@/components/ui'
import NotificationPanel from '@/components/notification/NotificationPanel.vue'

defineProps<{ editorTool?: boolean }>()

const { total: unreadCount } = useUnreadNotificationCounts()

const panelVisible = ref(false)
</script>

<template>
  <UIDropdown
    v-model:visible="panelVisible"
    trigger="manual"
    :placement="editorTool ? 'bottom-start' : 'bottom-end'"
    class="rounded-lg bg-white shadow-lg"
  >
    <template #trigger>
      <UITooltip placement="bottom" :disabled="panelVisible">
        <template #trigger>
          <button
            v-radar="{
              name: 'notifications-button',
              desc: unreadCount === 0 ? 'Open notifications' : `Open notifications, ${unreadCount} unread`
            }"
            type="button"
            aria-haspopup="dialog"
            :aria-expanded="panelVisible"
            class="group h-full cursor-pointer border-0 bg-transparent text-grey-1000 focus-visible:outline-primary-main"
            :class="editorTool ? 'flex items-center px-1' : 'px-3 hover:bg-grey-400'"
            @click="panelVisible = !panelVisible"
          >
            <span
              class="relative flex items-center justify-center"
              :class="
                editorTool ? 'size-8 rounded-md border border-grey-400 bg-grey-100 group-hover:bg-grey-300' : 'size-9'
              "
            >
              <UIIcon type="notification" class="size-5" />
              <span
                v-if="unreadCount > 0"
                aria-hidden="true"
                class="absolute right-2 top-2 size-2 rounded-full bg-red-main ring-2 ring-white"
              ></span>
            </span>
          </button>
        </template>
        {{ $t({ en: 'Notifications', zh: '通知' }) }}
      </UITooltip>
    </template>
    <NotificationPanel />
  </UIDropdown>
</template>
