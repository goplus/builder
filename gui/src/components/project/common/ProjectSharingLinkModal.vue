<template>
  <UIFormDialog
    :radar="{ name: 'project-sharing-link-modal', desc: 'Modal for sharing project links' }"
    :title="$t({ en: 'Project sharing link', zh: '项目分享链接' })"
    :visible="props.visible"
    :auto-focus="false"
    @update:visible="emit('cancelled')"
  >
    <div class="mb-2 text-grey-900">
      {{
        $t({
          en: 'A sharing link to the project has been created. Feel free to copy it below to share the project with others.',
          zh: '项目的分享链接已生成。请复制下方链接，与他人分享该项目。'
        })
      }}
    </div>
    <div class="mb-4 flex">
      <UITextInput
        v-radar="{ name: 'sharing-link-input', desc: 'Input field showing the project sharing link' }"
        :value="projectSharingLink"
        :readonly="true"
        @focus="$event.target.select()"
      />
      <UIButton
        v-radar="{ name: 'copy-button', desc: 'Click to copy sharing link to clipboard' }"
        class="ml-3 whitespace-nowrap"
        :loading="handleCopy.isLoading.value"
        @click="handleCopy.fn"
      >
        {{ $t({ en: 'Copy link', zh: '复制链接' }) }}
      </UIButton>
    </div>
  </UIFormDialog>
</template>

<script setup lang="ts">
import { UIButton, UIFormDialog, UITextInput } from '@/components/ui'
import { useMessageHandle } from '@/utils/exception'
import { computed } from 'vue'
import { getProjectShareRoute } from '@/apps/xbuilder/router'

const props = defineProps<{
  visible: boolean
  owner: string
  name: string
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const projectSharingLink = computed(() => {
  return `${location.origin}${getProjectShareRoute(props.owner, props.name)}`
})

const handleCopy = useMessageHandle(
  () => navigator.clipboard.writeText(projectSharingLink.value),
  { en: 'Failed to copy link to clipboard', zh: '分享链接复制到剪贴板失败' },
  { en: 'Link copied to clipboard', zh: '分享链接已复制到剪贴板' }
)
</script>
