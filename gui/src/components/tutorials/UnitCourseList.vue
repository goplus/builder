<script setup lang="ts">
import { computed } from 'vue'

import type { CourseSeries } from '@/apis/course-series'
import { stringifyProjectFullName, type ProjectData } from '@/apis/project'
import { UIEmpty, UITab, UITabs } from '@/components/ui'
import { useRouteQueryParamInt } from '@/utils/route'
import { getSeriesUnits, getUnitLabel } from './units'

const props = defineProps<{
  /** A series divided into units, which is shown one unit at a time, all its courses at once. */
  courseSeries: CourseSeries
  numInRow: number
  courses: ProjectData[]
}>()

defineSlots<{
  course(props: { course: ProjectData }): unknown
}>()

const units = computed(() => getSeriesUnits(props.courseSeries))
const unitParam = useRouteQueryParamInt('unit', 1)
const unitIndex = computed(() => Math.min(Math.max(unitParam.value - 1, 0), units.value.length - 1))
const unit = computed(() => units.value[unitIndex.value] ?? null)
const unitCourses = computed(() => {
  if (unit.value == null) return []
  const coursesByFullName = new Map(
    props.courses.map((course) => [stringifyProjectFullName(course.owner, course.name), course])
  )
  return unit.value.courses.flatMap((name) => coursesByFullName.get(name) ?? [])
})
</script>

<template>
  <div class="flex flex-col">
    <UIEmpty v-if="unit == null" size="large" img="box">
      {{
        $t({
          zh: `${courseSeries.title}没有可用的课程`,
          en: `${courseSeries.title} has no available courses`
        })
      }}
    </UIEmpty>
    <template v-else>
      <UITabs
        v-radar="{ name: 'unit-tabs', desc: 'Tabs to switch between the units of the course series' }"
        class="flex-wrap gap-x-6 gap-y-0 px-0"
        :value="String(unitIndex)"
        @update:value="(value) => (unitParam = Number(value) + 1)"
      >
        <UITab
          v-for="(tabUnit, index) in units"
          :key="tabUnit.id ?? index"
          v-radar="{
            name: 'unit-tab',
            label: `Unit tab &quot;${$t(getUnitLabel(index))}&quot;`,
            desc: 'Click to show the courses of this unit',
            attrs: { id: tabUnit.id }
          }"
          :value="String(index)"
        >
          {{ $t(getUnitLabel(index)) }}
        </UITab>
      </UITabs>
      <h3 class="mt-6 mb-4 text-lg font-semibold text-title">{{ unit.title }}</h3>
      <ul class="grid grid-cols-[repeat(var(--num-in-row),minmax(0,1fr))] gap-5" :style="{ '--num-in-row': numInRow }">
        <template v-for="course in unitCourses" :key="course.id">
          <slot name="course" :course="course" />
        </template>
      </ul>
    </template>
  </div>
</template>
