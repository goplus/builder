<template>
  <NavbarWrapper :standalone-editor="standalone">
    <template #left>
      <NavbarDropdown
        :trigger-radar="{
          name: 'project-menu',
          desc: 'Click to see project options (create/open/publish/unpublish/remove project, import/export project file, import Scratch project file, import assets from Scratch, etc.)'
        }"
      >
        <template #trigger>
          <UIIcon class="h-5 w-5" type="file" />
        </template>
        <UIMenu>
          <slot name="project-menu">
            <UIMenuGroup :disabled="!isOnline">
              <NavbarNewProjectItem />
              <NavbarOpenProjectItem />
            </UIMenuGroup>
            <UIMenuGroup :disabled="project == null">
              <UIMenuItem @click="handleImportProjectFile">
                <template #icon><img :src="importProjectSvg" /></template>
                {{ $t({ en: 'Import project file...', zh: '导入项目文件...' }) }}
              </UIMenuItem>
              <UIMenuItem class="p-2" @click="handleImportFromScratch">
                <template #icon><img :src="importScratchSvg" /></template>
                <span class="mr-2 flex-1">
                  {{ $t({ en: 'Import Scratch project file...', zh: '导入 Scratch 项目文件...' }) }}
                </span>
                <UITag>Beta</UITag>
              </UIMenuItem>
              <UIMenuItem @click="handleImportAssetsFromScratch">
                <template #icon><img :src="importAssetsScratchSvg" /></template>
                {{ $t({ en: 'Import assets from Scratch...', zh: '从 Scratch 项目文件导入素材...' }) }}
              </UIMenuItem>
            </UIMenuGroup>
            <UIMenuGroup :disabled="project == null">
              <NavbarSaveProjectAsItem v-if="project != null && !isOwnProject" :state="state" />
              <NavbarExportProjectItem :project="project" />
            </UIMenuGroup>
            <UIMenuGroup :disabled="project == null || !isOnline">
              <UIMenuItem v-if="isOwnProject" @click="handlePublishProject">
                <template #icon><img :src="publishSvg" /></template>
                {{ $t({ en: 'Publish project...', zh: '发布项目...' }) }}
              </UIMenuItem>
              <UIMenuItem
                v-if="isOwnProject && project?.visibility === Visibility.Public"
                @click="handleUnpublishProject"
              >
                <template #icon><img :src="unpublishSvg" /></template>
                {{ $t({ en: 'Unpublish project', zh: '取消发布' }) }}
              </UIMenuItem>
              <UIMenuItem v-if="project?.owner != null && project.name != null" @click="handleOpenProjectPage">
                <template #icon><img :src="projectPageSvg" /></template>
                {{ $t({ en: 'Open project page', zh: '打开项目主页' }) }}
              </UIMenuItem>
              <UIMenuItem v-if="isOwnProject" class="w-full" @click="handleModifyProjectName">
                <template #icon><img :src="modifyProjectNameSvg" /></template>
                {{ $t({ en: 'Modify project name', zh: '修改项目名' }) }}
              </UIMenuItem>
            </UIMenuGroup>
            <UIMenuGroup v-if="isOwnProject" :disabled="project == null">
              <UIMenuItem @click="handleRemoveProject">
                <template #icon><img :src="removeProjectSvg" /></template>
                {{ $t({ en: 'Delete project...', zh: '删除项目...' }) }}
              </UIMenuItem>
            </UIMenuGroup>
          </slot>
        </UIMenu>
      </NavbarDropdown>

      <NavbarTutorials v-if="showTutorialsEntry" />
      <NavbarNotifications v-if="standalone && signedIn.isSignedIn" :key="signedIn.username ?? undefined" editor-tool />

      <EditorHistoryButtons v-if="state != null && !state.codeReadOnly" :history="state.history" />
    </template>
    <template #center>
      <div v-if="project != null" class="flex items-center justify-center gap-2">
        <div v-if="title != null" class="max-w-62 truncate text-title text-xl">{{ title }}</div>
        <EditorProjectDisplayName v-else :project="project" :project-editing="state?.editing ?? null" />
        <EditorAutoSaveStateIcon :editing="state?.editing ?? null" />
        <EditorCheckoutReleaseButton v-if="isDeveloperMode && isOwnProject" :project="project" :state="state" />
      </div>
    </template>
    <template #right>
      <EditorModeSwitch v-if="state != null && !isSimpleMode" :state="state" />
      <UIButton
        v-if="standalone && !isSimpleMode && isOwnProject && state?.runtime.running.mode === 'none'"
        v-radar="{ name: 'publish-button', desc: 'Click to publish the project' }"
        class="publish-button shrink-0 whitespace-nowrap"
        type="primary"
        icon="publish"
        :disabled="!isOnline"
        @click="handlePublishProject"
      >
        {{ $t({ en: 'Publish', zh: '发布' }) }}
      </UIButton>
    </template>
  </NavbarWrapper>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { UIButton, UIMenu, UIMenuGroup, UIMenuItem, UIIcon, useConfirmDialog, useMessage, UITag } from '@/components/ui'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { selectFile } from '@/utils/file'
import { convertScratchProject } from '@/apis/project-conversion'
import { type GameProject } from '@/models/game/project'
import { useSignedIn } from '@/stores/user'
import { Visibility } from '@/apis/common'
import { getProjectPageRoute } from '@/apps/xbuilder/router'
import {
  useModifyProjectName,
  usePublishProject,
  useRemoveProject,
  useUnpublishProject
} from '@/components/project/game'
import { useLoadFromScratchModal } from '@/components/asset'
import { useCommunityConfig } from '@/components/community/config'
import { xbpHelpers } from '@/models/common/xbp'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import NavbarNotifications from '@/components/navbar/NavbarNotifications.vue'
import NavbarDropdown from '@/components/navbar/NavbarDropdown.vue'
import NavbarNewProjectItem from '@/components/navbar/NavbarNewProjectItem.vue'
import NavbarOpenProjectItem from '@/components/navbar/NavbarOpenProjectItem.vue'
import NavbarTutorials from '@/components/navbar/NavbarTutorials.vue'
import EditorAutoSaveStateIcon from '../../common/navbar/EditorAutoSaveStateIcon.vue'
import EditorProjectDisplayName from '../../common/navbar/EditorProjectDisplayName.vue'
import EditorCheckoutReleaseButton from './EditorCheckoutReleaseButton.vue'
import EditorHistoryButtons from '../../common/navbar/EditorHistoryButtons.vue'
import EditorModeSwitch from '../../common/navbar/EditorModeSwitch.vue'
import { EditMode, type EditorState } from '../editor-state'
import { isDeveloperMode } from '@/utils/developer-mode'
import importProjectSvg from './icons/import-project.svg'
import NavbarExportProjectItem from '../../common/navbar/NavbarExportProjectItem.vue'
import NavbarSaveProjectAsItem from './NavbarSaveProjectAsItem.vue'
import removeProjectSvg from './icons/remove-project.svg'
import modifyProjectNameSvg from './icons/modify-project-name.svg'
import importScratchSvg from './icons/import-scratch.svg'
import importAssetsScratchSvg from './icons/import-assets-scratch.svg'
import publishSvg from './icons/publish.svg'
import unpublishSvg from './icons/unpublish.svg'
import projectPageSvg from './icons/project-page.svg'

const { showTutorialsEntry } = useCommunityConfig()

const props = defineProps<{
  project: GameProject | null
  state: EditorState | null
  title?: string
  standalone?: boolean
}>()

const { isOnline } = useNetwork()
const i18n = useI18n()
const router = useRouter()
const confirm = useConfirmDialog()
const signedIn = useSignedIn()
const isOwnProject = computed(() => {
  const signedInUsername = signedIn.username
  if (signedInUsername == null || props.project == null) return false
  return props.project.owner === signedInUsername
})

const isSimpleMode = computed(() => props.state?.selectedEditMode === EditMode.Simple)

const importProjectFileMessage = { en: 'Import project file', zh: '导入项目文件' }

const handleImportProjectFile = useMessageHandle(
  async () => {
    const { project, state } = props
    if (project == null) throw new Error('No project to import into')
    if (state == null) throw new Error('Editor state expected')
    await confirm({
      title: i18n.t(importProjectFileMessage),
      content: i18n.t({
        en: 'Importing a file will replace the contents of the current project.',
        zh: '导入的文件内容将替换当前项目内容。'
      }),
      confirmText: i18n.t({ en: 'Choose a file', zh: '选择文件' })
    })
    const file = await selectFile({ accept: ['xbp', 'gbp' /** For backward compatibility */] })
    const action = { name: importProjectFileMessage }
    await m.withLoading(
      state.history.doAction(action, async () => {
        const serialized = await xbpHelpers.load(file)
        await project.load(serialized)
      }),
      i18n.t({ en: 'Importing project file', zh: '导入项目文件中' })
    )
  },
  { en: 'Failed to import project file', zh: '导入项目文件失败' }
).fn

const m = useMessage()

const loadFromScratchModal = useLoadFromScratchModal()
const handleImportAssetsFromScratch = useMessageHandle(
  async () => {
    const { state, project } = props
    if (state == null || project == null) throw new Error('Editor state or project is not available')
    const added = await loadFromScratchModal(project)
    state.selectResource(added[0])
  },
  {
    en: 'Failed to import assets from the Scratch project file',
    zh: '从 Scratch 项目文件导入素材失败'
  }
).fn

const importScratchMessage = { en: 'Import Scratch project file', zh: '导入 Scratch 项目文件' }
const handleImportFromScratch = useMessageHandle(
  async () => {
    const { project, state } = props
    if (project == null) throw new Error('project is not available')
    if (state == null) throw new Error('Editor state is not available')
    // select Scratch project file (.sb2 or .sb3)
    const file = await selectFile({ accept: ['sb3', 'sb2'] })

    // upload to backend via api helper and get converted xbp blob
    const blob = await m.withLoading(
      convertScratchProject(file, project.getSignal()),
      i18n.t({ en: 'Converting Scratch project file', zh: '正在转换 Scratch 项目文件' })
    )

    if (blob == null) throw new Error('Failed to convert Scratch project')

    const xbpFile = new File([blob], `${file.name.replace(/\.sb(2|3)$/i, '')}.xbp`, {
      type: 'application/zip'
    })

    const action = { name: importScratchMessage }
    await m.withLoading(
      state.history.doAction(action, async () => {
        const serialized = await xbpHelpers.load(xbpFile)
        await project.load(serialized)
      }),
      i18n.t({ en: 'Importing the converted project file', zh: '正在导入已转换的项目文件' })
    )
  },
  { en: 'Failed to import Scratch project file', zh: '导入 Scratch 项目文件失败' }
).fn

const publishProject = usePublishProject()
const handlePublishProject = useMessageHandle(
  () => publishProject(props.project!, props.state!.editing, props.state!.genState),
  {
    en: 'Failed to publish project',
    zh: '发布项目失败'
  }
).fn

const modifyProjectName = useModifyProjectName()
const handleModifyProjectName = useMessageHandle(() => modifyProjectName(props.project!, props.state!.editing), {
  en: 'Failed to modify project name',
  zh: '修改项目名失败'
}).fn

const unpublishProject = useUnpublishProject()
const handleUnpublishProject = useMessageHandle(
  () => unpublishProject(props.project!, props.state!.editing),
  {
    en: 'Failed to unpublish project',
    zh: '取消发布失败'
  },
  {
    en: 'Project unpublished',
    zh: '已取消发布'
  }
).fn

function handleOpenProjectPage() {
  const { owner, name } = props.project!
  if (owner == null || name == null) throw new Error('project owner or name is null')
  window.open(getProjectPageRoute(owner, name))
}

const removeProject = useRemoveProject()
const handleRemoveProject = useMessageHandle(
  async () => {
    await removeProject(props.project!.owner!, props.project!.name!, props.project!.displayName)
    router.push('/')
  },
  { en: 'Failed to remove project', zh: '删除项目失败' }
).fn
</script>

<style scoped>
.publish-button:enabled {
  background-color: var(--ui-color-primary-700);
}

.publish-button:enabled:hover {
  background-color: color-mix(in srgb, var(--ui-color-primary-700), black 8%);
}

.publish-button:enabled:active {
  background-color: color-mix(in srgb, var(--ui-color-primary-700), black 16%);
}
</style>
