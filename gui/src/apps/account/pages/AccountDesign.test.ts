import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { UIConfigProvider } from '@/components/ui'
import { getUIConfig } from '@/setup/i18n'
import { createI18n } from '@/utils/i18n'
import { reviewGroups } from './account-review'
import { feedback } from './account-feedback'
import { sceneKeys } from './account-preview'
import AccountNavButton from '@/components/account/sign-in/AccountNavButton.vue'
import AccountAlert from '@/components/account/AccountAlert.vue'
import googleLogo from './google.svg'
import AccountDesign from './AccountDesign.vue'

enableAutoUnmount(afterEach)
afterEach(() => history.replaceState(null, '', '/'))

function openPreview(app = 'xbuilder', scene = 'login') {
  history.replaceState(null, '', `/account-preview.html?scene=${scene}&app=${app}&review=1`)
  const i18n = createI18n({ lang: 'zh' })
  const wrapper = mount(UIConfigProvider, {
    props: { config: getUIConfig(i18n) },
    global: { plugins: [i18n] },
    slots: { default: AccountDesign }
  })
  async function click(label: string) {
    const button = wrapper.findAll('button').find((b) => b.text() === label || b.attributes('aria-label') === label)
    expect(button, label).toBeDefined()
    await button!.trigger('click')
  }
  return { wrapper, click }
}

describe('Account web preview', () => {
  it('indexes every review preset once across all 14 reference groups', async () => {
    const items = reviewGroups.flatMap((group) => group.states)
    expect(reviewGroups).toHaveLength(14)
    expect(items.every((item) => item.scene)).toBe(true)
    expect(items.filter((item) => item.code !== 'Demo')).toHaveLength(130)
    expect(items.map((item) => item.scene).sort()).toEqual([...sceneKeys].sort())
    const { wrapper } = openPreview()
    await wrapper.findAll('footer select')[1].setValue('H05')
    await wrapper.findAll('footer select')[2].setValue('noAvatar')
    expect(wrapper.get('section').text()).toContain('默认头像')
    expect(wrapper.get('section h1 + p').find('img, svg').exists()).toBe(false)
  })

  it.each(['xbuilder', 'xcanvas'])('keeps the verification context in %s', async (app) => {
    const { wrapper, click } = openPreview(app, 'H02-01')
    await click('更多操作')
    expect(location.search).toContain('H02-07')
    await click('更多操作')
    await click('刷新状态')
    expect(wrapper.get('[role="status"]').text()).toContain('暂未收到验证结果')
    await click('刷新状态')
    await click('继续')
    expect(wrapper.get('h1').text()).toContain('创建或绑定账号')
    const other = openPreview(app, 'H02-06')
    await other.click('重新发起 Google 验证')
    await other.click('更多操作')
    expect(location.search).toContain('H02-13')
    expect(other.wrapper.get('section').text()).toContain('@alex_c')
    await other.click('更多操作')
    await other.click('刷新状态')
    expect(other.wrapper.get('section').text()).toContain('@alex_c')
  })

  it('requires fresh verification after a timeout or expired proof', async () => {
    const { wrapper, click } = openPreview('xbuilder', 'H02-12')
    await click('重新发起 GitHub 验证')
    await click('刷新状态')
    expect(wrapper.get('section').text()).toContain('确认解绑')
    await click('取消解绑')
    expect(wrapper.get('section').text()).toContain('Rowan')
    const expired = openPreview('xcanvas', 'H08-08')
    expect(expired.wrapper.get('section').text()).not.toContain('确认绑定 GitHub')
    await expired.click('重新验证')
    expect(expired.wrapper.get('section h1').text()).toBe('验证账号')
  })

  it('pages through linked accounts without losing other methods', async () => {
    const { wrapper, click } = openPreview('xbuilder', 'multi')
    await click('下一页')
    expect(wrapper.get('section').text()).toContain('Apple')
    await click('上一页')
    expect(wrapper.get('section').text()).toContain('Rowan')
  })

  it.each(['XBuilder', 'XCanvas'])('shows %s on entry and the account brand on consent', (name) => {
    const app = name.toLowerCase()
    const login = openPreview(app).wrapper
    expect(login.find('section button[aria-label="取消登录"]').exists()).toBe(false)
    expect(login.get('section h1').text()).toContain(name)
    expect(login.get('header').text()).not.toContain('XBuilder 账号')
    const consent = openPreview(app, 'consent').wrapper
    expect(consent.get('header').text()).toContain('XBuilder 账号')
    expect(consent.get('section h1').text()).toContain('登录 ' + name)
    expect(consent.get('section img').attributes('src')).toBe(login.get('section img').attributes('src'))
  })

  it.each(['xbuilder', 'xcanvas'])('matches the account branding across all %s review states', (app) => {
    for (const group of reviewGroups) {
      for (const { scene, code } of group.states) {
        const { wrapper } = openPreview(app, scene)
        const accountPage = group.code !== 'H01' || scene === 'local' || scene === 'H01-16'
        const label = code === 'Demo' ? scene : code
        expect(wrapper.get('header').text().includes('XBuilder 账号'), label).toBe(accountPage)
        expect(wrapper.find('header img').exists(), label).toBe(accountPage)
        expect(wrapper.find('main img[src*="illustration"]').exists(), label).toBe(app === 'xbuilder' && !accountPage)
        if (group.code === 'H07' && wrapper.findComponent(AccountAlert).exists()) {
          expect(wrapper.findAllComponents(AccountAlert), label).toHaveLength(1)
          expect(wrapper.get('section').text(), label).toMatch(/^验证账号/)
        }
        if (feedback[scene]) {
          expect(wrapper.getComponent(AccountAlert).text(), label).toBe(feedback[scene][0])
        }
        wrapper.unmount()
      }
    }
  })

  it.each(['xbuilder', 'xcanvas'])('uses shared password navigation and offline icon on %s', async (app) => {
    const { wrapper, click } = openPreview(app, 'offline')
    expect(wrapper.get('[data-icon-type="offline"]').classes()).toContain('text-grey-800')
    await click('重试')
    expect(wrapper.get('section').text()).toContain('创建新账号')
    const login = openPreview(app)
    expect(login.wrapper.getComponent(AccountNavButton).text()).toBe('使用密码登录')
    await login.click('使用密码登录')
    expect(login.wrapper.find('input[type="password"]').exists()).toBe(true)
    await login.click('返回')
    expect(login.wrapper.getComponent(AccountNavButton).text()).toBe('使用密码登录')
  })

  it.each(['xbuilder', 'xcanvas'])('uses info alerts for sign-in notices on %s', (app) => {
    for (const [scene, message] of Object.entries({
      'H01-04': '当前浏览器仅支持 GitHub、Google 和密码登录。',
      'H01-08': '已取消验证，请重新选择登录方式。',
      'H01-14': '已退出登录。',
      'H01-16': '登录进度已更新，请核对当前账号。'
    })) {
      const { wrapper } = openPreview(app, scene)
      const alert = wrapper.getComponent(AccountAlert)
      expect(alert.props('type')).toBe('info')
      expect(alert.text()).toBe(message)
    }
  })

  it.each(['xbuilder', 'xcanvas'])('uses shared alerts for verification, linking and consent on %s', (app) => {
    const cases = {
      info: ['interrupted', 'already', 'expanded'],
      error: ['H01-05', 'H05-07', 'H05-08', 'H07-07', 'H07-08', 'H07-09', 'H07-18', 'H07-20', 'occupied', 'H10-04'],
      success: ['linked', 'unlinked']
    }
    for (const [type, scenes] of Object.entries(cases)) {
      for (const scene of scenes) {
        const { wrapper } = openPreview(app, scene)
        const alert = wrapper.getComponent(AccountAlert)
        expect(alert.props('type'), scene).toBe(type)
        expect(alert.attributes('role'), scene).toBe(type === 'error' ? 'alert' : 'status')
      }
    }
  })

  it.each(['xbuilder', 'xcanvas'])('shows progress for %s with and without a session', async (app) => {
    const { wrapper, click } = openPreview(app, 'H01-16')
    expect(wrapper.get('section').text()).toContain('@lin_jia')
    await wrapper.findAll('footer select')[2].setValue('H01-16-guest')
    expect(wrapper.getComponent(AccountAlert).props('type')).toBe('info')
    expect(wrapper.get('section').text()).toContain('请重新选择登录方式')
    expect(wrapper.get('section').text()).not.toContain('@lin_jia')
    await click('使用密码登录')
    expect(wrapper.text()).not.toContain('登录进度已更新')
  })

  it('uses the direct sign-in card spacing for XCanvas app sign-in', () => {
    const card = (scene: string) => {
      const { wrapper } = openPreview('xcanvas', scene)
      const section = wrapper.get('section')
      return [section.element.parentElement!.className, section.classes(), section.html()]
    }
    expect(card('login')).toEqual(card('local'))
  })

  it.each(['xbuilder', 'xcanvas'])('keeps Google outlined and colorful when listed first in %s', (app) => {
    const { wrapper } = openPreview(app, 'H01-04')
    const google = wrapper.get('section ul button')
    expect(google.text()).toBe('使用 Google 登录')
    expect(google.classes()).toEqual(expect.arrayContaining(['bg-white', 'border-grey-500']))
    expect(google.get('img').attributes('src')).toBe(googleLogo)
  })

  it.each(['XBuilder', 'XCanvas'])('keeps the %s title on password sign-in', (name) => {
    for (const scene of ['password', 'badPassword', 'H01-09', 'H01-10', 'H01-12', 'H01-13']) {
      const { wrapper } = openPreview(name.toLowerCase(), scene)
      expect(wrapper.get('section h1').text(), scene).toBe(name)
      expect(wrapper.find('form input[placeholder="用户名"]').exists()).toBe(true)
      expect(wrapper.find('form input[placeholder="密码"]').exists()).toBe(true)
    }
  })

  it('keeps the account brand on direct sign-in and its password step', async () => {
    const { wrapper, click } = openPreview('xbuilder', 'local')
    expect(wrapper.get('header').text()).toContain('XBuilder 账号')
    expect(wrapper.get('header img').attributes('src')).toBeTruthy()
    expect(wrapper.find('main img[src*="illustration"]').exists()).toBe(false)
    await click('使用密码登录')
    expect(wrapper.get('header').text()).toContain('XBuilder 账号')
  })

  it('hides close and back on app home when choosing another account', async () => {
    const { wrapper, click } = openPreview('xbuilder', 'current')
    expect(wrapper.get('section').text()).toContain('林嘉')
    await click('使用其他账号')
    expect(wrapper.find('section button[aria-label="取消登录"]').exists()).toBe(false)
    expect(wrapper.get('section').text()).not.toContain('返回')
    await click('使用微信登录')
    expect(wrapper.get('section').text()).toContain('返回')
  })

  it.each(['xbuilder', 'xcanvas'])('separates account options and target selection for %s', async (app) => {
    const { wrapper, click } = openPreview(app, 'targetChoice')
    const card = () => wrapper.get('section').text()
    expect(wrapper.get('section h1').text()).toBe('要将 GitHub 绑定到哪个账号？')
    expect(wrapper.findAll('section h2').map((item) => item.text())).toEqual([
      '当前 XBuilder 账号',
      '待绑定的第三方账号'
    ])
    expect(card()).toContain(
      '绑定后，你可以使用这个 GitHub 账号登录 ' + (app === 'xbuilder' ? 'XBuilder' : 'XCanvas') + '。'
    )
    expect(card()).not.toContain('更多选项')
    expect(card()).toContain('林嘉@lin_jiaID: 10001')
    expect(card()).toContain('GitHubRowan')
    expect(card()).not.toContain('创建新账号')
    await click('返回账号选项')
    expect(card()).toContain('创建新账号')
    await click('绑定到已有账号')
    expect(card()).toContain('绑定到其他账号')
    await click('绑定到当前账号')
    expect(card()).toContain('验证账号')
    expect(card()).toContain('林嘉@lin_jia')
    const other = openPreview(app, 'targetChoice')
    await other.click('绑定到其他账号')
    expect(other.wrapper.get('section h1').text()).toBe('验证账号')
    expect(other.wrapper.get('section').text()).not.toContain('@lin_jia')
    const guest = openPreview(app, 'choose')
    await guest.click('绑定到已有账号')
    expect(guest.wrapper.get('section h1').text()).toBe('验证账号')
  })

  it.each(['link', 'resume'] as const)('separates the XBuilder and pending accounts in %s', (scene) => {
    const { wrapper } = openPreview('xbuilder', scene)
    const groups = wrapper.findAll('section section')
    expect(groups.map((group) => group.get('h2').text())).toEqual(['当前 XBuilder 账号', '待绑定的第三方账号'])
    expect(groups[0].text()).toContain('林嘉@lin_jiaID: 10001')
    expect(groups[1].text()).toContain('GitHubRowan')
    expect(groups[1].text()).not.toContain('绑定于')
    expect(groups[0].get('img').attributes('src')).not.toBe(groups[1].get('img').attributes('src'))
  })

  it('checks the selected identity instead of disabling a linked provider', async () => {
    const { wrapper, click } = openPreview('xbuilder', 'add')
    await click('绑定另一个 QQ 账号')
    expect(wrapper.get('header').text()).not.toContain('XBuilder 账号')
    expect(wrapper.get('section').text()).toContain('模拟第三方验证')
    expect(wrapper.get('section h1').text()).toBe('选择 QQ 账号')
    await click('Jiajia')
    expect(wrapper.get('section h1').text()).toBe('管理登录方式')
    expect(wrapper.get('h2 + [role="status"]').text()).toBe('QQ 账号 Jiajia 已绑定当前 XBuilder 账号，无需重复绑定。')
    await click('绑定第三方账号')
    await click('绑定另一个微信账号')
    expect(wrapper.get('section').text()).not.toContain('@lin_jia')
    await click('Alex Chen')
    expect(wrapper.get('header').text()).toContain('XBuilder 账号')
    expect(wrapper.get('section').text()).toContain('林嘉@lin_jia')
    expect(wrapper.get('section').text()).not.toContain('Alex Chen')
    expect(wrapper.get('[role="alert"]').text()).toBe('该微信账号已绑定其他 XBuilder 账号，请换一个。')
    await click('绑定另一个 QQ 账号')
    await click('小林2')
    expect(wrapper.get('section h1').text()).toBe('验证账号')
    expect(wrapper.get('section').text()).toContain('@lin_jia')
    expect(wrapper.get('section').text()).toContain('ID: 10001')
    expect(wrapper.get('option[value="verifyAdd"]').text()).toContain('H07-03')
  })

  it.each(['xbuilder', 'xcanvas'])('keeps all %s consent screens focused on authorization', (app) => {
    const group = reviewGroups.find((item) => item.code === 'H13')!
    for (const { scene } of group.states) {
      const { wrapper } = openPreview(app, scene)
      if (scene !== 'expanded') {
        expect(wrapper.get('h2').text()).toBe('允许 ' + (app === 'xcanvas' ? 'XCanvas' : 'XBuilder') + ' 访问以下信息')
        expect(wrapper.get('li').text()).toBe('你的 XBuilder 账号昵称和头像')
      }
      expect(wrapper.findAll('section button').map((button) => button.text())).toEqual(
        scene === 'expanded' ? ['允许访问', '拒绝访问'] : ['允许并登录', '暂不登录']
      )
      wrapper.unmount()
    }
  })

  it.each(['covered', 'H12-02'])('keeps %s focused on continuing or cancelling', (scene) => {
    const { wrapper } = openPreview('xbuilder', scene)
    expect(wrapper.findAll('section button').map((button) => button.text())).toEqual(['继续登录', '取消'])
  })

  it.each(['XBuilder', 'XCanvas'])(
    'lets users choose a method before switching accounts before %s consent',
    async (app) => {
      const { wrapper, click } = openPreview(app.toLowerCase(), 'current')
      await click('使用其他账号')
      expect(wrapper.get('section').text()).toContain('使用 QQ 登录')
      expect(wrapper.get('section').text()).toContain('使用密码登录')
      await click('使用微信登录')
      await click('Alex Chen')
      expect(wrapper.get('section').text()).toContain('@lin_jia')
      await click('切换到 @alex_c')
      expect(wrapper.get('section h1').text()).toContain('登录 ' + app)
      expect(wrapper.get('section').text()).toContain('@alex_c')
      expect(wrapper.get('section').text()).toContain('允许并登录')
    }
  )

  it.each(['XBuilder', 'XCanvas'])(
    'creates an account from an unlinked WeChat identity before authorizing %s',
    async (app) => {
      const { wrapper, click } = openPreview(app.toLowerCase())
      await click('使用微信登录')
      await click('小雨')
      expect(wrapper.get('section h1').text()).toBe('创建或绑定账号')
      expect(wrapper.get('section').text()).toContain('绑定到已有账号')
      await click('创建新账号')
      expect(wrapper.get<HTMLInputElement>('form input[type="text"]').element.value).toBe('小雨')
      await wrapper.get('form img').trigger('load')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.get('section h1').text()).toContain('登录 ' + app)
      expect(wrapper.get('section').text()).toContain('账号已创建')
      expect(wrapper.get('section').text()).not.toContain('切换账号')
      expect(wrapper.get('section').text()).toContain('允许并登录')
    }
  )

  it('returns to the simulated app immediately after approval', async () => {
    const { wrapper, click } = openPreview('xcanvas', 'consent')
    await click('允许并登录')
    expect(wrapper.get('section h1').text()).toBe('XCanvas')
    expect(wrapper.get('section').text()).toContain('@lin_jia')
    expect(wrapper.get('section').text()).not.toContain('登录成功')
  })

  it('supports the same review groups and states for XCanvas', async () => {
    const { wrapper, click } = openPreview('xcanvas')
    const selects = () => wrapper.findAll('footer select')
    for (const group of reviewGroups) expect(selects()[1].text()).toContain(group.code)
    expect(selects()[2].text()).toContain('从 XCanvas 登录')
    await click('English')
    expect(selects()[2].text()).toContain('Sign in from XCanvas')
    await selects()[1].setValue('H02')
    expect(wrapper.get('section h1 .ui-icon').classes()).toContain('size-5')
    await selects()[1].setValue('H13')
    expect(wrapper.get('section h1').text()).toContain('XCanvas')
    expect(selects()).toHaveLength(3)
  })

  it('keeps the review focused on web sign-in and account management', async () => {
    const { wrapper, click } = openPreview()
    const scenes = wrapper.findAll('option').map((o) => o.attributes('value'))
    expect(scenes).toContain('H09')
    expect(scenes).not.toContain('platforms')
    const methods = () => wrapper.findAll('section li button').map((b) => b.text())
    expect(methods()).toEqual(['使用微信登录', '使用 QQ 登录'])
    await click('English')
    expect(methods()).toEqual(['Google', 'GitHub', 'X'].map((name) => 'Sign in with ' + name))
    await click('Other sign-in options')
    expect(wrapper.get('section').text()).toContain('Sign in with Apple')
    expect(wrapper.findAll('section input')).toHaveLength(2)
    await click('简体中文')
    expect(wrapper.get('section').text()).not.toContain('Apple')
    await click('返回')
    await click('使用密码登录')
    await click('返回')
    expect(methods()).toEqual(['使用微信登录', '使用 QQ 登录'])
  })
})
