<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import { useFileUrl } from '@/utils/file'
import { selectFileWithUploadLimit } from '@/models/common/cloud/file'
import { fromNativeFile, type File } from '@/models/common/file'
import { UIIcon, UIImg, UILoading } from '@/components/ui'

defineProps<{ disabled?: boolean }>()
const thumbnail = defineModel<File | null>('thumbnail', { required: true })
const [thumbnailUrl, isPreviewLoading] = useFileUrl(() => thumbnail.value)

const handleSelect = useMessageHandle(
  async () => {
    const selected = await selectFileWithUploadLimit({ accept: ['.png', '.jpg', '.jpeg', '.gif', '.webp'] })
    thumbnail.value = fromNativeFile(selected)
  },
  { en: 'Failed to select image', zh: '选择图片失败' }
)
const selecting = handleSelect.isLoading
</script>

<template>
  <button
    type="button"
    :disabled="disabled || selecting"
    class="cursor-pointer flex items-center justify-center overflow-hidden rounded-md border border-dashed border-grey-400 transition-[border-color,background-color] duration-300 hover:border-primary-main hover:bg-grey-400 focus-visible:outline-2 focus-visible:outline-primary-main"
    @click="handleSelect.fn"
  >
    <UILoading v-if="selecting" />
    <template v-else>
      <UIImg
        v-if="thumbnail != null"
        :src="thumbnailUrl"
        :loading="isPreviewLoading"
        class="h-full w-full"
        size="contain"
      />
      <div v-else class="flex flex-col items-center gap-2 text-grey-700">
        <UIIcon type="plus" />
        {{ $t({ en: 'Click to upload', zh: '点击上传' }) }}
      </div>
    </template>
  </button>
</template>
