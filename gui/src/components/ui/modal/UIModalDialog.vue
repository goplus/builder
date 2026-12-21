<template>
  <Teleport v-if="attachTo != null" :to="attachTo">
    <Transition name="ui-modal-dialog" @before-enter="entering = true" @after-enter="entering = false">
      <UIModalOverlayMask v-if="visible" :content-element="containerRef" @click="handleMaskClick">
        <div
          class="h-full w-full overflow-y-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div class="min-h-full w-full flex p-4">
            <div
              v-bind="surfaceAttrs"
              ref="containerRef"
              v-radar="radar ?? { name: 'modal', desc: 'A modal dialog for specific purpose' }"
              role="dialog"
              aria-modal="true"
              tabindex="-1"
              class="ui-modal-dialog-surface"
              :class="surfaceClass"
              :style="{ transformOrigin: 'var(--ui-modal-dialog-transform-origin, center)' }"
              @click.stop
            >
              <slot></slot>
            </div>
          </div>
        </div>
      </UIModalOverlayMask>
    </Transition>
  </Teleport>
</template>

<script lang="ts">
export type ModalDialogSize = 'small' | 'medium' | 'large' | 'full'

export type ModalDialogTransformOrigin = {
  x: number
  y: number
}
</script>

<script setup lang="ts">
import { computed, mergeProps, ref, useAttrs, watch } from 'vue'
import type { RadarNodeMeta } from '@/utils/radar'
import {
  cn,
  type ClassValue,
  providePopupContainer,
  providePopupReady,
  useLastClickEvent,
  useOverlayRegistration,
  useOverlayContainer
} from '../utils'
import UIModalOverlayMask from './UIModalOverlayMask.vue'
import { useModalOverlayAutoFocus, useModalOverlayEscape } from './modal-overlay'

defineOptions({
  // The teleported backdrop is an implementation detail. Keep fallthrough attrs on the
  // dialog surface so external class/style semantics stay compatible with the old modal.
  inheritAttrs: false
})

const props = withDefaults(
  defineProps<{
    size?: ModalDialogSize
    visible?: boolean
    /** Whether to focus the first focusable element inside modal. */
    autoFocus?: boolean
    maskClosable?: boolean
    closeOnEsc?: boolean
    class?: ClassValue
    /**
     * Metadata for radar, equivalent to applying `v-radar` on the dialog surface.
     */
    radar?: RadarNodeMeta
  }>(),
  {
    size: 'medium',
    visible: false,
    autoFocus: true,
    maskClosable: true,
    closeOnEsc: true,
    class: undefined,
    radar: undefined
  }
)

const attrs = useAttrs()

const emit = defineEmits<{
  'update:visible': [visible: boolean]
}>()

const handleUpdateShow = (visible: boolean) => {
  emit('update:visible', visible)
}

function handleMaskClick() {
  if (!props.maskClosable) return
  handleUpdateShow(false)
}

const attachTo = useOverlayContainer()
const containerRef = ref<HTMLElement | undefined>(undefined)
providePopupContainer(containerRef)

const entering = ref(false)
const popupReady = providePopupReady(computed(() => props.visible && !entering.value))

const modalRegistration = useOverlayRegistration(computed(() => props.visible))

// Modal stack attrs and fallthrough attrs should both live on the surface element:
// - surfaceRootAttrs marks the actual modal root for stack/popup lookup
// - attrs preserves external style/data-* on the dialog container
const surfaceAttrs = computed(() => mergeProps(modalRegistration.rootAttrs, attrs))
const surfaceClass = computed(() =>
  cn(
    'm-auto max-w-full overflow-hidden outline-none bg-white rounded-lg shadow-lg',
    {
      'w-[480px]': props.size === 'small',
      'w-[640px]': props.size === 'medium',
      'w-[960px]': props.size === 'large',
      'w-full': props.size === 'full'
    },
    'flex flex-col',
    props.class
  )
)

useModalOverlayAutoFocus(containerRef, popupReady, () => props.autoFocus)
useModalOverlayEscape(containerRef, modalRegistration.isTopmost, () => {
  if (props.closeOnEsc) emit('update:visible', false)
})

const transformOrigin = ref<ModalDialogTransformOrigin | null>(null)

function setTransformOrigin(origin: ModalDialogTransformOrigin | null) {
  transformOrigin.value = origin
}

// When a new open cycle starts, capture the last click point as origin.
const lastClickEvent = useLastClickEvent()
watch(
  () => props.visible,
  (show) => {
    if (!show) return
    if (lastClickEvent.value == null) {
      setTransformOrigin(null)
    } else {
      setTransformOrigin({
        x: lastClickEvent.value.clientX,
        y: lastClickEvent.value.clientY
      })
    }
  },
  { immediate: true }
)

watch(
  [containerRef, transformOrigin],
  ([contentEl, origin]) => {
    if (contentEl == null || !contentEl.isConnected) return
    if (origin == null) {
      contentEl.style.removeProperty('--ui-modal-dialog-transform-origin')
      return
    }
    contentEl.style.setProperty(
      '--ui-modal-dialog-transform-origin',
      // Use layout offsets here instead of getBoundingClientRect(): the modal surface is
      // scaled during enter/leave transitions, while offsetLeft/offsetTop stay anchored to
      // the untransformed layout position we want for this approximate transform origin.
      `${origin.x - contentEl.offsetLeft}px ${origin.y - contentEl.offsetTop}px`
    )
  },
  { immediate: true }
)

defineExpose({
  setTransformOrigin
})
</script>

<style scoped>
@layer components {
  .ui-modal-dialog-enter-active {
    transition: opacity 0.25s cubic-bezier(0, 0, 0.2, 1);
  }

  .ui-modal-dialog-leave-active {
    transition: opacity 0.25s cubic-bezier(0.4, 0, 1, 1);
  }

  .ui-modal-dialog-enter-from,
  .ui-modal-dialog-leave-to {
    opacity: 0;
  }

  .ui-modal-dialog-enter-active .ui-modal-dialog-surface {
    transition: transform 0.25s cubic-bezier(0, 0, 0.2, 1);
  }

  .ui-modal-dialog-leave-active .ui-modal-dialog-surface {
    transition: transform 0.25s cubic-bezier(0.4, 0, 1, 1);
  }

  .ui-modal-dialog-enter-from .ui-modal-dialog-surface,
  .ui-modal-dialog-leave-to .ui-modal-dialog-surface {
    transform: scale(0.5);
  }
}
</style>
