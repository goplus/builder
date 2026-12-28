import { mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import UIButtonGroup from './UIButtonGroup.vue'
import UIButtonGroupItem from './UIButtonGroupItem.vue'

function mountGroup(disabled: boolean) {
  return mount(
    defineComponent({
      components: { UIButtonGroup, UIButtonGroupItem },
      setup: () => ({ value: ref('a'), disabled }),
      template: `
        <UIButtonGroup v-model:value="value">
          <UIButtonGroupItem value="a">A</UIButtonGroupItem>
          <UIButtonGroupItem value="b" :disabled="disabled">B</UIButtonGroupItem>
        </UIButtonGroup>
      `
    })
  )
}

describe('UIButtonGroupItem', () => {
  it('selects an item on click', async () => {
    const [a, b] = mountGroup(false).findAll('[role="button"]')
    await b.trigger('click')
    expect(a.attributes('aria-pressed')).toBe('false')
    expect(b.attributes('aria-pressed')).toBe('true')
    expect(b.attributes('aria-disabled')).toBeUndefined()
  })

  it('does not select a disabled item', async () => {
    const [a, b] = mountGroup(true).findAll('[role="button"]')
    await b.trigger('click')
    await b.trigger('keydown', { key: 'Enter' })
    await b.trigger('keydown', { key: ' ' })
    expect(a.attributes('aria-pressed')).toBe('true')
    expect(b.attributes('aria-pressed')).toBe('false')
    expect(b.attributes('aria-disabled')).toBe('true')
  })
})
