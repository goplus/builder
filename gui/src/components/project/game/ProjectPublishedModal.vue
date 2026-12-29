<script setup lang="ts">
import { computed } from 'vue'
import { UIButton, UIFormDialog, UITextInput, UILink } from '@/components/ui'
import { useMessageHandle } from '@/utils/exception'
import { getProjectPageRoute } from '@/apps/xbuilder/router'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'

defineProps<{ visible: boolean }>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const { project, cloudRecord } = useGameEditorState()
if (cloudRecord == null) throw new Error('Publishing requires a cloud record')

const projectPageRoute = computed(() => getProjectPageRoute(cloudRecord.data.owner, cloudRecord.data.name))
const projectPageLink = computed(() => `${location.origin}${projectPageRoute.value}`)

const handleCopy = useMessageHandle(
  () => navigator.clipboard.writeText(projectPageLink.value),
  { en: 'Failed to copy link to clipboard', zh: '分享链接复制到剪贴板失败' },
  { en: 'Link copied to clipboard', zh: '分享链接已复制到剪贴板' }
).fn
</script>

<template>
  <UIFormDialog
    :radar="{ name: 'project-published-modal', desc: 'Modal showing project published successfully' }"
    :title="$t({ en: `Project ${project.displayName} published`, zh: `项目 ${project.displayName} 发布成功` })"
    :visible="visible"
    :auto-focus="false"
    @update:visible="emit('cancelled')"
  >
    <div class="mb-2 text-grey-900">
      <I18nT>
        <template #en>
          Visit the
          <UILink
            v-radar="{ name: 'project-page-link', desc: 'Click to visit the project page' }"
            target="_blank"
            :href="projectPageRoute"
            >project page</UILink
          >, or copy the link below to share your project.
        </template>
        <template #zh>
          访问<UILink
            v-radar="{ name: 'project-page-link', desc: 'Click to visit the project page' }"
            target="_blank"
            :href="projectPageRoute"
            >项目主页</UILink
          >，或复制下方链接分享项目。
        </template>
      </I18nT>
    </div>
    <div class="mb-4 flex">
      <UITextInput
        v-radar="{ name: 'project-link-input', desc: 'Input field showing the published project link' }"
        :value="projectPageLink"
        :readonly="true"
        @focus="$event.target.select()"
      />
      <UIButton
        v-radar="{ name: 'copy-link-button', desc: 'Click to copy project link to clipboard' }"
        class="ml-3 whitespace-nowrap"
        @click="handleCopy"
      >
        {{ $t({ en: 'Copy link', zh: '复制链接' }) }}
      </UIButton>
    </div>
  </UIFormDialog>
</template>
