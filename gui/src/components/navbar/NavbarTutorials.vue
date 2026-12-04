<template>
  <UIDropdownWithTooltip v-if="currentCourse != null" placement="bottom">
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
      <TutorialControlPanel :course-title="courseTitle" />
    </template>

    <template #tooltip-content>
      {{
        $t({
          en: `${courseTitle ?? 'Course'}${currentCourse.state === CourseState.Completed ? ' completed' : ' in progress'}`,
          zh: `${courseTitle ?? '课程'}${currentCourse.state === CourseState.Completed ? '已完成' : '学习中'}`
        })
      }}
    </template>
  </UIDropdownWithTooltip>

  <UITooltip v-else-if="showTutorialsEntry" placement="bottom">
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

import { getProject } from '@/apis/project'
import { useQuery } from '@/utils/query'
import { UIDropdownWithTooltip, UIIcon, UITooltip } from '@/components/ui'
import { useCommunityConfig } from '@/components/community/config'
import { CourseState, useTutorial } from '@/components/tutorials/tutorial'
import TutorialControlPanel from '@/components/tutorials/TutorialControlPanel.vue'

const { showTutorialsEntry } = useCommunityConfig()
const tutorial = useTutorial()
const currentCourse = computed(() => tutorial.currentCourse)
const { data: courseTitle } = useQuery({
  queryKey: () => [currentCourse.value?.owner, currentCourse.value?.name],
  queryFn: async ({ signal }) => {
    const course = currentCourse.value
    return course == null ? null : (await getProject(course.owner, course.name, signal)).displayName
  },
  failureSummaryMessage: { en: 'Failed to load course', zh: '加载课程失败' }
})
</script>
