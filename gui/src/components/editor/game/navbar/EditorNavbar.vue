<template>
  <NavbarWrapper>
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
              <NavbarImportProjectItem
                v-if="project != null && context != null"
                :project="project"
                :editing="context.editing"
                :history="context.history"
              />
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
            <UIMenuGroup :disabled="project == null">
              <NavbarSaveProjectAsItem v-if="project != null && !isOwnProject" :context="context" />
              <NavbarExportProjectItem :project="project" />
            </UIMenuGroup>
            <UIMenuGroup :disabled="project == null || !isOnline">
              <UIMenuItem v-if="isOwnProject" @click="handlePublishProject">
                <template #icon><img :src="publishSvg" /></template>
                {{ $t({ en: 'Publish project...', zh: '发布项目...' }) }}
              </UIMenuItem>
              <NavbarUnpublishProjectItem
                v-if="isOwnProject && project?.visibility === Visibility.Public && context != null"
                :project="project"
                :editing="context.editing"
              />
              <NavbarOpenProjectDetailsItem v-if="project != null" :project="project" />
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

      <NavbarTutorials :editing="context?.editing" />

      <EditorHistoryButtons v-if="context != null && !context.state.codeReadOnly" :history="context.history" />
    </template>
    <template #center>
      <div v-if="project != null" class="flex items-center justify-center gap-2">
        <div v-if="title != null" class="max-w-62 truncate text-title text-xl">{{ title }}</div>
        <EditorProjectDisplayName v-else :project="project" :project-editing="context?.editing ?? null" />
        <EditorAutoSaveStateIcon v-if="context != null" :editing="context.editing" />
        <EditorCheckoutReleaseButton
          v-if="isDeveloperMode && isOwnProject"
          :key="context?.state.key"
          :project="project"
          :context="context"
        />
      </div>
    </template>
    <template #right>
      <EditorModeSwitch v-if="context != null" :state="context.state" />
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
import { type GameProject } from '@/models/game/project'
import { xbpHelpers } from '@/models/common/xbp'
import { useSignedIn } from '@/stores/user'
import { UIButton, UIMenu, UIMenuGroup, UIMenuItem, UIIcon, useMessage, UITag } from '@/components/ui'
import { useRemoveProject } from '@/components/project/common'
import { useModifyProjectName, usePublishProject } from '@/components/project/game'
import { useLoadFromScratchModal } from '@/components/asset'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import NavbarDropdown from '@/components/navbar/NavbarDropdown.vue'
import NavbarNewProjectItem from '@/components/navbar/NavbarNewProjectItem.vue'
import NavbarOpenProjectItem from '@/components/navbar/NavbarOpenProjectItem.vue'
import NavbarTutorials from '@/components/navbar/NavbarTutorials.vue'
import EditorAutoSaveStateIcon from '../../common/navbar/EditorAutoSaveStateIcon.vue'
import EditorProjectDisplayName from '../../common/navbar/EditorProjectDisplayName.vue'
import EditorCheckoutReleaseButton from './EditorCheckoutReleaseButton.vue'
import EditorHistoryButtons from '../../common/navbar/EditorHistoryButtons.vue'
import EditorModeSwitch from '../../common/navbar/EditorModeSwitch.vue'
import type { GameEditorContext } from '../editor-state'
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

const props = defineProps<{
  project: GameProject | null
  context: GameEditorContext | null
  title?: string
}>()

const emit = defineEmits<{ projectRenamed: [project: ProjectIdentifier] }>()

const { isOnline } = useNetwork()
const i18n = useI18n()
const router = useRouter()
const signedIn = useSignedIn()
const isOwnProject = computed(() => {
  const signedInUsername = signedIn.username
  if (signedInUsername == null || props.project == null) return false
  return props.project.owner === signedInUsername
})

const m = useMessage()

const loadFromScratchModal = useLoadFromScratchModal()
const handleImportAssetsFromScratch = useMessageHandle(
  async () => {
    const { context, project } = props
    if (context == null || project == null) throw new Error('Editor context or project is not available')
    const added = await loadFromScratchModal(context)
    context.state.selectResource(added[0])
  },
  {
    en: 'Failed to import assets from the Scratch project file',
    zh: '从 Scratch 项目文件导入素材失败'
  }
).fn

const importScratchMessage = { en: 'Import Scratch project file', zh: '导入 Scratch 项目文件' }
const handleImportFromScratch = useMessageHandle(
  async () => {
    const { project, context } = props
    if (project == null) throw new Error('project is not available')
    if (context == null) throw new Error('Editor context is not available')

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
      context.history.doAction(
        action,
        async () => {
          const serialized = await xbpHelpers.load(xbpFile)
          context.editing.getSignal().throwIfAborted()
          await project.load(serialized)
        },
        () => context.editing.getSignal().throwIfAborted()
      ),
      i18n.t({ en: 'Importing the converted project file', zh: '正在导入已转换的项目文件' })
    )
  },
  { en: 'Failed to import Scratch project file', zh: '导入 Scratch 项目文件失败' }
).fn

const publishProject = usePublishProject()
const handlePublishProject = useMessageHandle(() => publishProject(props.project!, props.context!.editing), {
  en: 'Failed to publish project',
  zh: '发布项目失败'
}).fn

const modifyProjectName = useModifyProjectName()
const handleModifyProjectName = useMessageHandle(
  async () => {
    const { project, context } = props
    if (project == null || context == null) return
    const previousName = project.name
    await modifyProjectName(project, context.editing)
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
    await removeProject(props.project!.owner!, props.project!.name!, props.project!.displayName)
    router.push('/')
  },
  { en: 'Failed to remove project', zh: '删除项目失败' }
).fn
</script>
