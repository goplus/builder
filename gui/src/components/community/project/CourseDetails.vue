<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { getProjectStartRoute } from '@/apps/xbuilder/router'
import { UIButton, UICard, UIImg } from '@/components/ui'
import OwnerInfo from '@/components/community/project/OwnerInfo.vue'
import TextView from '@/components/community/TextView.vue'
import stageBgUrl from '@/assets/images/stage-bg.svg'

const props = defineProps<{ projectData: ProjectSerialized<Metadata> }>()
const metadata = computed(() => props.projectData.metadata)
const router = useRouter()
const [cover, loading] = useRenderableImageUrl(() => metadata.value.thumbnail)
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
      <h1 class="text-2xl text-title wrap-anywhere">{{ metadata.displayName }}</h1>
      <OwnerInfo :owner="metadata.owner" />
      <TextView v-if="metadata.description" :text="metadata.description" />
      <UIButton
        v-radar="{ name: 'start-learning-button', desc: 'Start this course' }"
        type="primary"
        size="large"
        @click="router.push(getProjectStartRoute(metadata.owner, metadata.name))"
      >
        {{ $t({ en: 'Start learning', zh: '开始学习' }) }}
      </UIButton>
    </div>
  </UICard>
</template>
