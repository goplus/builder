<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'

import { useQuery } from '@/utils/query'
import { useSignedIn } from '@/stores/user'
import { UIError, UILoading } from '@/components/ui'
import { getProjectEditorRoute } from '../../router'

const props = defineProps<{
  projectNameInput: string
}>()

const route = useRoute()
const router = useRouter()
const signedIn = useSignedIn()

const entry = useQuery({
  queryFn: async ({ signal }) => {
    const username = signedIn.username
    if (username == null) return signedIn.signIn({ returnTo: route.fullPath, signal })
    await router.replace(getProjectEditorRoute(username, props.projectNameInput, route.query.publish != null))
  },
  failureSummaryMessage: { en: 'Failed to open project', zh: '打开项目失败' }
})
</script>

<template>
  <UIError v-if="!entry.isLoading.value && entry.error.value != null" class="h-full min-h-80" :retry="entry.refetch">
    {{ $t(entry.error.value.userMessage) }}
  </UIError>
  <UILoading v-else class="h-full min-h-80" />
</template>
