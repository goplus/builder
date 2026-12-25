<!-- Release selector: shows a list of releases and a 3-action confirmation dialog -->
<script setup lang="ts">
import { ref, watch } from 'vue'
import dayjs from 'dayjs'
import type { ProjectRelease } from '@/apis/project-release'
import { UIButton, UIFormDialog, UILoading, UIEmpty, UIError } from '@/components/ui'

export type ReleaseAction = 'diff' | 'checkout' | 'cancel'

const props = defineProps<{
  visible: boolean
  releases: ProjectRelease[]
  isLoading: boolean
  error: Error | null
  title: string
}>()

const emit = defineEmits<{
  cancelled: []
  action: [release: ProjectRelease, action: Exclude<ReleaseAction, 'cancel'>]
}>()

const selectedRelease = ref<ProjectRelease | null>(null)
const showConfirmDialog = ref(false)

watch(
  () => props.visible,
  (visible) => {
    if (!visible) {
      selectedRelease.value = null
      showConfirmDialog.value = false
    }
  }
)

function formatTime(iso: string) {
  return dayjs(iso).format('YYYY-MM-DD HH:mm')
}

function handleSelectRelease(release: ProjectRelease) {
  selectedRelease.value = release
  showConfirmDialog.value = true
}

function handleConfirmAction(action: Exclude<ReleaseAction, 'cancel'>) {
  const release = selectedRelease.value
  if (release == null) return
  emit('action', release, action)
}

function handleConfirmCancel() {
  showConfirmDialog.value = false
  selectedRelease.value = null
}
</script>

<template>
  <!-- Release selection step -->
  <UIFormDialog
    v-if="!showConfirmDialog"
    :radar="{ name: 'release-selector-modal', desc: 'Modal for selecting a historical release to checkout' }"
    :title="title"
    :visible="visible"
    :style="{ width: '560px' }"
    :mask-closable="true"
    @update:visible="emit('cancelled')"
  >
    <div class="min-h-40">
      <UILoading v-if="isLoading" class="flex h-40 items-center justify-center" />
      <UIError v-else-if="error != null" :retry="undefined">
        {{ $t({ en: 'Failed to load releases', zh: '加载版本列表失败' }) }}
      </UIError>
      <UIEmpty v-else-if="releases.length === 0" size="small">
        {{ $t({ en: 'No releases found', zh: '暂无发布版本' }) }}
      </UIEmpty>
      <ul v-else class="flex flex-col gap-2">
        <li
          v-for="release in releases"
          :key="release.id"
          class="flex cursor-pointer items-center justify-between rounded-lg border border-grey-300 px-4 py-3 transition-colors hover:border-primary-400 hover:bg-primary-100"
          @click="handleSelectRelease(release)"
        >
          <div class="flex flex-col gap-0.5">
            <span class="text-sm font-medium text-grey-900">{{ release.name }}</span>
            <span v-if="release.description" class="line-clamp-1 text-xs text-grey-700">{{ release.description }}</span>
          </div>
          <span class="ml-4 shrink-0 text-xs text-grey-600">{{ formatTime(release.createdAt) }}</span>
        </li>
      </ul>
    </div>
  </UIFormDialog>

  <!-- 3-action confirmation dialog -->
  <UIFormDialog
    v-else
    :radar="{
      name: 'release-checkout-confirm-modal',
      desc: 'Modal for confirming checkout action after selecting a release'
    }"
    :title="$t({ en: 'Restore from a release', zh: '从发布版本恢复' })"
    :visible="visible"
    :style="{ width: '480px' }"
    :mask-closable="false"
    @update:visible="emit('cancelled')"
  >
    <div class="flex flex-col gap-4">
      <p class="text-grey-900">
        {{
          $t({
            en: `Selected release: ${selectedRelease?.name}`,
            zh: `已选择发布版本“${selectedRelease?.name}”。`
          })
        }}
      </p>
      <p class="text-sm text-grey-700">
        {{
          $t({
            en: 'Restoring from this release will replace your project’s current contents. Any unsaved changes will be lost.',
            zh: '恢复后，当前项目的内容会被所选版本替换。未保存的修改会丢失。'
          })
        }}
      </p>
    </div>
    <div class="mt-6 flex justify-end gap-3">
      <UIButton type="neutral" @click="handleConfirmCancel">
        {{ $t({ en: 'Cancel', zh: '取消' }) }}
      </UIButton>
      <UIButton type="secondary" @click="handleConfirmAction('diff')">
        {{ $t({ en: 'View code diff', zh: '查看代码差异' }) }}
      </UIButton>
      <UIButton type="primary" @click="handleConfirmAction('checkout')">
        {{ $t({ en: 'Restore', zh: '恢复' }) }}
      </UIButton>
    </div>
  </UIFormDialog>
</template>
