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

export async function publishCourse(project: IProject, editing: Editing, description: string) {
  const signal = editing.getSignal()
  // Let the autosave watcher schedule any pending edits before flushing the draft.
  await nextTick()
  await editing.flushSaving()
  await editing.writeToCloud(async () => {
    const { owner, name, visibility } = project.metadata
    if (owner == null || name == null) throw new Error('Expected a saved course project')
    const wasPrivate = visibility === Visibility.Private
    const revision = project.revision
    if (revision == null) throw new Error('Expected a saved course revision')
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
        en: 'the course is now public, but the release was not confirmed. Try publishing again',
        zh: '课程已公开，但本次发布未获确认。请重试发布'
      })
    }
  })
}

export async function updateCourseThumbnail(project: IProject, editing: Editing, thumbnail: string) {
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
import type { CourseSeries } from '@/apis/course-series'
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
import CourseThumbnailModal from './CourseThumbnailModal.vue'
import CoursePublishModal from './CoursePublishModal.vue'

const props = defineProps<{
  project: IProject
  editing: Editing
  history: History
  series?: CourseSeries | null
}>()
const courseListID = useId()
const courseListTrigger = useTemplateRef<HTMLButtonElement>('courseListTrigger')
const { isOnline } = useNetwork()
const signedIn = useSignedIn()
const openThumbnailModal = useModal(CourseThumbnailModal)
const openPublishModal = useModal(CoursePublishModal)

const changeCover = useMessageHandle(() =>
  openThumbnailModal({
    thumbnail: props.project.metadata.thumbnail ?? null,
    save: (thumbnail) => updateCourseThumbnail(props.project, props.editing, thumbnail)
  })
)

const publish = useMessageHandle(
  () =>
    openPublishModal({
      project: props.project,
      publish: (description) => publishCourse(props.project, props.editing, description)
    }),
  { en: 'Failed to publish course', zh: '发布课程失败' },
  { en: 'Course published', zh: '课程已发布' }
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
        v-radar="{ name: 'publish-button', desc: 'Publish a release of this course' }"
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
