<script lang="ts" setup>
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useFileUrl } from '@/utils/file'
import { createFileWithUniversalUrl, saveFile, selectFileWithUploadLimit } from '@/models/common/cloud'
import { fromNativeFile } from '@/models/common/file'
import { UIIcon, UIImg, UILoading } from '@/components/ui'

const props = defineProps<{
  thumbnail: string
  fallbackUrl?: string
}>()

const emit = defineEmits<{
  'update:thumbnail': [value: string]
}>()

const handleUpload = useMessageHandle(
  async () => {
    const file = await selectFileWithUploadLimit({ accept: ['.png', '.jpg', '.jpeg', '.gif', '.webp'] })
    emit('update:thumbnail', await saveFile(fromNativeFile(file)))
  },
  {
    en: 'Failed to upload image',
    zh: '上传图片失败'
  }
)

const [uploadedThumbnailUrl] = useFileUrl(() =>
  props.thumbnail === '' ? null : createFileWithUniversalUrl(props.thumbnail)
)
const thumbnailUrl = computed(() => (props.thumbnail === '' ? props.fallbackUrl ?? null : uploadedThumbnailUrl.value))
defineExpose({ uploading: handleUpload.isLoading })
</script>

<template>
  <button
    type="button"
    :disabled="handleUpload.isLoading.value"
    class="relative cursor-pointer flex items-center justify-center overflow-hidden rounded-md border border-dashed border-grey-400 transition-[border-color,background-color] duration-300 hover:border-primary-main hover:bg-grey-400 focus-visible:outline-2 focus-visible:outline-primary-main"
    @click="handleUpload.fn"
  >
    <UILoading v-if="handleUpload.isLoading.value" />
    <template v-else>
      <template v-if="thumbnailUrl != null">
        <UIImg :src="thumbnailUrl" class="h-full w-full" size="contain" />
        <span class="absolute right-2 bottom-2 rounded-md bg-white px-2 py-1 text-sm text-title shadow">
          {{ $t({ en: 'Change cover', zh: '更换封面' }) }}
        </span>
      </template>
      <div v-else class="flex flex-col items-center gap-2 text-grey-700">
        <UIIcon type="plus" />
        {{ $t({ en: 'Click to upload', zh: '点击上传' }) }}
      </div>
    </template>
  </button>
</template>
