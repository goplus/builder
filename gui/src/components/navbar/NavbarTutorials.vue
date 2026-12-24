<template>
  <UIDropdownWithTooltip v-if="currentLesson != null" placement="bottom">
    <template #trigger="{ dropdownVisible }">
      <button
        v-radar="{
          name: 'tutorials-entry',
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
      <TutorialControlPanel :editing="editing" />
    </template>

    <template #tooltip-content>
      {{
        $t({
          en: `${lessonTitle ?? 'Lesson'}${currentLesson.state === LessonState.Completed ? ' completed' : ' in progress'}`,
          zh: `${lessonTitle ?? '这节课'}${currentLesson.state === LessonState.Completed ? '已完成' : '学习中'}`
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

import { useQuery } from '@/utils/query'
import { getProject } from '@/apis/project'
import { UIDropdownWithTooltip, UIIcon, UITooltip } from '@/components/ui'
import type { Editing } from '@/components/editor/common/editing'
import { useCommunityConfig } from '@/components/community/config'
import { LessonState, useTutorial } from '@/components/tutorials/tutorial'
import TutorialControlPanel from '@/components/tutorials/TutorialControlPanel.vue'

const { showTutorialsEntry } = useCommunityConfig()
const tutorial = useTutorial()
const currentLesson = computed(() => tutorial.currentLesson)
const { data: lessonTitle } = useQuery({
  queryKey: () => [currentLesson.value?.owner, currentLesson.value?.name],
  queryFn: async ({ signal }) => {
    const lesson = currentLesson.value
    return lesson == null ? null : (await getProject(lesson.owner, lesson.name, signal)).displayName
  },
  failureSummaryMessage: { en: 'Failed to load lesson', zh: '加载这节课失败' }
})
defineProps<{ editing?: Editing | null }>()
</script>
