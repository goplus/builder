<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { DefaultException, useMessageHandle } from '@/utils/exception'
import { useNetwork } from '@/utils/network'
import { projectDisplayNameMaxLength } from '@/apis/project'
import type { IProject } from '@/models/project'
import { useSignedIn, useUser } from '@/stores/user'
import { UIIcon, UITextInput } from '@/components/ui'
import { CloudEditing, EditingMode, type Editing } from '../editing'
import type { History } from '../history'

const props = defineProps<{
  project: IProject
  projectEditing: Editing | null
  history: History | null
}>()

const { isOnline } = useNetwork()

const signedIn = useSignedIn()
const owner = computed(() =>
  props.projectEditing instanceof CloudEditing && props.projectEditing.project === props.project
    ? props.projectEditing.record?.owner
    : null
)
const isOwnedByCurrentUser = computed(() => {
  const currentUsername = signedIn.username
  const projectOwnerUsername = owner.value
  if (currentUsername == null || projectOwnerUsername == null) return false
  return currentUsername === projectOwnerUsername
})

const editable = computed(
  () =>
    props.history != null &&
    props.projectEditing?.mode === EditingMode.AutoSave &&
    props.projectEditing.project === props.project &&
    isOnline.value
)
const { data: projectOwner } = useUser(() => owner.value ?? null)
const ownerDisplayName = computed(() => {
  if (isOwnedByCurrentUser.value) return null // Don't display owner info if the project is owned by the current user
  return projectOwner.value?.displayName ?? null
})

const displayName = ref(props.project.metadata.displayName ?? '')
const editing = ref(false)
const inputRef = ref<InstanceType<typeof UITextInput>>()

/**
 * Reset editing state:
 * - clear displayName changes
 * - exit editing mode
 */
function reset() {
  editing.value = false
  displayName.value = props.project.metadata.displayName ?? ''
}

// Keep displayName in sync with project.displayName when not editing
watch(
  () => props.project.metadata.displayName,
  (newName) => {
    if (!editing.value) displayName.value = newName ?? ''
  }
)
// Reset editing state if the project changed
watch(() => props.project, reset)
// If it becomes non-editable while editing (e.g. goes offline), cancel the edit
watch(editable, (editable) => !editable && reset())

async function handleEdit() {
  if (!editable.value) return
  editing.value = true
  await nextTick() // Wait for the input to be ready
  const input = inputRef.value?.getInputElement()
  if (input == null) return
  input.focus()
  const caretPosition = input.value.length
  input.setSelectionRange(caretPosition, caretPosition)
}

const handleSubmit = useMessageHandle(
  async () => {
    const project = props.project
    const newName = displayName.value.trim()
    if (newName === '' || newName === project.metadata.displayName) {
      reset()
      return
    }
    if (newName.length > projectDisplayNameMaxLength) {
      throw new DefaultException({
        en: `The project display name must be ${projectDisplayNameMaxLength} characters or fewer`,
        zh: `项目显示名不能超过 ${projectDisplayNameMaxLength} 个字符`
      })
    }
    try {
      editing.value = false // Optimistically update UI before the async operation
      const { projectEditing, history } = props
      if (projectEditing == null || history == null) throw new Error('Editor state expected')
      await history.doAction({ name: { en: 'Change project title', zh: '修改项目标题' } }, () => {
        project.setMetadata({ displayName: newName })
      })
      await projectEditing.flushSaving()
    } catch (e) {
      reset()
      throw e
    }
  },
  { en: 'Failed to update project display name', zh: '更新项目显示名失败' }
).fn

function handleInputBlur() {
  if (!editing.value) return // Ignore blurring caused by form submission.
  handleSubmit()
}

function handleInputEsc() {
  if (!editing.value) return
  reset()
}
</script>

<template>
  <div class="max-w-62 flex items-center text-title text-xl">
    <div v-if="!editable" class="flex-1 truncate px-3 py-0.75">
      <template v-if="ownerDisplayName != null">{{ ownerDisplayName }} /</template>
      {{ displayName }}
    </div>
    <template v-else>
      <div
        v-radar="{
          name: 'project-display-name-trigger',
          desc: 'Click to start inline editing for project display name'
        }"
        class="flex-1 min-w-0 group px-3 py-0.75 flex items-center gap-2 rounded-md cursor-pointer transition-colors hover:bg-grey-400"
        :class="editing ? 'hidden' : ''"
        tabindex="0"
        role="button"
        @click="handleEdit"
        @keydown.enter.self.prevent="handleEdit"
        @keydown.space.self.prevent="handleEdit"
      >
        <span class="flex-1 truncate">{{ displayName }}</span>
        <button
          class="hidden w-4 h-4 border-none bg-transparent rounded-sm p-0 cursor-pointer group-hover:block group-focus:block"
          type="button"
          @click.stop="handleEdit"
        >
          <UIIcon class="w-full h-full" type="edit" />
        </button>
      </div>
      <form :class="editing ? '' : 'hidden'" novalidate @submit.prevent="handleSubmit">
        <UITextInput
          ref="inputRef"
          v-model:value="displayName"
          v-radar="{ name: 'project-display-name-input', desc: 'Input field for project display name' }"
          class="w-62 text-xl"
          :maxlength="projectDisplayNameMaxLength"
          @keydown.esc.prevent="handleInputEsc"
          @blur="handleInputBlur"
        />
      </form>
    </template>
  </div>
</template>
