<script lang="ts">
import { useI18n } from '@/utils/i18n'
import { projectReleaseDescriptionMaxLength } from '@/apis/project-release'
import { UIFormItem, UITextInput } from '@/components/ui'

export function useReleaseDescriptionField(firstRelease: boolean): [string, (value: string) => string | null] {
  const { t } = useI18n()
  const initial = firstRelease ? t({ en: '🎉 First release!', zh: '🎉 第一版正式发布！' }) : ''
  return [
    initial,
    (value) => {
      if (value.trim() === '') return t({ en: 'Enter a release description.', zh: '请填写本次发布内容。' })
      if (value.length > projectReleaseDescriptionMaxLength)
        return t({
          en: `The input must be ${projectReleaseDescriptionMaxLength} characters or fewer.`,
          zh: `输入不能超过 ${projectReleaseDescriptionMaxLength} 个字符。`
        })
      return null
    }
  ]
}
</script>

<script setup lang="ts">
const value = defineModel<string>('value', { required: true })
</script>

<template>
  <UIFormItem :label="$t({ en: 'Release description', zh: '发布内容' })" path="releaseDescription">
    <UITextInput
      v-model:value="value"
      v-radar="{ name: 'release-description-input', desc: 'Input field for release description' }"
      type="textarea"
      :placeholder="$t({ en: 'What is new in this release?', zh: '这次发布有什么新内容？' })"
    />
  </UIFormItem>
</template>
