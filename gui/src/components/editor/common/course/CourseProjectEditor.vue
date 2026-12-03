<script setup lang="ts">
import { computed, ref, useId, useTemplateRef } from 'vue'
import { onBeforeRouteUpdate } from 'vue-router'
import { useMessageHandle } from '@/utils/exception'
import { selectFile } from '@/utils/file'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import type { IScopedRouter } from '@/utils/route'
import { getProjectPageRoute } from '@/apps/xbuilder/router'
import type { CourseSeries } from '@/apis/course-series'
import { Visibility } from '@/apis/project'
import EditorProjectDisplayName from '@/components/editor/common/navbar/EditorProjectDisplayName.vue'
import EditorAutoSaveStateIcon from '@/components/editor/common/navbar/EditorAutoSaveStateIcon.vue'
import NavbarExportProjectItem from '@/components/editor/common/navbar/NavbarExportProjectItem.vue'
import importFileIcon from '@/components/editor/common/navbar/icons/import-project.svg'
import editInfoIcon from '@/components/editor/common/navbar/icons/modify-project-name.svg'
import projectPageIcon from '@/components/editor/common/navbar/icons/project-page.svg'
import makePrivateIcon from '@/components/editor/common/navbar/icons/unpublish.svg'
import NavbarDropdown from '@/components/navbar/NavbarDropdown.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import TutorialControlPanel from '@/components/tutorials/TutorialControlPanel.vue'
import {
  UIButton,
  UIDropdownWithTooltip,
  UIIcon,
  UIMenu,
  UIMenuGroup,
  UIMenuItem,
  useConfirmDialog,
  useMessage,
  useModal
} from '@/components/ui'
import CourseCoverModal from './CourseCoverModal.vue'
import CoursePublishModal from './CoursePublishModal.vue'
import { useEditorNavigationGuard } from '@/components/editor/common/editor-navigation'
import { EditingMode, type Editing } from '@/components/editor/common/editing'
import { useCourseProjectDraft, type CourseProject } from './course-project-draft'

const props = defineProps<{
  project: CourseProject
  editing: Editing
  router: IScopedRouter
  series?: CourseSeries | null
  inPreview?: boolean
}>()
const courseListID = useId()
const courseListTrigger = useTemplateRef<HTMLButtonElement>('courseListTrigger')
const draft = useCourseProjectDraft(props.project, props.editing)
const { t } = useI18n()
const message = useMessage()
const { isOnline } = useNetwork()
const confirm = useConfirmDialog()
const openCoverModal = useModal(CourseCoverModal)
const openPublishModal = useModal(CoursePublishModal)
const importCount = ref(0)

function handleOpenProjectPage() {
  const { owner, name } = props.project
  if (owner == null || name == null) throw new Error('project owner or name is null')
  window.open(getProjectPageRoute(owner, name))
}

const importCourse = useMessageHandle(
  async () => {
    const file = await selectFile({ accept: ['xbp'] })
    await confirm({
      title: t({ en: 'Replace course draft?', zh: '替换课程草稿？' }),
      content: t({
        en: `"${file.name}" will replace this course’s content, title, cover and settings.`,
        zh: `“${file.name}”将替换这门课的内容、标题、封面和设置。`
      }),
      confirmText: t({ en: 'Replace draft', zh: '替换草稿' }),
      cancelText: t({ en: 'Cancel', zh: '取消' })
    })
    await message.withLoading(draft.replaceFromXbp(file), t({ en: 'Importing course file', zh: '正在导入课程文件' }))
    // Start a fresh editing history for the replacement draft.
    importCount.value++
  },
  { en: 'Failed to import course file', zh: '导入课程文件失败' },
  { en: 'Course imported', zh: '课程已导入' }
)

const changeCover = useMessageHandle(() =>
  openCoverModal({
    thumbnail: props.project.metadata.thumbnail?.meta.universalUrl ?? '',
    save: (thumbnail) => draft.updateInfo({ thumbnail })
  })
)

const publish = useMessageHandle(
  () => openPublishModal({ project: props.project, publish: draft.publish }),
  { en: 'Failed to publish course', zh: '发布课程失败' },
  { en: 'Course published', zh: '课程已发布' }
)
const makePrivate = useMessageHandle(
  async () => {
    await confirm({
      title: t({ en: 'Make course private?', zh: '将课程转为私有？' }),
      content: t({
        en: 'Only you will be able to see this course in a series or open its learning link.',
        zh: '转为私有后，只有你能在系列中看到这门课或通过学习链接打开它。'
      }),
      confirmText: t({ en: 'Make private', zh: '转为私有' }),
      cancelText: t({ en: 'Keep public', zh: '保持公开' })
    })
    await draft.makePrivate()
  },
  { en: 'Failed to make course private', zh: '课程转为私有失败' },
  { en: 'Course is now private', zh: '课程已转为私有' }
)
const canSave = computed(() => props.editing.mode === EditingMode.AutoSave)
const infoDisabled = computed(() => !isOnline.value || publish.isLoading.value || makePrivate.isLoading.value)
const busy = computed(
  () =>
    importCourse.isLoading.value ||
    changeCover.isLoading.value ||
    publish.isLoading.value ||
    makePrivate.isLoading.value
)

useEditorNavigationGuard(
  () => props.editing,
  () => busy.value
)
onBeforeRouteUpdate(() => !changeCover.isLoading.value && !importCourse.isLoading.value)
</script>

<template>
  <section class="flex h-full min-h-0 w-full flex-col bg-grey-300" :inert="importCourse.isLoading.value">
    <NavbarWrapper v-if="!inPreview">
      <template #left>
        <UIDropdownWithTooltip
          v-if="series != null && project.owner != null && project.name != null"
          placement="bottom-start"
        >
          <template #trigger="{ dropdownVisible }">
            <button
              ref="courseListTrigger"
              v-radar="{
                name: 'course-list-button',
                desc: 'Open the course list to switch to another course in the series'
              }"
              type="button"
              class="h-full flex flex-none cursor-pointer items-center gap-1 border-none bg-transparent px-3 text-inherit hover:bg-grey-400 focus-visible:outline-2 focus-visible:outline-primary-main focus-visible:-outline-offset-2"
              :class="{ 'bg-grey-400': dropdownVisible }"
              :aria-expanded="dropdownVisible"
              :aria-controls="courseListID"
            >
              <UIIcon class="h-5 w-5" type="list" aria-hidden="true" />
              <UIIcon class="h-2 w-2" type="arrowMini" aria-hidden="true" />
            </button>
          </template>
          <template #dropdown-content>
            <TutorialControlPanel
              :id="courseListID"
              :editing-course="{
                owner: project.owner,
                name: project.name,
                seriesID: series.id,
                canManageSeries: canSave
              }"
              @keydown.esc="courseListTrigger?.focus()"
            />
          </template>
          <template #tooltip-content>{{ $t({ en: 'Switch course', zh: '切换课程' }) }}</template>
        </UIDropdownWithTooltip>
        <NavbarDropdown :trigger-radar="{ name: 'project-menu', desc: 'Open course project options' }">
          <template #trigger><UIIcon class="h-5 w-5" type="file" /></template>
          <UIMenu>
            <UIMenuGroup :disabled="infoDisabled">
              <UIMenuItem
                v-radar="{ name: 'import-course-button', desc: 'Replace the draft with a course XBP file' }"
                @click="importCourse.fn"
              >
                <template #icon><img :src="importFileIcon" alt="" /></template>
                {{ $t({ en: 'Import course file…', zh: '导入课程文件…' }) }}
              </UIMenuItem>
            </UIMenuGroup>
            <UIMenuGroup>
              <NavbarExportProjectItem
                v-radar="{ name: 'export-course-button', desc: 'Download the current course draft as an XBP file' }"
                :project="project"
                >{{ $t({ en: 'Export course file', zh: '导出课程文件' }) }}</NavbarExportProjectItem
              >
            </UIMenuGroup>
            <UIMenuGroup :disabled="infoDisabled">
              <UIMenuItem
                v-if="canSave && project.metadata.visibility === Visibility.Public"
                v-radar="{ name: 'make-private-button', desc: 'Make the course private' }"
                @click="makePrivate.fn"
              >
                <template #icon><img :src="makePrivateIcon" alt="" /></template>
                {{ $t({ en: 'Make private', zh: '转为私有' }) }}
              </UIMenuItem>
              <UIMenuItem
                v-if="project.owner != null && project.name != null"
                v-radar="{ name: 'course-details-link', desc: 'Open the course details in a new tab' }"
                @click="handleOpenProjectPage"
              >
                <template #icon><img :src="projectPageIcon" alt="" /></template>
                {{ $t({ en: 'Open course details', zh: '打开课程详情' }) }}
              </UIMenuItem>
              <UIMenuItem
                v-if="canSave"
                v-radar="{ name: 'change-cover-button', desc: 'Change the course cover' }"
                @click="changeCover.fn"
              >
                <template #icon><img :src="editInfoIcon" alt="" /></template>
                {{ $t({ en: 'Change cover', zh: '更换封面' }) }}
              </UIMenuItem>
            </UIMenuGroup>
          </UIMenu>
        </NavbarDropdown>
        <slot name="history" />
      </template>
      <template #center>
        <div class="flex items-center justify-center gap-2">
          <EditorProjectDisplayName
            :project="project.metadata"
            :rename="!canSave || infoDisabled ? undefined : (displayName) => draft.updateInfo({ displayName })"
          />
          <EditorAutoSaveStateIcon
            v-if="canSave"
            :saving="editing.dirty ? editing.saving : null"
            :conflict="editing.conflict"
          />
        </div>
      </template>
      <template #right>
        <slot name="preview" />
        <UIButton
          v-if="canSave"
          v-radar="{ name: 'publish-button', desc: 'Publish a release of this course' }"
          class="mx-2"
          size="small"
          type="primary"
          :disabled="makePrivate.isLoading.value"
          :loading="publish.isLoading.value"
          @click="publish.fn"
          >{{ $t({ en: 'Publish', zh: '发布' }) }}</UIButton
        >
      </template>
    </NavbarWrapper>
    <slot :import-count="importCount" />
  </section>
</template>
