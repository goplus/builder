<script setup lang="ts">
import { computed, onMounted, onUnmounted, useId, useTemplateRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { makeChildScopedRouter, type IScopedRouter } from '@/utils/route'
import { getCourseManagementRoute } from '@/apps/xbuilder/router'
import type { CourseSeriesDetail } from '@/apis/course-series'
import { ProjectType, Visibility } from '@/apis/project'
import EditorHistoryButtons from '@/components/editor/navbar/EditorHistoryButtons.vue'
import EditorModeSwitch from '@/components/editor/navbar/EditorModeSwitch.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import TutorialControlPanel from '@/components/tutorials/TutorialControlPanel.vue'
import { UIButton, UIDropdownWithTooltip, UIIcon, useConfirmDialog, useConfirmDialogWithResult } from '@/components/ui'
import GuidedCourseFields from './GuidedCourseFields.vue'
import PlaygroundCourseFields from './PlaygroundCourseFields.vue'
import PlaygroundDraftPreview from './PlaygroundDraftPreview.vue'
import { openCourseProjectPreview } from './preview'
import { useCourseProjectDraft, type CourseProject } from './course-project-draft'

const props = defineProps<{ project: CourseProject; router: IScopedRouter; series?: CourseSeriesDetail | null }>()
const courseListID = useId()
const courseListTrigger = useTemplateRef<HTMLButtonElement>('courseListTrigger')
const draft = useCourseProjectDraft(props.project)
const { dirty, failed } = draft
const { t } = useI18n()
const confirm = useConfirmDialog()
const confirmLeave = useConfirmDialogWithResult()
const inPreview = computed(
  () => props.project.type === ProjectType.PlaygroundCourse && props.router.currentPath.value[0] === 'preview'
)
const previewRouter = makeChildScopedRouter(props.router, ['preview'])
let returnPath: string[] = []

const preview = useMessageHandle(
  async () => {
    returnPath = props.router.currentPath.value
    await openCourseProjectPreview(props.project, props.router, props.series?.id)
  },
  { en: 'Failed to open course preview', zh: '打开课程预览失败' }
)
const publish = useMessageHandle(
  async () => {
    await confirm({
      title: t({ en: 'Publish course?', zh: '发布课程？' }),
      content:
        props.project.metadata.visibility === Visibility.Private
          ? t({
              en: 'Publishing will make this private course public. Learners will see the version you publish.',
              zh: '发布后，此私有课程将公开。学习者将看到本次发布的版本。'
            })
          : t({
              en: 'Learners will see this version of the course. Later edits will stay in your draft until you publish again.',
              zh: '学习者将看到本次发布的版本。后续修改将保存到草稿，直到你再次发布。'
            }),
      confirmText: t({ en: 'Publish', zh: '发布' })
    })
    await draft.publish()
  },
  { en: 'Failed to publish course', zh: '发布课程失败' },
  { en: 'Course published', zh: '课程已发布' }
)
const retry = useMessageHandle(draft.flush, { en: 'Failed to save course', zh: '保存课程失败' })

async function beforeLeaving() {
  if (publish.isLoading.value) return false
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
  if (
    to.params.ownerNameInput === from.params.ownerNameInput &&
    to.params.projectNameInput === from.params.projectNameInput &&
    to.query.series === from.query.series
  )
    return true
  return beforeLeaving()
})
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value || publish.isLoading.value) event.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))

const fields = computed(() =>
  props.project.type === ProjectType.PlaygroundCourse
    ? {
        component: PlaygroundCourseFields,
        props: { project: props.project, router: props.router, active: !inPreview.value }
      }
    : { component: GuidedCourseFields, props: { project: props.project } }
)
</script>

<template>
  <section class="flex h-full min-h-0 w-full flex-col bg-grey-300">
    <component :is="fields.component" v-bind="fields.props">
      <template #toolbar="{ history, editorState }">
        <NavbarWrapper v-if="!inPreview">
          <template #left>
            <EditorHistoryButtons v-if="history != null" :history="history" />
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
            <RouterLink
              v-if="series != null"
              class="mr-2 truncate text-link"
              :to="getCourseManagementRoute(series.id)"
              >{{ series.title }}</RouterLink
            >
            <span class="truncate font-semibold">{{ project.metadata.displayName }}</span>
            <span class="ml-2 shrink-0 text-xs text-grey-700" role="status">{{
              $t(
                failed
                  ? { en: 'Save failed', zh: '保存失败' }
                  : dirty
                    ? { en: 'Saving...', zh: '保存中...' }
                    : { en: 'Saved', zh: '已保存' }
              )
            }}</span>
            <UIButton
              v-if="failed"
              v-radar="{ name: 'retry-save-button', desc: 'Retry saving the draft' }"
              size="small"
              @click="retry.fn"
              >{{ $t({ en: 'Retry', zh: '重试' }) }}</UIButton
            >
          </template>
          <template #right>
            <EditorModeSwitch v-if="editorState != null" :state="editorState" />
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
              :loading="publish.isLoading.value"
              @click="publish.fn"
              >{{ $t({ en: 'Publish', zh: '发布' }) }}</UIButton
            >
          </template>
        </NavbarWrapper>
      </template>
    </component>
    <PlaygroundDraftPreview
      v-if="inPreview && project.type === ProjectType.PlaygroundCourse"
      :project="project"
      :router="previewRouter"
      :series="series"
      @exit="router.push(returnPath)"
    />
  </section>
</template>
