import { shallowMount } from '@vue/test-utils'
import { Transformer } from 'konva/lib/shapes/Transformer'
import { describe, expect, it } from 'vitest'
import NodeTransformer from './NodeTransformer.vue'

describe('NodeTransformer', () => {
  it('shows the transformer again before the returned promise resolves', async () => {
    const transformer = new Transformer()
    const wrapper = shallowMount(NodeTransformer, {
      props: { target: null, nodeReadyMap: new Map() },
      global: {
        stubs: { 'v-custom-transformer': { template: '<div />', methods: { getNode: () => transformer } } }
      }
    })
    const thumbnail = new Blob()
    const encoding = Promise.resolve().then(() => thumbnail)
    try {
      const capture = wrapper.vm.withHidden(() => {
        expect(transformer.visible()).toBe(false)
        return encoding
      })
      expect(transformer.visible()).toBe(true)
      expect(await capture).toBe(thumbnail)
    } finally {
      wrapper.unmount()
      transformer.destroy()
    }
  })
})
