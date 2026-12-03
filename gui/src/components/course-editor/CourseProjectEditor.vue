<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId, useTemplateRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useMessageHandle } from '@/utils/exception'
import { selectFile } from '@/utils/file'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import type { IScopedRouter } from '@/utils/route'
import { getCourseManagementRoute, getProjectPageRoute } from '@/apps/xbuilder/router'
import type { CourseSeriesDetail } from '@/stores/course-series'
import { ProjectType, Visibility } from '@/apis/project'
import CourseDrawer from '@/components/course/management/CourseDrawer.vue'
import EditorAutoSaveStateIcon from '@/components/editor/navbar/EditorAutoSaveStateIcon.vue'
import EditorHistoryButtons from '@/components/editor/navbar/EditorHistoryButtons.vue'
import EditorModeSwitch from '@/components/editor/navbar/EditorModeSwitch.vue'
import NavbarExportProjectItem from '@/components/editor/navbar/NavbarExportProjectItem.vue'
import importFileIcon from '@/components/editor/navbar/icons/import-project.svg'
import editInfoIcon from '@/components/editor/navbar/icons/modify-project-name.svg'
import projectPageIcon from '@/components/editor/navbar/icons/project-page.svg'
import makePrivateIcon from '@/components/editor/navbar/icons/unpublish.svg'
import NavbarDropdown from '@/components/navbar/NavbarDropdown.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import TutorialControlPanel from '@/components/tutorials/TutorialControlPanel.vue'
import {
  UIButton,
  UICard,
  UITextInput,
  UIDropdownWithTooltip,
  UIIcon,
  UIMenu,
  UIMenuGroup,
  UIMenuItem,
  useConfirmDialog,
  useConfirmDialogWithResult,
  useMessage,
  useModal
} from '@/components/ui'
import CoursePublishModal from './CoursePublishModal.vue'
import CourseEditor from './CourseEditor.vue'
import { openCourseProjectPreview } from './preview'
import { useCourseProjectDraft, type CourseProject } from './course-project-draft'

const props = defineProps<{ project: CourseProject; router: IScopedRouter; series?: CourseSeriesDetail | null }>()
const courseListID = useId()
const courseListTrigger = useTemplateRef<HTMLButtonElement>('courseListTrigger')
const draft = useCourseProjectDraft(props.project)
const { dirty, saving, conflict } = draft
const { t } = useI18n()
const message = useMessage()
const { isOnline } = useNetwork()
const confirm = useConfirmDialog()
const openCourseDrawer = useModal(CourseDrawer)
const openPublishModal = useModal(CoursePublishModal)
const confirmLeave = useConfirmDialogWithResult()
const inPreview = computed(
  () => props.project.type === ProjectType.PlaygroundCourse && props.router.currentPath.value[0] === 'preview'
)
let returnPath: string[] = []
const importCount = ref(0)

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

const editInfo = useMessageHandle(async () => {
  const { name, displayName, thumbnail } = props.project.metadata
  if (name == null) throw new Error('Expected a saved course project')
  await openCourseDrawer({
    action: {
      initial: { name, displayName: displayName || name, thumbnail: thumbnail?.meta.universalUrl ?? '' },
      save: draft.updateInfo
    }
  })
})

const preview = useMessageHandle(
  async () => {
    returnPath = props.router.currentPath.value
    await openCourseProjectPreview(props.project, props.router, props.series?.id)
  },
  { en: 'Failed to open course preview', zh: '打开课程预览失败' }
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
const infoDisabled = computed(() => !isOnline.value || publish.isLoading.value || makePrivate.isLoading.value)
const busy = computed(
  () =>
    importCourse.isLoading.value || editInfo.isLoading.value || publish.isLoading.value || makePrivate.isLoading.value
)

async function beforeLeaving() {
  if (busy.value) return false
  try {
    while (dirty.value) await draft.flush()
    return true
  } catch {
    return confirmLeave({
      title: t({ en: 'Leave course editor?', zh: '离开课程编辑器？' }),
      content: t({
        en: 'Your latest changes could not be saved. Leaving will discard them.',
        zh: '最新修改未能保存。离开将丢弃这些修改。'
      }),
      cancelText: t({ en: 'Keep editing', zh: '继续编辑' }),
      confirmText: t({ en: 'Leave', zh: '离开' })
    })
  }
}
onBeforeRouteLeave(beforeLeaving)
onBeforeRouteUpdate((to, from) => {
  if (editInfo.isLoading.value || importCourse.isLoading.value) return false
  if (
    to.params.ownerNameInput === from.params.ownerNameInput &&
    to.params.projectNameInput === from.params.projectNameInput &&
    to.query.series === from.query.series
  )
    return true
  return beforeLeaving()
})
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value || busy.value) event.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))

const playgroundEditor = useTemplateRef<InstanceType<typeof CourseEditor>>('playgroundEditor')
</script>

<template>
  <section class="flex h-full min-h-0 w-full flex-col bg-grey-300" :inert="importCourse.isLoading.value">
    <NavbarWrapper v-if="!inPreview">
      <template #left>
        <NavbarDropdown :trigger-radar="{ name: 'project-menu', desc: 'Open course project options' }">
          <template #trigger><UIIcon class="h-5 w-5" type="file" /></template>
          <UIMenu>
            <UIMenuGroup :disabled="infoDisabled">
              <UIMenuItem
                v-radar="{ name: 'course-info-button', desc: 'Edit the course title and cover' }"
                as="button"
                @click="editInfo.fn"
              >
                <template #icon><img :src="editInfoIcon" alt="" /></template>
                {{ $t({ en: 'Course info', zh: '课程信息' }) }}
              </UIMenuItem>
              <UIMenuItem
                v-if="project.owner != null && project.name != null"
                v-radar="{ name: 'course-details-link', desc: 'Open the course details in a new tab' }"
                as="a"
                :href="getProjectPageRoute(project.owner, project.name)"
                target="_blank"
                rel="noopener"
              >
                <template #icon><img :src="projectPageIcon" alt="" /></template>
                {{ $t({ en: 'Open course details', zh: '打开课程详情' }) }}
              </UIMenuItem>
              <UIMenuItem
                v-if="project.metadata.visibility === Visibility.Public"
                v-radar="{ name: 'make-private-button', desc: 'Make the course private' }"
                as="button"
                @click="makePrivate.fn"
              >
                <template #icon><img :src="makePrivateIcon" alt="" /></template>
                {{ $t({ en: 'Make private', zh: '转为私有' }) }}
              </UIMenuItem>
            </UIMenuGroup>
            <UIMenuGroup>
              <UIMenuItem
                v-radar="{ name: 'import-course-button', desc: 'Replace the draft with a course XBP file' }"
                as="button"
                :disabled="infoDisabled"
                @click="importCourse.fn"
              >
                <template #icon><img :src="importFileIcon" alt="" /></template>
                {{ $t({ en: 'Import course file…', zh: '导入课程文件…' }) }}
              </UIMenuItem>
              <NavbarExportProjectItem
                v-radar="{ name: 'export-course-button', desc: 'Download the current course draft as an XBP file' }"
                :project="project"
                >{{ $t({ en: 'Export course file', zh: '导出课程文件' }) }}</NavbarExportProjectItem
              >
            </UIMenuGroup>
          </UIMenu>
        </NavbarDropdown>
        <EditorHistoryButtons
          v-if="playgroundEditor != null && !playgroundEditor.activeEditorState?.codeReadOnly"
          :history="playgroundEditor.history"
        />
        <UIDropdownWithTooltip v-if="series != null && project.metadata.id != null" placement="bottom-start">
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
              :editing-course="{ id: project.metadata.id, seriesID: series.id }"
              @keydown.esc="courseListTrigger?.focus()"
            />
          </template>
          <template #tooltip-content>{{ $t({ en: 'Switch course', zh: '切换课程' }) }}</template>
        </UIDropdownWithTooltip>
      </template>
      <template #center>
        <RouterLink v-if="series != null" class="mr-2 truncate text-link" :to="getCourseManagementRoute(series.id)">{{
          series.title
        }}</RouterLink>
        <button
          v-radar="{
            name: 'course-title-button',
            attrs: { name: project.metadata.displayName },
            desc: 'Edit the course title and cover'
          }"
          type="button"
          class="truncate rounded-md border-none bg-transparent px-2 py-1 font-semibold text-inherit enabled:cursor-pointer enabled:hover:bg-grey-400"
          :disabled="infoDisabled"
          :title="$t({ en: 'Edit course info', zh: '编辑课程信息' })"
          @click="editInfo.fn"
        >
          {{ project.metadata.displayName }}
        </button>
        <EditorAutoSaveStateIcon :saving="saving" :conflict="conflict" />
      </template>
      <template #right>
        <EditorModeSwitch
          v-if="playgroundEditor?.activeEditorState != null"
          :state="playgroundEditor.activeEditorState"
        />
        <UIButton
          v-radar="{ name: 'preview-button', desc: 'Preview the current draft as a learner' }"
          size="small"
          type="secondary"
          :loading="preview.isLoading.value"
          @click="preview.fn"
          >{{ $t({ en: 'Preview', zh: '预览' }) }}</UIButton
        >
        <UIButton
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
    <main
      v-if="project.type === ProjectType.GuidedCourse"
      :key="importCount"
      class="flex flex-1 flex-col items-center overflow-y-auto p-4"
    >
      <UICard class="box-border flex w-full max-w-3xl flex-col gap-4 p-5">
        <label class="flex flex-col gap-1 text-sm">
          <span>{{ $t({ en: 'Entrypoint', zh: '起始地址' }) }}</span>
          <UITextInput
            v-radar="{ name: 'entrypoint-input', desc: 'XBuilder path the learner starts at' }"
            :value="project.entrypoint"
            :placeholder="$t({ en: 'e.g., /editor/owner/project', zh: '例如 /editor/owner/project' })"
            @update:value="project.setEntrypoint($event)"
          />
        </label>
        <label class="flex flex-col gap-1 text-sm">
          <span>{{ $t({ en: 'Prompt for Copilot', zh: 'Copilot 提示词' }) }}</span>
          <UITextInput
            v-radar="{ name: 'prompt-input', desc: 'Instructions Copilot follows when guiding the learner' }"
            type="textarea"
            :rows="12"
            :value="project.prompt"
            @update:value="project.setPrompt($event)"
          />
        </label>
      </UICard>
    </main>
    <CourseEditor
      v-else
      :key="importCount"
      ref="playgroundEditor"
      :project="project"
      :router="router"
      :series="series"
      @exit-preview="router.push(returnPath)"
    />
  </section>
</template>
