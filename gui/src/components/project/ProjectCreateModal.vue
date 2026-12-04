<template>
  <UIFormModal
    :radar="{ name: 'create-project-modal', desc: 'Modal for creating a new project' }"
    class="project-create-modal"
    :title="$t(title)"
    :visible="props.visible"
    @update:visible="handleCancel"
  >
    <UIForm :form="form" has-success-feedback @submit="handleSubmit.fn">
      <div class="h-7.5 text-grey-900">
        {{
          $t({
            en: 'The project name will also be used in project URLs.',
            zh: '项目名同时也会用于项目 URL。'
          })
        }}
      </div>
      <UIFormItem path="name">
        <UITextInput
          v-model:value="form.value.name"
          v-radar="{ name: 'project-name-input', desc: 'Input field for project name' }"
          :placeholder="$t({ en: 'Please enter the project name', zh: '请输入项目名' })"
        />
        <template v-if="projectNameTip != null" #tip>{{ projectNameTip }}</template>
      </UIFormItem>
      <footer class="mt-10 flex justify-center">
        <UIButton
          v-radar="{ name: 'create-button', desc: 'Click to create the project' }"
          class="create-button"
          type="primary"
          html-type="submit"
          :loading="handleSubmit.isLoading.value"
        >
          {{ $t(props.sourceProject != null ? { en: 'Save', zh: '保存' } : { en: 'Create', zh: '创建' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormModal>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  UIButton,
  UIForm,
  UIFormItem,
  UIFormModal,
  UITextInput,
  useForm,
  type FormValidationResult
} from '@/components/ui'
import type { FileCollection } from '@/apis/common'
import {
  addProject,
  getProject,
  isProjectNameTaken,
  ProjectType,
  projectNameMaxLength,
  Visibility,
  parseRemixSource
} from '@/apis/project'
import { getProjectRelease } from '@/apis/project-release'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import { useSignedIn } from '@/stores/user'
import { cloudHelpers, getPublishedContent } from '@/models/common/cloud'
import type { ProjectSerialized } from '@/models/project'
import { withoutGenDraftFiles } from '@/models/spx/gen/common'
import { useProjectConfig } from './config'
import { createDefaultProject } from './default-project'

const props = defineProps<{
  /** Existing cloud project reference used by the server-side remix flow. */
  remixSource?: string
  /** Serialized local project copied into a new private project owned by the current user. */
  sourceProject?: ProjectSerialized
  /** Caller-provided hint shown below the project name field. */
  projectNameTip?: string
  visible: boolean
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [name: string]
}>()

const { t } = useI18n()
const { defaultFontPreferences } = useProjectConfig()
const signedIn = useSignedIn()
const title = computed(() => {
  if (props.sourceProject != null) return { en: 'Save as my project', zh: '另存为我的项目' }
  if (props.remixSource == null) return { en: 'Create a new project', zh: '创建新的项目' }
  return { en: `Remix ${props.remixSource}`, zh: `改编 ${props.remixSource}` }
})

function getInitialProjectName() {
  if (props.sourceProject != null) return props.sourceProject.metadata.name ?? ''
  if (props.remixSource != null) return parseRemixSource(props.remixSource).project
  return ''
}

const form = useForm({
  name: [getInitialProjectName(), validateName]
})

async function getRemixSourceFiles(remixSource: string): Promise<FileCollection> {
  const parsed = parseRemixSource(remixSource)
  if ('release' in parsed && typeof parsed.release === 'string') {
    const release = await getProjectRelease(parsed.owner, parsed.project, parsed.release)
    return release.files
  }
  const sourceProject = await getProject(parsed.owner, parsed.project)
  return getPublishedContent(sourceProject)?.files ?? sourceProject.files
}

function handleCancel() {
  emit('cancelled')
}

const handleSubmit = useMessageHandle(
  async () => {
    const projectName = form.value.name.trim()
    const username = signedIn.username
    if (username == null) throw new Error('login required')
    if (props.sourceProject != null) {
      const { files, metadata } = props.sourceProject
      await cloudHelpers.save({
        files,
        metadata: {
          owner: username,
          name: projectName,
          displayName: projectName,
          type: metadata.type ?? ProjectType.Game,
          visibility: Visibility.Private,
          thumbnail: metadata.thumbnail
        }
      })
    } else if (props.remixSource != null) {
      const sourceFiles = await getRemixSourceFiles(props.remixSource)
      await addProject({
        name: projectName,
        displayName: projectName,
        // This modal will own project type selection in a later design.
        type: ProjectType.Game,
        visibility: Visibility.Private,
        remixSource: props.remixSource,
        files: withoutGenDraftFiles(sourceFiles)
      })
    } else {
      const project = await createDefaultProject(username, projectName, defaultFontPreferences)
      project.setDisplayName(projectName)
      project.setVisibility(Visibility.Private)
      const exported = await project.export()
      const saved = await cloudHelpers.save(exported)
      project.setMetadata(saved.metadata)
    }
    emit('resolved', projectName)
    return projectName
  },
  { en: 'Failed to create project', zh: '项目创建失败' },
  (projectName) =>
    props.sourceProject != null
      ? {
          en: `Project copy ${projectName} saved. You can open it again from My projects in your profile menu.`,
          zh: `项目副本 ${projectName} 已保存。下次可以从头像菜单的“我的项目”再次打开。`
        }
      : {
          en: `Project ${projectName} created`,
          zh: `项目 ${projectName} 创建成功`
        }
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

  // check naming conflict
  const username = signedIn.username
  if (username == null) throw new Error('login required')
  if (await isProjectNameTaken(username, name))
    return t({
      en: `Project ${name} already exists`,
      zh: `项目 ${name} 已存在`
    })
}
</script>
