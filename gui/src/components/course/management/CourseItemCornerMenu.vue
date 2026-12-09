<script lang="ts" setup>
import { ref, useId, useTemplateRef } from 'vue'
import { isPlaygroundCourse, type Course } from '@/apis/course'
import type { LocaleMessage } from '@/utils/i18n'
import { UIDropdown, UIIcon, UIMenu, UIMenuGroup, UIMenuItem } from '@/components/ui'

withDefaults(
  defineProps<{
    course: Course
    /** In a series divided into units, the other units the course can be moved to. */
    moveTargets?: Array<{ unitIndex: number; label: LocaleMessage }>
    /** Whether a new unit can start at the course, which is then not the first of its unit. */
    canSplit?: boolean
  }>(),
  {
    moveTargets: () => [],
    canSplit: false
  }
)

const emit = defineEmits<{
  /** Edit a Guided Course, whose form is all of it. */
  edit: []
  /** Open a Playground Course in the Course Editor. */
  openEditor: []
  duplicate: []
  /** Start a new unit at the course. */
  split: []
  moveToUnit: [unitIndex: number]
  remove: []
}>()

const visible = ref(false)
const actionsID = useId()
const trigger = useTemplateRef<HTMLButtonElement>('trigger')

function duplicate() {
  emit('duplicate')
  close()
}

function close() {
  visible.value = false
  trigger.value?.focus()
}
</script>

<template>
  <UIDropdown v-model:visible="visible" trigger="click" placement="bottom-end">
    <template #trigger>
      <button
        ref="trigger"
        v-radar="{ name: 'course-menu', desc: 'Click to open the actions for the course' }"
        type="button"
        :aria-expanded="visible"
        :aria-controls="actionsID"
        class="corner-menu h-8 w-8 cursor-pointer flex items-center justify-center rounded-full border-none p-0 bg-grey-100 text-grey-800 transition-colors duration-100 hover:bg-primary-main hover:text-grey-100 focus-visible:outline-2 focus-visible:outline-primary-main"
        @click.stop.prevent
      >
        <UIIcon class="w-5.25 h-5.25" type="more" />
      </button>
    </template>
    <UIMenu :id="actionsID" @keydown.esc.stop="close">
      <UIMenuGroup>
        <UIMenuItem v-if="isPlaygroundCourse(course)" @click="emit('openEditor')">
          {{ $t({ en: 'Edit course', zh: '编辑课程' }) }}
        </UIMenuItem>
        <UIMenuItem v-else @click="emit('edit')">
          {{ $t({ en: 'Edit', zh: '编辑' }) }}
        </UIMenuItem>
        <button
          v-radar="{ name: 'duplicate-course-button', label: $t({ en: 'Duplicate', zh: '复制' }), desc: '' }"
          type="button"
          class="ui-menu-item in-group flex w-full cursor-pointer items-center gap-2 rounded-sm border-none bg-transparent px-2 py-2 pr-10 text-left text-grey-1000 hover:bg-grey-300 focus-visible:outline-2 focus-visible:outline-primary-main"
          @click="duplicate"
        >
          {{ $t({ en: 'Duplicate', zh: '复制' }) }}
        </button>
      </UIMenuGroup>

      <UIMenuGroup v-if="canSplit || moveTargets.length > 0">
        <UIMenuItem v-if="canSplit" @click="emit('split')">
          {{ $t({ en: 'Start a new unit here', zh: '从这节课起拆分新单元' }) }}
        </UIMenuItem>
        <UIMenuItem v-for="target in moveTargets" :key="target.unitIndex" @click="emit('moveToUnit', target.unitIndex)">
          {{ $t({ en: `Move to ${target.label.en}`, zh: `移到${target.label.zh}` }) }}
        </UIMenuItem>
      </UIMenuGroup>

      <UIMenuGroup>
        <UIMenuItem @click="emit('remove')">
          {{ $t({ en: 'Delete', zh: '删除' }) }}
        </UIMenuItem>
      </UIMenuGroup>
    </UIMenu>
  </UIDropdown>
</template>
