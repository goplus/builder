<script setup lang="ts">
import { isEqual } from 'lodash'
import { computed, shallowRef, watch } from 'vue'
import { makeChildScopedRouter, type IScopedRouter } from '@/utils/route'
import type { PlaygroundCourseProject } from '@/models/playground-course/project'
import type { EditorState } from '@/components/editor/editor-state'
import { History } from '@/components/editor/history'
import { UICard, UIError, UILoading } from '@/components/ui'
import CourseActivityBar from './CourseActivityBar.vue'
import CourseConfigDoc from './CourseConfigDoc.vue'
import CourseResourceGrid from './CourseResourceGrid.vue'
import CourseTextDoc from './CourseTextDoc.vue'
import { useCourseCodeEditor } from './code-editor'
import { useCourseEditorCopilot } from './copilot'
import { getViewPath, resolveView, type CourseView } from './course-views'
import { getProjectEditorHost } from './project'

const props = withDefaults(
  defineProps<{
    project: PlaygroundCourseProject
    router: IScopedRouter
    active?: boolean
    dirtyViews?: Set<CourseView>
  }>(),
  { active: true, dirtyViews: () => new Set<CourseView>() }
)

const history = new History({
  mutex: { runExclusive: (job) => props.project.runExclusive(job) },
  exportFiles: () => props.project.exportFiles(),
  loadFiles: (files) => props.project.loadFiles(files)
})
const resolved = computed(() => resolveView(props.router.currentPath.value))
const open = computed(() => resolved.value.open)
const inProjectEditorRouter = makeChildScopedRouter(props.router, ['project'])
const projectEditorHost = computed(() => getProjectEditorHost(props.project.config.project.type))
const editorState = shallowRef<EditorState | null>(null)
const codeEditorQuery = useCourseCodeEditor(() => props.project, history)
useCourseEditorCopilot(
  () => props.project,
  () => open.value,
  () => !props.active
)

watch(
  () => (props.active && !isEqual(resolved.value.path, props.router.currentPath.value) ? resolved.value.path : null),
  (path) => {
    if (path != null) void props.router.push(path, { replace: true })
  },
  { immediate: true }
)
</script>

<template>
  <slot name="toolbar" :history="history" :editor-state="open.view === 'project' ? editorState : null" />
  <main v-show="active" class="flex flex-[1_1_0] gap-xl p-4 pt-2 pl-0">
    <CourseActivityBar :open="open.view" :dirty-views="dirtyViews" @select="(view) => router.push(getViewPath(view))" />
    <UICard v-if="active && open.view !== 'project'" class="min-w-0 flex-[1_1_0] flex flex-col overflow-hidden">
      <CourseConfigDoc v-if="open.view === 'course'" :project="project" :history="history" />
      <!-- Keyed so each page starts fresh. -->
      <CourseResourceGrid
        v-else-if="open.view === 'videos' || open.view === 'images'"
        :key="open.view"
        :project="project"
        :view="open.view"
        :history="history"
      />
      <template v-else>
        <UILoading v-if="codeEditorQuery.isLoading.value" />
        <UIError v-else-if="codeEditorQuery.error.value != null" :retry="codeEditorQuery.refetch">
          {{ $t(codeEditorQuery.error.value.userMessage) }}
        </UIError>
        <CourseTextDoc v-else-if="codeEditorQuery.data.value != null" />
      </template>
    </UICard>
    <!-- Always mounted, so the author's editor state outlives view switches and the preview; the host renders the
           Project Editor UI only while `active`. -->
    <component
      :is="projectEditorHost"
      v-model:editor-state="editorState"
      :project="project.project"
      :router="inProjectEditorRouter"
      :history="history"
      :active="active && open.view === 'project'"
    />
  </main>
</template>
