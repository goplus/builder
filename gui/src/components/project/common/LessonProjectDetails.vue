<script setup lang="ts">
import { getPublishedContent } from '@/apis/project'
import { createFileWithUniversalUrl } from '@/models/common/cloud/file'
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { CloudProject } from '@/models/common/cloud/storage'
import { useSignedIn } from '@/stores/user'
import { UIButton, UICard, UIImg } from '@/components/ui'
import OwnerInfo from '@/components/project/common/OwnerInfo.vue'
import TextView from '@/components/community/TextView.vue'
import { getLessonEditorRoute } from '@/apps/xbuilder/router'
import stageBgUrl from '@/assets/images/stage-bg.svg'

const props = defineProps<{ cloudProject: CloudProject }>()
const projectData = computed(() => props.cloudProject.projectData)
const router = useRouter()
const signedIn = useSignedIn()
const [cover, loading] = useRenderableImageUrl(() => {
  const data = projectData.value
  const url = getPublishedContent(data)?.thumbnail ?? data.thumbnail
  return url ? createFileWithUniversalUrl(url) : null
})
</script>

<template>
  <UICard class="mx-auto my-6 flex w-[calc(100%-2rem)] max-w-247 flex-none flex-col gap-6 p-6 tablet:flex-row">
    <UIImg
      class="aspect-4/3 w-full self-start rounded-md bg-cover bg-center tablet:w-2/5"
      :style="{ backgroundImage: `url(${stageBgUrl})` }"
      :src="cover"
      :loading="loading"
      size="cover"
    />
    <div class="flex min-w-0 flex-1 flex-col items-start gap-4">
      <h1 class="text-2xl text-title wrap-anywhere">{{ projectData.displayName }}</h1>
      <OwnerInfo :owner="projectData.owner" />
      <TextView v-if="projectData.description" :text="projectData.description" />
      <UIButton
        v-if="signedIn.username === projectData.owner"
        v-radar="{ name: 'edit-button', desc: 'Click to edit the lesson' }"
        type="secondary"
        size="large"
        icon="edit"
        @click="router.push(getLessonEditorRoute(projectData))"
      >
        {{ $t({ en: 'Edit', zh: '编辑' }) }}
      </UIButton>
    </div>
  </UICard>
</template>
