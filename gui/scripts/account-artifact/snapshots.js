import '@/app.css'
import { createApp, h, nextTick } from 'vue'
import { createI18n } from '@/utils/i18n'
import UIConfigProvider from '@/components/ui/UIConfigProvider.vue'
import Prototype from '@/apps/account/pages/prototype.vue'

const findText = (root, selector, text) => {
  const element = [...root.querySelectorAll(selector)].find((item) => item.textContent.trim() === text)
  if (element == null) throw new Error(`Missing Demo control: ${text}`)
  return element
}

async function flush() {
  // Wait for scene rendering and the modal portal to finish updating.
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 40))
  // Wait for UIConfigProvider's container ref to reach teleported children.
  await nextTick()
}

export async function captureSnapshots() {
  const scenes = [
    ['H01-01', 'login', '未登录'],
    ['H01-02', 'login', '已登录', 'signedIn'],
    ['H01-03', 'login', '用户名密码登录', 'password'],
    ['H02-01', 'waiting', '等待登录验证'],
    ['H02-02', 'verify', '等待账号验证', 'waiting'],
    ['H02-03', 'addMethod', '等待绑定验证', 'waiting'],
    ['H03-01', 'switchAccount', '切换到其他 XBuilder 账号'],
    ['H04-01', 'choose', '默认资料与账号选项'],
    ['H05-01', 'profile', '自定义新账号信息'],
    ['H07-01', 'verify', '第三方账号验证'],
    ['H07-02', 'verify', '用户名密码验证', 'password'],
    ['H07-03', 'removeVerify', '移除登录方式前验证'],
    ['H08-01', 'link', '确认绑定'],
    ['H09-01', 'methods', '已有登录方式'],
    ['H10-01', 'addMethod', '选择第三方平台'],
    ['H11-01', 'removeMethod', '移除 GitHub 登录方式'],
    ['H13-01', 'consent', '确认授权']
  ]
  const captures = []
  for (const [key, scene, label, variant] of scenes) {
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(UIConfigProvider, null, { default: () => h(Prototype) }) })
    app.use(createI18n({ lang: 'zh' }))
    app.directive('radar', {})
    app.mount(host)
    await flush()
    findText(host, 'button', 'Demo 设置').click()
    await flush()
    const select = host.querySelector('select')
    select.value = scene
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
    if (variant === 'signedIn') {
      const accountSelect = [...host.querySelectorAll('select')].find((select) =>
        [...select.options].some((option) => option.textContent === '已登录 Jia')
      )
      accountSelect.value = 'jia'
      accountSelect.dispatchEvent(new Event('change', { bubbles: true }))
      await flush()
    }
    findText(host, 'button', 'Demo 设置').click()
    await flush()
    if (variant === 'password') {
      findText(host, 'button', scene === 'verify' ? '使用账号密码验证' : '使用账号密码登录').click()
      await flush()
    }
    if (variant === 'waiting') {
      findText(host, 'button', scene === 'verify' ? '使用微信验证' : '使用微信登录').click()
      await flush()
      findText(host, 'button', '取消本次验证').click()
      await flush()
    }
    const clone = host.firstElementChild.cloneNode(true)
    clone.querySelector('.prototype-page > .absolute')?.remove()
    const originalInputs = [...host.querySelectorAll('input')]
    for (const [index, element] of [...clone.querySelectorAll('input')].entries()) {
      const original = originalInputs[index]
      if (original == null) continue
      element.setAttribute('value', original.value)
      element.toggleAttribute('checked', original.checked)
    }
    clone.querySelectorAll('[data-radar],[aria-describedby]').forEach((element) => {
      element.removeAttribute('data-radar')
      element.removeAttribute('aria-describedby')
    })
    captures.push({ key, label, html: clone.outerHTML })
    app.unmount()
    host.remove()
    await flush()
  }
  return captures
}
