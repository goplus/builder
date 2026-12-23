<script lang="ts">
import { nextTick } from 'vue'
import { ActionException } from '@/utils/exception'
import { Visibility } from '@/apis/project'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { createProjectRelease } from '@/apis/project-release'
import { generateReleaseName, type IProject } from '@/models/project'
import { updateProjectMetadata } from '@/components/project/common/write'
import { EditingMode, type Editing } from '@/components/editor/common/editing'
import type { History } from '@/components/editor/common/history'

export async function publishLesson(project: IProject, editing: Editing, description: string) {
  const signal = editing.getSignal()
  // Let the autosave watcher schedule any pending edits before flushing the draft.
  await nextTick()
  await editing.flushSaving()
  await editing.writeToCloud(async () => {
    const { owner, name, visibility } = project.metadata
    if (owner == null || name == null) throw new Error('Expected a saved lesson project')
    const wasPrivate = visibility === Visibility.Private
    const revision = project.revision
    if (revision == null) throw new Error('Expected a saved lesson revision')
    let publishedRevision = revision
    if (wasPrivate) {
      const updated = await updateProjectMetadata(project, { visibility: Visibility.Public })
      editing.applyWriteMetadata(updated)
      publishedRevision = updated.revision
    }
    try {
      const release = await createProjectRelease(
        owner,
        name,
        { name: generateReleaseName(), description, expectedProjectRevision: publishedRevision },
        signal
      )
      signal.throwIfAborted()
      editing.applyWriteMetadata({
        revision: release.projectRevision,
        releaseCount: (project.metadata.releaseCount ?? 0) + 1
      })
    } catch (error) {
      if (!wasPrivate || (error instanceof ApiException && error.code === ApiExceptionCode.errorProjectStateMismatch)) {
        throw error
      }
      throw new ActionException(error, {
        en: 'the lesson is public, but we couldn’t confirm whether this version was published',
        zh: '这节课已公开，但无法确认本次发布是否成功'
      })
    }
  })
}

export async function updateLessonThumbnail(project: IProject, editing: Editing, thumbnail: string) {
  await editing.writeToCloud(async () => {
    if (thumbnail === (project.metadata.thumbnail?.meta.universalUrl ?? '')) return
    editing.applyWriteMetadata(await updateProjectMetadata(project, { thumbnail }))
  })
}
</script>

<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useNetwork } from '@/utils/network'
import type { Course } from '@/apis/course'
import { useSignedIn } from '@/stores/user'
import EditorProjectDisplayName from '@/components/editor/common/navbar/EditorProjectDisplayName.vue'
import EditorAutoSaveStateIcon from '@/components/editor/common/navbar/EditorAutoSaveStateIcon.vue'
import NavbarImportProjectItem from '@/components/editor/common/navbar/NavbarImportProjectItem.vue'
import NavbarExportProjectItem from '@/components/editor/common/navbar/NavbarExportProjectItem.vue'
import NavbarUnpublishProjectItem from '@/components/editor/common/navbar/NavbarUnpublishProjectItem.vue'
import NavbarOpenProjectDetailsItem from '@/components/editor/common/navbar/NavbarOpenProjectDetailsItem.vue'
import editInfoIcon from '@/components/editor/common/navbar/icons/modify-project-name.svg'
import NavbarDropdown from '@/components/navbar/NavbarDropdown.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import TutorialControlPanel from '@/components/tutorials/TutorialControlPanel.vue'
import { UIButton, UIDropdownWithTooltip, UIIcon, UIMenu, UIMenuGroup, UIMenuItem, useModal } from '@/components/ui'
import LessonProjectThumbnailModal from './LessonProjectThumbnailModal.vue'
import LessonProjectPublishModal from './LessonProjectPublishModal.vue'

const props = defineProps<{
  project: IProject
  editing: Editing
  history: History
  course?: Course | null
}>()
const lessonListID = useId()
const lessonListTrigger = useTemplateRef<HTMLButtonElement>('lessonListTrigger')
const { isOnline } = useNetwork()
const signedIn = useSignedIn()
const openThumbnailModal = useModal(LessonProjectThumbnailModal)
const openPublishModal = useModal(LessonProjectPublishModal)

const changeCover = useMessageHandle(() => {
  const { project, editing } = props
  return openThumbnailModal(
    {
      thumbnail: project.metadata.thumbnail ?? null,
      save: (thumbnail) => updateLessonThumbnail(project, editing, thumbnail)
    },
    { signal: editing.getSignal() }
  )
})

const publish = useMessageHandle(
  () => {
    const { project, editing } = props
    return openPublishModal(
      {
        project,
        publish: (description) => publishLesson(project, editing, description)
      },
      { signal: editing.getSignal() }
    )
  },
  { en: 'Failed to publish lesson', zh: '发布这节课失败' },
  { en: 'Lesson published', zh: '这节课已发布' }
)
const unpublishProjectItem = useTemplateRef<InstanceType<typeof NavbarUnpublishProjectItem>>('unpublishProjectItem')
const makingPrivate = computed(() => unpublishProjectItem.value?.isLoading ?? false)
const canSave = computed(() => props.editing.mode === EditingMode.AutoSave)
const infoDisabled = computed(() => !isOnline.value || publish.isLoading.value || makingPrivate.value)
</script>

<template>
  <NavbarWrapper>
    <template #left>
      <UIDropdownWithTooltip
        v-if="course != null && project.owner != null && project.name != null"
        placement="bottom-start"
      >
        <template #trigger="{ dropdownVisible }">
          <button
            ref="lessonListTrigger"
            v-radar="{
              name: 'lesson-list-button',
              desc: 'Switch to another lesson in this course'
            }"
            type="button"
            class="h-full flex flex-none cursor-pointer items-center gap-1 border-none bg-transparent px-3 text-inherit hover:bg-grey-400 focus-visible:outline-2 focus-visible:outline-primary-main focus-visible:-outline-offset-2"
            :class="{ 'bg-grey-400': dropdownVisible }"
            :aria-expanded="dropdownVisible"
            :aria-controls="lessonListID"
          >
            <UIIcon class="h-5 w-5" type="list" aria-hidden="true" />
            <UIIcon class="h-2 w-2" type="arrowMini" aria-hidden="true" />
          </button>
        </template>
        <template #dropdown-content>
          <TutorialControlPanel
            :id="lessonListID"
            :editing-lesson="{
              owner: project.owner,
              name: project.name,
              courseID: course.id,
              canManageCourse: canSave
            }"
            @keydown.esc="lessonListTrigger?.focus()"
          />
        </template>
        <template #tooltip-content>{{ $t({ en: 'Switch lesson', zh: '切换到其他课' }) }}</template>
      </UIDropdownWithTooltip>
      <NavbarDropdown :trigger-radar="{ name: 'project-menu', desc: 'Open lesson project options' }">
        <template #trigger><UIIcon class="h-5 w-5" type="file" /></template>
        <UIMenu>
          <UIMenuGroup :disabled="infoDisabled">
            <NavbarImportProjectItem :project="project" :editing="editing" :history="history" />
          </UIMenuGroup>
          <UIMenuGroup>
            <NavbarExportProjectItem
              v-radar="{ name: 'export-project-button', desc: 'Download the current project as an XBP file' }"
              :project="project"
            />
          </UIMenuGroup>
          <UIMenuGroup :disabled="infoDisabled">
            <UIMenuItem
              v-if="canSave"
              v-radar="{ name: 'change-cover-button', desc: 'Change the project cover' }"
              @click="changeCover.fn"
            >
              <template #icon><img :src="editInfoIcon" alt="" /></template>
              {{ $t({ en: 'Change cover', zh: '更换封面' }) }}
            </UIMenuItem>
            <NavbarUnpublishProjectItem
              v-if="canSave && project.metadata.visibility === Visibility.Public"
              ref="unpublishProjectItem"
              :project="project"
              :editing="editing"
            />
            <NavbarOpenProjectDetailsItem :project="project" />
          </UIMenuGroup>
        </UIMenu>
      </NavbarDropdown>
      <slot name="history" />
    </template>
    <template #center>
      <div class="flex items-center justify-center gap-2">
        <EditorProjectDisplayName :project="project" :project-editing="canSave && !infoDisabled ? editing : null" />
        <EditorAutoSaveStateIcon :editing="editing" />
      </div>
    </template>
    <template #right>
      <slot name="actions" />
      <UIButton
        v-if="canSave"
        v-radar="{ name: 'publish-button', desc: 'Publish a release of this lesson' }"
        class="mr-3 shrink-0 whitespace-nowrap"
        type="white"
        icon="publish"
        :disabled="makingPrivate"
        :loading="publish.isLoading.value"
        @click="publish.fn"
      >
        {{ $t({ en: 'Publish', zh: '发布' }) }}
      </UIButton>
      <span v-if="signedIn.isSignedIn" aria-hidden="true" class="h-6 w-px shrink-0 bg-grey-1000/12 first:hidden"></span>
    </template>
  </NavbarWrapper>
</template>
