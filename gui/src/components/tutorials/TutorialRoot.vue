<script lang="ts">
import { useUserSessionStorage } from '@/utils/user-storage'
import { guidedLessonStorageKey } from './guided/local-trial'
import type { LessonIdentifier } from './tutorial'

export function useGuidedTutorialStorage() {
  return useUserSessionStorage<LessonIdentifier | null>(guidedLessonStorageKey, null)
}
</script>

<script lang="ts" setup>
import { useRouter } from 'vue-router'
import type { ReadinessScope } from '@/utils/readiness'

import { useCopilot } from '@/components/copilot/context'

import { GuidedTutorial } from './guided/guided-tutorial'
import GuidedTutorialRoot from './guided/GuidedTutorialRoot.vue'
import { provideTutorial, Tutorial } from './tutorial'

const props = defineProps<{ routeReadiness: ReadinessScope }>()

const copilot = useCopilot()
const router = useRouter()
const guidedTutorial = new GuidedTutorial(copilot, router, props.routeReadiness, useGuidedTutorialStorage())
const tutorial = new Tutorial(guidedTutorial, router)

provideTutorial(tutorial)
</script>

<template>
  <GuidedTutorialRoot :guided-tutorial="guidedTutorial">
    <slot />
  </GuidedTutorialRoot>
</template>
