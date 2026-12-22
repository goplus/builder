<script setup lang="ts">
import { computed } from 'vue'
import {
  UIButton,
  UIForm,
  UIFormItem,
  UIFormDialog,
  UITextInput,
  useForm,
  type FormValidationResult
} from '@/components/ui'
import { isProjectNameTaken, projectNameMaxLength } from '@/apis/project'
import type { GameProject } from '@/models/game/project'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import type { Editing } from '@/components/editor/common/editing'
import { updateProjectMetadata, writeProject } from '../common/write'

const props = defineProps<{
  project: GameProject
  editing?: Pick<Editing, 'applyWriteMetadata' | 'flushSaving' | 'writeToCloud'>
  visible: boolean
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const { t } = useI18n()
const currentName = computed(() => props.project.name ?? '')

const form = useForm({
  name: [currentName.value, validateName]
})

function handleCancel() {
  emit('cancelled')
}

const handleSubmit = useMessageHandle(
  async () => {
    const nextName = form.value.name.trim()
    if (nextName !== currentName.value) {
      const { project, editing } = props
      await editing?.flushSaving()
      await writeProject(project, editing, async (applyWriteMetadata) => {
        applyWriteMetadata(await updateProjectMetadata(project, { name: nextName }))
      })
    }
    emit('resolved')
  },
  { en: 'Failed to update project name', zh: '更新项目名失败' }
)

async function validateName(name: string): Promise<FormValidationResult> {
  name = name.trim()

  if (name === '') return t({ en: 'Enter a project name.', zh: '请输入项目名。' })

  if (!/^[\w-]+$/.test(name))
    return t({
      en: 'Use only A–Z, a–z, 0–9, hyphens (-), and underscores (_).',
      zh: '仅限英文字母、数字、连字符（-）和下划线（_）。'
    })

  if (name.length > projectNameMaxLength)
    return t({
      en: `The project name must be ${projectNameMaxLength} characters or fewer.`,
      zh: `项目名不能超过 ${projectNameMaxLength} 个字符。`
    })

  if (name.toLowerCase() === currentName.value.toLowerCase()) return

  const owner = props.project.owner
  if (owner == null) throw new Error('Project owner is not loaded')
  if (await isProjectNameTaken(owner, name))
    return t({
      en: `Project ${name} already exists.`,
      zh: `项目 ${name} 已存在。`
    })
}
</script>

<template>
  <UIFormDialog
    :radar="{ name: 'project-name-modal', desc: 'Modal for updating project name' }"
    :title="$t({ en: 'Modify project name', zh: '修改项目名' })"
    :visible="props.visible"
    :mask-closable="false"
    @update:visible="handleCancel"
  >
    <UIForm :form="form" has-success-feedback @submit="handleSubmit.fn">
      <UIFormItem path="name">
        <UITextInput
          v-model:value="form.value.name"
          v-radar="{ name: 'project-name-input', desc: 'Input field for project name' }"
          :placeholder="$t({ en: 'Enter a project name', zh: '输入项目名' })"
        />
      </UIFormItem>
      <footer class="mt-6 flex justify-end gap-xl pb-1">
        <UIButton
          v-radar="{ name: 'cancel-button', desc: 'Click to cancel updating project name' }"
          type="neutral"
          @click="handleCancel"
        >
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton
          v-radar="{ name: 'confirm-button', desc: 'Click to confirm updating project name' }"
          type="primary"
          html-type="submit"
          :loading="handleSubmit.isLoading.value"
        >
          {{ $t({ en: 'Save name', zh: '保存名称' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormDialog>
</template>
