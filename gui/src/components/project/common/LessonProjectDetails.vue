<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { createFileWithUniversalUrl } from '@/models/common/cloud/file'
import { selectProjectData, type CloudRecord } from '@/models/common/cloud/storage'
import { UIButton, UICard, UIImg } from '@/components/ui'
import OwnerInfo from '@/components/project/common/OwnerInfo.vue'
import TextView from '@/components/community/TextView.vue'
import { getLessonEditorRoute } from '@/apps/xbuilder/router'
import stageBgUrl from '@/assets/images/stage-bg.svg'

const props = defineProps<{ cloudRecord: CloudRecord }>()
const recordData = computed(() => props.cloudRecord.data)
const projectData = computed(() => selectProjectData(recordData.value))
const router = useRouter()

const [cover, loading] = useRenderableImageUrl(() => {
  const url = projectData.value.thumbnail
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
      <OwnerInfo :owner="recordData.owner" />
      <TextView v-if="projectData.description" :text="projectData.description" />
      <UIButton
        v-if="cloudRecord.isOwnedByCurrentUser"
        v-radar="{ name: 'edit-button', desc: 'Click to edit the lesson' }"
        type="secondary"
        size="large"
        icon="edit"
        @click="router.push(getLessonEditorRoute(recordData))"
      >
        {{ $t({ en: 'Edit', zh: '编辑' }) }}
      </UIButton>
    </div>
  </UICard>
</template>
