<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import ThumbnailUploader from '@/components/course/management/ThumbnailUploader.vue'
import { UIButton, UIForm, UIFormItem, UIFormModal, useForm } from '@/components/ui'

const props = defineProps<{
  visible: boolean
  thumbnail: string
  save: (thumbnail: string) => Promise<void>
}>()
const emit = defineEmits<{ resolved: []; cancelled: [] }>()
const form = useForm({ thumbnail: [props.thumbnail] })
const uploader = useTemplateRef('uploader')

const submit = useMessageHandle(
  async () => {
    await props.save(form.value.thumbnail)
    emit('resolved')
  },
  { en: 'Failed to change cover', zh: '更换封面失败' }
)

function cancel() {
  if (!submit.isLoading.value) emit('cancelled')
}
</script>

<template>
  <UIFormModal
    :radar="{ name: 'course-cover-modal', desc: 'Change the course cover' }"
    :title="$t({ en: 'Change cover', zh: '更换封面' })"
    :visible="visible"
    class="w-120"
    @update:visible="cancel"
  >
    <UIForm :form="form" @submit="!uploader?.uploading && !submit.isLoading.value && submit.fn()">
      <UIFormItem path="thumbnail" :label="$t({ en: 'Cover', zh: '封面' })">
        <ThumbnailUploader
          ref="uploader"
          v-model:thumbnail="form.value.thumbnail"
          class="h-50 w-full"
          :disabled="submit.isLoading.value"
        />
      </UIFormItem>
      <footer class="mt-5 flex justify-end gap-3">
        <UIButton type="neutral" :disabled="submit.isLoading.value" @click="cancel">
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton type="primary" html-type="submit" :loading="submit.isLoading.value" :disabled="uploader?.uploading">
          {{ $t({ en: 'Save', zh: '保存' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormModal>
</template>
