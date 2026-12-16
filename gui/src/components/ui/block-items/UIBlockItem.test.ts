import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import UIBlockItem from './UIBlockItem.vue'
import UIBlockItemTitle from './UIBlockItemTitle.vue'
import UICornerIcon from './UICornerIcon.vue'

it('renders standalone titles and corner icons at the default size', () => {
  const title = mount(UIBlockItemTitle, { props: { title: 'Title' } })
  const icon = mount(UICornerIcon, { props: { type: 'check' } })
  expect(title.classes()).toContain('text-2xs')
  expect(icon.classes()).toContain('size-5')
  title.unmount()
  icon.unmount()
})

it('uses the nearest card size for slotted titles and corner icons as the size changes', async () => {
  const wrapper = mount({
    components: { UIBlockItem, UIBlockItemTitle, UICornerIcon },
    props: { large: Boolean },
    template: `
      <UIBlockItem :size="large ? 'large' : 'medium'">
        <UIBlockItemTitle title="Outer">Outer</UIBlockItemTitle>
        <UICornerIcon type="check" />
        <UIBlockItem>
          <UIBlockItemTitle title="Inner">Inner</UIBlockItemTitle>
          <UICornerIcon type="check" />
        </UIBlockItem>
      </UIBlockItem>
    `
  })
  const [outerTitle, innerTitle] = wrapper.findAllComponents(UIBlockItemTitle)
  const [outerIcon, innerIcon] = wrapper.findAllComponents(UICornerIcon)
  expect(outerTitle.classes()).toContain('text-2xs')
  expect(outerIcon.classes()).toContain('size-5')
  await wrapper.setProps({ large: true })
  expect(outerTitle.classes()).toContain('text-sm')
  expect(outerIcon.classes()).toContain('size-6')
  expect(innerTitle.classes()).toContain('text-2xs')
  expect(innerIcon.classes()).toContain('size-5')
  wrapper.unmount()
})
