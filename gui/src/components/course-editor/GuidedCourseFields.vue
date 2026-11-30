<script setup lang="ts">
import type { GuidedCourseProject } from '@/models/guided-course/project'
import { UICard, UITextInput } from '@/components/ui'

defineProps<{ project: GuidedCourseProject }>()
</script>

<template>
  <slot name="toolbar" :history="null" :editor-state="null" />
  <main class="flex flex-1 flex-col items-center overflow-y-auto p-4">
    <UICard class="box-border flex w-full max-w-3xl flex-col gap-4 p-5">
      <label class="flex flex-col gap-1 text-sm">
        <span>{{ $t({ en: 'Entrypoint', zh: '起始地址' }) }}</span>
        <UITextInput
          v-radar="{ name: 'entrypoint-input', desc: 'XBuilder path the learner starts at' }"
          :value="project.entrypoint"
          :placeholder="$t({ en: 'e.g., /editor/owner/project', zh: '例如 /editor/owner/project' })"
          @update:value="(value) => project.setEntrypoint(value)"
        />
      </label>
      <label class="flex flex-col gap-1 text-sm">
        <span>{{ $t({ en: 'Prompt for Copilot', zh: 'Copilot 提示词' }) }}</span>
        <UITextInput
          v-radar="{ name: 'prompt-input', desc: 'Instructions Copilot follows when guiding the learner' }"
          type="textarea"
          :rows="12"
          :value="project.prompt"
          @update:value="(value) => project.setPrompt(value)"
        />
      </label>
    </UICard>
  </main>
</template>
