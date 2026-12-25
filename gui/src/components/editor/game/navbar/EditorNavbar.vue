<template>
  <NavbarWrapper>
    <template #left>
      <NavbarDropdown
        v-if="!directory"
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
            <NavbarLocalProjectItem />
            <UIMenuGroup>
              <NavbarImportProjectItem />
              <UIMenuItem class="p-2" :disabled="!isOnline" @click="handleImportFromScratch">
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
            <UIMenuGroup>
              <NavbarSaveProjectAsItem v-if="!isOwnProject" />
              <NavbarExportProjectItem :project="project" />
            </UIMenuGroup>
            <UIMenuGroup :disabled="!isOnline">
              <UIMenuItem v-if="isOwnProject" @click="handlePublishProject">
                <template #icon><img :src="publishSvg" /></template>
                {{ $t({ en: 'Publish project...', zh: '发布项目...' }) }}
              </UIMenuItem>
              <NavbarUnpublishProjectItem
                v-if="isOwnProject && project.visibility === Visibility.Public"
                :project="project"
                :editing="state.editing"
              />
              <NavbarOpenProjectDetailsItem :project="project" />
              <UIMenuItem v-if="isOwnProject" class="w-full" @click="handleModifyProjectName">
                <template #icon><img :src="modifyProjectNameSvg" /></template>
                {{ $t({ en: 'Modify project name', zh: '修改项目名' }) }}
              </UIMenuItem>
            </UIMenuGroup>
            <UIMenuGroup v-if="isOwnProject">
              <UIMenuItem @click="handleRemoveProject">
                <template #icon><img :src="removeProjectSvg" /></template>
                {{ $t({ en: 'Delete project...', zh: '删除项目...' }) }}
              </UIMenuItem>
            </UIMenuGroup>
          </slot>
        </UIMenu>
      </NavbarDropdown>

      <NavbarTutorials v-if="!directory" />

      <EditorHistoryButtons v-if="!state.codeReadOnly" />
    </template>
    <template #center>
      <DirectoryStatus v-if="directory" :directory="directory" />
      <div v-else class="flex items-center justify-center gap-2">
        <div v-if="title != null" class="max-w-62 truncate text-title text-xl">{{ title }}</div>
        <EditorProjectDisplayName v-else :project="project" :project-editing="state.editing" />
        <EditorAutoSaveStateIcon />
        <EditorCheckoutReleaseButton v-if="isDeveloperMode && isOwnProject" />
      </div>
    </template>
    <template #right>
      <EditorModeSwitch :state="state" />
      <UIButton
        v-if="isOwnProject"
        v-radar="{ name: 'publish-button', desc: 'Click to publish the project' }"
        class="mr-3 shrink-0 whitespace-nowrap"
        type="white"
        icon="publish"
        :disabled="!isOnline"
        @click="handlePublishProject"
      >
        {{ $t({ en: 'Publish', zh: '发布' }) }}
      </UIButton>
      <span v-if="signedIn.isSignedIn" aria-hidden="true" class="h-6 w-px shrink-0 bg-grey-1000/12 first:hidden"></span>
    </template>
  </NavbarWrapper>
</template>

<script setup lang="ts">
import DirectoryStatus from '../../local/DirectoryStatus.vue'
import type { DirectorySession } from '../../local/session'
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { toProjectIdentifier, type ProjectIdentifier } from '@/utils/project-route'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { selectFile } from '@/utils/file'
import { isDeveloperMode } from '@/utils/developer-mode'
import { convertScratchProject, prefetchScratchConverter } from '@/apis/project-conversion'
import { Visibility } from '@/apis/common'
import { xbpHelpers } from '@/models/common/xbp'
import { useSignedIn } from '@/stores/user'
import { UIButton, UIMenu, UIMenuGroup, UIMenuItem, UIIcon, useMessage, UITag } from '@/components/ui'
import { useRemoveProject } from '@/components/project/common'
import { useModifyProjectName, usePublishProject } from '@/components/project/game'
import { useLoadFromScratchModal } from '@/components/asset'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import NavbarDropdown from '@/components/navbar/NavbarDropdown.vue'
import NavbarNewProjectItem from '@/components/navbar/NavbarNewProjectItem.vue'
import NavbarLocalProjectItem from '@/components/navbar/NavbarLocalProjectItem.vue'
import NavbarOpenProjectItem from '@/components/navbar/NavbarOpenProjectItem.vue'
import NavbarTutorials from '@/components/navbar/NavbarTutorials.vue'
import EditorAutoSaveStateIcon from '../../common/navbar/EditorAutoSaveStateIcon.vue'
import EditorProjectDisplayName from '../../common/navbar/EditorProjectDisplayName.vue'
import EditorCheckoutReleaseButton from './EditorCheckoutReleaseButton.vue'
import EditorHistoryButtons from '../../common/navbar/EditorHistoryButtons.vue'
import EditorModeSwitch from '../../common/navbar/EditorModeSwitch.vue'
import { useGameEditorState } from '../GameEditorStateProvider.vue'
import NavbarImportProjectItem from '../../common/navbar/NavbarImportProjectItem.vue'
import NavbarExportProjectItem from '../../common/navbar/NavbarExportProjectItem.vue'
import NavbarUnpublishProjectItem from '../../common/navbar/NavbarUnpublishProjectItem.vue'
import NavbarOpenProjectDetailsItem from '../../common/navbar/NavbarOpenProjectDetailsItem.vue'
import NavbarSaveProjectAsItem from './NavbarSaveProjectAsItem.vue'
import removeProjectSvg from './icons/remove-project.svg'
import modifyProjectNameSvg from '../../common/navbar/icons/modify-project-name.svg'
import importScratchSvg from './icons/import-scratch.svg'
import importAssetsScratchSvg from './icons/import-assets-scratch.svg'
import publishSvg from './icons/publish.svg'

defineProps<{
  directory?: DirectorySession | null
  title?: string
}>()

const state = useGameEditorState()
const { project } = state
const emit = defineEmits<{ projectRenamed: [project: ProjectIdentifier] }>()

const { isOnline } = useNetwork()
const i18n = useI18n()
const router = useRouter()
const signedIn = useSignedIn()
const isOwnProject = computed(() => {
  const signedInUsername = signedIn.username
  if (signedInUsername == null) return false
  return project.owner === signedInUsername
})

const m = useMessage()

const loadFromScratchModal = useLoadFromScratchModal()
const handleImportAssetsFromScratch = useMessageHandle(
  async () => {
    const added = await loadFromScratchModal()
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
    // Start downloading WASM while the user picks a file.
    void prefetchScratchConverter()
    const file = await selectFile({ accept: ['sb3', 'sb2'] })

    // Keep media local while the server converts the Scratch scripts.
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
const handlePublishProject = useMessageHandle(() => publishProject(project, state.editing), {
  en: 'Failed to publish project',
  zh: '发布项目失败'
}).fn

const modifyProjectName = useModifyProjectName()
const handleModifyProjectName = useMessageHandle(
  async () => {
    const previousName = project.name
    await modifyProjectName(project, state.editing)
    const renamed = toProjectIdentifier(project.owner, project.name)
    if (renamed != null && renamed.name !== previousName) emit('projectRenamed', renamed)
  },
  {
    en: 'Failed to modify project name',
    zh: '修改项目名失败'
  }
).fn

const removeProject = useRemoveProject()
const handleRemoveProject = useMessageHandle(
  async () => {
    await removeProject(project.owner!, project.name!, project.displayName)
    router.push('/')
  },
  { en: 'Failed to remove project', zh: '删除项目失败' }
).fn
</script>
