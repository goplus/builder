<template>
  <UIButton
    v-if="guidedTutorial.previewTitle != null"
    v-radar="{ name: 'end-preview-button', desc: 'End the Guided course preview' }"
    type="secondary"
    size="small"
    :title="guidedTutorial.previewTitle"
    @click="guidedTutorial.endCurrentCourse()"
  >
    {{ $t({ en: 'End preview', zh: '结束预览' }) }}
  </UIButton>

  <UIDropdownWithTooltip v-else-if="currentCourse != null" placement="bottom">
    <template #trigger="{ dropdownVisible }">
      <button
        v-radar="{
          name: 'tutorial-course-entry',
          desc: 'Shows the course in progress; click to open the tutorial control panel'
        }"
        type="button"
        class="h-full flex cursor-pointer items-center border-none bg-transparent px-3 outline-none transition-colors hover:bg-grey-300"
        :class="{ 'bg-grey-400!': dropdownVisible }"
      >
        <span class="flex items-center rounded-full bg-primary-200 py-0 pl-1 pr-2 text-primary-main">
          <span class="flex h-7 w-7 items-center justify-center">
            <UIIcon class="h-5 w-5" type="tutorial" />
          </span>
          <UIIcon class="h-2 w-2" type="arrowMini" />
        </span>
      </button>
    </template>

    <template #dropdown-content>
      <TutorialControlPanel />
    </template>

    <template #tooltip-content>
      {{
        $t({
          en: `${course?.title ?? 'Course'}${currentCourse.state === CourseState.Completed ? ' completed' : ' in progress'}`,
          zh: `${course?.title ?? '课程'}${currentCourse.state === CourseState.Completed ? '已完成' : '学习中'}`
        })
      }}
    </template>
  </UIDropdownWithTooltip>

  <UITooltip v-else placement="bottom">
    <template #trigger>
      <router-link
        v-radar="{ name: 'navbar-tutorials-link', desc: 'Click to open the tutorials page' }"
        class="h-full cursor-pointer flex items-center px-3 hover:bg-grey-400"
        to="/tutorials"
      >
        <UIIcon class="h-5 w-5 text-grey-1000" type="tutorial" />
      </router-link>
    </template>
    <div class="text">{{ $t({ en: 'Tutorials', zh: '教程' }) }}</div>
  </UITooltip>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { useCourse } from '@/stores/course'
import { UIButton, UIDropdownWithTooltip, UIIcon, UITooltip } from '@/components/ui'
import { useGuidedTutorial } from '@/components/tutorials/guided/guided-tutorial'
import { CourseState, useTutorial } from '@/components/tutorials/tutorial'
import TutorialControlPanel from '@/components/tutorials/TutorialControlPanel.vue'

const tutorial = useTutorial()
const guidedTutorial = useGuidedTutorial()
const currentCourse = computed(() => tutorial.currentCourse)
const { data: course } = useCourse(() => currentCourse.value?.id ?? null)
</script>
