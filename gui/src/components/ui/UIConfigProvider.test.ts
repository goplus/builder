import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, expect, it } from 'vitest'
import UIConfigProvider from './UIConfigProvider.vue'
import { UIMessageProvider, useMessage } from './message'
import { UIModalDialog, UIModalDrawer, UIModalProvider } from './modal'
import { provideOverlayContainer } from './utils'

enableAutoUnmount(afterEach)

it('keeps messages and modal overlays in the provided container', async () => {
  const target = ref<HTMLElement>()
  const Content = defineComponent({
    setup() {
      useMessage().info('Saved')
      return () => [h(UIModalDrawer, { visible: true, title: 'Details' }), h(UIModalDialog, { visible: true })]
    }
  })
  const Host = defineComponent({
    setup() {
      provideOverlayContainer(target)
      return () => [
        h('div', { ref: target }),
        h(UIMessageProvider, null, () => h(UIModalProvider, null, () => h(Content)))
      ]
    }
  })
  mount(UIConfigProvider, {
    slots: { default: Host },
    global: { directives: { radar: () => null } }
  })
  await nextTick()
  await nextTick()
  expect(target.value?.textContent).toContain('Saved')
  expect(target.value?.querySelectorAll('[role="dialog"]')).toHaveLength(2)
})
