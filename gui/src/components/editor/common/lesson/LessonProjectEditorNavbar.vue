<script lang="ts">
import { Visibility } from '@/apis/project'
import type { File } from '@/models/common/file'
import { publishProjectDraft } from '@/components/project/common/write'
import { EditingMode, type CloudEditing } from '@/components/editor/common/editing'
import type { History } from '@/components/editor/common/history'

export async function updateLessonThumbnail(editing: CloudEditing, history: History, thumbnail: File | null) {
  const { project } = editing
  if (thumbnail !== (project.metadata.thumbnail ?? null)) {
    await history.doAction({ name: { en: 'Change cover', zh: '更换封面' } }, () => project.setMetadata({ thumbnail }))
  }
  await editing.flushSaving()
}
</script>

<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useNetwork } from '@/utils/network'
import { useSignedIn } from '@/stores/user'
import { UIButton, UIDropdownWithTooltip, UIIcon, UIMenu, UIMenuGroup, UIMenuItem, useModal } from '@/components/ui'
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
import { useLessonEditorState } from './LessonEditorStateProvider.vue'
import LessonProjectThumbnailModal from './LessonProjectThumbnailModal.vue'
import LessonProjectPublishModal from './LessonProjectPublishModal.vue'

const { project, editing, history, course } = useLessonEditorState()
const lessonListID = useId()
const lessonListTrigger = useTemplateRef<HTMLButtonElement>('lessonListTrigger')
const { isOnline } = useNetwork()
const signedIn = useSignedIn()
const openThumbnailModal = useModal(LessonProjectThumbnailModal)
const openPublishModal = useModal(LessonProjectPublishModal)

const changeCover = useMessageHandle(() =>
  openThumbnailModal({
    thumbnail: project.metadata.thumbnail ?? null,
    save: (thumbnail) => updateLessonThumbnail(editing, history, thumbnail)
  })
)

const publish = useMessageHandle(
  () =>
    openPublishModal({
      record: editing.requireRecord(),
      publish: (description) => publishProjectDraft(editing, description)
    }),
  { en: 'Failed to publish lesson', zh: '发布这节课失败' },
  { en: 'Lesson published', zh: '这节课已发布' }
)
const unpublishProjectItem = useTemplateRef<InstanceType<typeof NavbarUnpublishProjectItem>>('unpublishProjectItem')
const makingPrivate = computed(() => unpublishProjectItem.value?.isLoading ?? false)
const canSave = computed(() => editing.mode === EditingMode.AutoSave)
const infoDisabled = computed(() => !isOnline.value || publish.isLoading.value || makingPrivate.value)
</script>

<template>
  <NavbarWrapper>
    <template #left>
      <UIDropdownWithTooltip v-if="course != null && editing.record != null" placement="bottom-start">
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
              owner: editing.record.owner,
              name: editing.record.name,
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
            <NavbarImportProjectItem />
          </UIMenuGroup>
          <UIMenuGroup>
            <NavbarExportProjectItem
              v-radar="{ name: 'export-project-button', desc: 'Download the current project as an XBP file' }"
              :project="project"
              :editing="editing"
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
              v-if="canSave && editing.record?.visibility === Visibility.Public"
              ref="unpublishProjectItem"
              :editing="editing"
            />
            <NavbarOpenProjectDetailsItem v-if="editing.record" :record="editing.record" />
          </UIMenuGroup>
        </UIMenu>
      </NavbarDropdown>
      <slot name="history" />
    </template>
    <template #center>
      <div class="flex items-center justify-center gap-2">
        <EditorProjectDisplayName
          :history="history"
          :project="project"
          :project-editing="canSave && !infoDisabled ? editing : null"
        />
        <EditorAutoSaveStateIcon />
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
