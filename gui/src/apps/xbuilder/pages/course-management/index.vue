<script setup lang="ts">
/**
 * Course management: the author's course series, then the courses of one series. Each course belongs to exactly one
 * series, so courses are only reached, created and ordered through their series.
 */
import { computed } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import { useRequiredSignedInUser } from '@/utils/user'
import { UIError, UILoading } from '@/components/ui'
import CenteredWrapper from '@/components/common/CenteredWrapper.vue'
import CommunityNavbar from '@/components/community/CommunityNavbar.vue'

const route = useRoute()
const signedInUserQuery = useRequiredSignedInUser(route)
const canManageCourses = computed(() => signedInUserQuery.data.value?.capabilities.canManageCourses === true)
</script>

<template>
  <div class="h-full w-full flex flex-col overflow-y-auto bg-grey-300">
    <CommunityNavbar />
    <main class="flex-1">
      <div v-if="signedInUserQuery.isLoading.value" class="h-full min-h-80 flex items-center justify-center">
        <UILoading />
      </div>
      <UIError
        v-else-if="signedInUserQuery.error.value != null"
        class="h-full min-h-80"
        :retry="signedInUserQuery.refetch"
      >
        {{ $t(signedInUserQuery.error.value.userMessage) }}
      </UIError>
      <UIError v-else-if="!canManageCourses" class="h-full min-h-80">
        {{ $t({ en: 'Access denied', zh: '没有访问权限' }) }}
        <template #sub-message>
          {{
            $t({
              en: 'This page is only available to course managers.',
              zh: '此页面仅对课程管理员开放。'
            })
          }}
        </template>
      </UIError>
      <CenteredWrapper v-else class="py-8">
        <!-- A series page holds edits of its series not yet written, so another series gets a page of its own. -->
        <RouterView :key="String(route.params.courseSeriesIdInput ?? '')" />
      </CenteredWrapper>
    </main>
  </div>
</template>
