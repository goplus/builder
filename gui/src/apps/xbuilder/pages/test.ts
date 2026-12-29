import { resolveObjectURL } from 'node:buffer'
import { defineComponent, h, onUnmounted } from 'vue'
import { createMemoryHistory, createRouter, type RouteRecordRaw } from 'vue-router'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { createRadar } from '@/utils/radar'
import { createSpotlight } from '@/utils/spotlight'
import { client } from '@/apis/common'
import { AssetType, type AssetData } from '@/apis/asset'
import { FeedbackStatus, type Feedback } from '@/apis/feedback'
import * as notificationApis from '@/apis/notification'
import { ProjectType, Visibility } from '@/apis/project'
import { makeProject as makeTestProject } from '@/apis/project-test'
import * as projectApis from '@/apis/project'
import * as releaseApis from '@/apis/project-release'
import * as userApis from '@/apis/user'
import type { UserCapabilities } from '@/apis/user'
import * as courseApis from '@/apis/course'
import type { Course } from '@/apis/course'
import { toText } from '@/models/common/file'
import * as cloud from '@/models/common/cloud/file'
import { LocalBackup } from '@/models/common/cloud/local-backup'
import { initSignedIn } from '@/stores/user'
import { initCloudStorage } from '@/stores/cloud'
import { provideProjectConfig } from '@/components/project/game/config'
import { provideCommunityConfig } from '@/components/community/config'
import { loadMonaco } from '@/components/xgo-code-editor/monaco'
import { initDayjs } from '@/setup/dayjs'
import App from '../App.vue'
import Editor from './project/editor.vue'
import OwnProjectEditor from './project/own-project-editor.vue'
import Project from './project/index.vue'
import Community from './community/index.vue'
import Home from './community/home.vue'
import Explore from './community/explore.vue'
import Search from './community/search.vue'
import Tutorials from './tutorials/index.vue'
import CoursePage from './tutorials/course.vue'
import ProjectStart from './project/start.vue'
import ProjectPlayground from './project/playground.vue'
import CourseManagement from './course-management/index.vue'
import CourseManagementCourse from './course-management/course.vue'
import User from './community/user/index.vue'
import UserOverview from './community/user/overview.vue'
import UserProjects from './community/user/projects.vue'
import UserLikes from './community/user/likes.vue'
import Admin from './admin/index.vue'
import AdminApps from './admin/apps.vue'
import AdminApp from './admin/app.vue'
import AdminOAuthClient from './admin/oauth-client.vue'
import AdminGrant from './admin/grant.vue'
import AdminUsers from './admin/users.vue'
import AdminAuditLogs from './admin/audit-logs.vue'
import AdminFeedbackList from './admin/feedback-list.vue'
import AdminFeedback from './admin/feedback.vue'
import AdminFeedbackProjectSnapshot from './admin/feedback-project-snapshot.vue'
import UserFollowers from './community/user/followers.vue'
import UserFollowing from './community/user/following.vue'

vi.mock('@lottiefiles/dotlottie-vue', () => ({
  DotLottieVue: { template: '<span />', methods: { getDotLottieInstance: () => null } }
}))
vi.mock('@/components/xgo-code-editor/ui/MonacoEditor.vue', () => ({
  default: { inheritAttrs: false, template: '<textarea aria-label="Editor content" />' }
}))
// Load the real UI config without the canvas-dependent app bootstrap.
vi.mock('@/setup', () => import('@/setup/i18n'))
vi.mock('@/apis/asset', { spy: true })
vi.mock('@/apis/project', { spy: true })
vi.mock('@/apis/user', { spy: true })
vi.mock('@/apis/project-release', { spy: true })
vi.mock('@/apis/course', { spy: true })
vi.mock('@/apis/copilot', { spy: true })
vi.mock('@/apis/admin/account', { spy: true })
vi.mock('@/apis/admin/audit', { spy: true })
vi.mock('@/apis/admin/feedback', { spy: true })
vi.mock('@/apis/feedback', { spy: true })
vi.mock('@/apis/notification', { spy: true })

enableAutoUnmount(afterEach)
initDayjs()
client.setBaseUrl('http://localhost/api')
cloud.cloudFileHelpers.setConfig({ baseUrl: 'https://assets.test', bucket: 'test' })
const fetchDataUrl = globalThis.fetch

export function makeProject(name: string) {
  return makeTestProject(name)
}

export function makeAsset(name: string, type: AssetType, files: AssetData['files']): AssetData {
  return {
    id: name,
    owner: 'alice',
    displayName: name,
    type,
    description: '',
    extraSettings: {},
    filesHash: name,
    visibility: Visibility.Public,
    files
  }
}

export function makeFeedback(overrides: Partial<Feedback> = {}): Feedback {
  return {
    id: '1',
    owner: 'alice',
    title: 'Sprite stops moving',
    description: 'After I renamed the sprite, it no longer moves.',
    status: FeedbackStatus.New,
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    ...overrides
  }
}

export async function signIn(capabilities: Partial<UserCapabilities> = {}, username = 'alice') {
  const user = await userApis.getUser(username)
  vi.mocked(userApis.getSignedInUser).mockResolvedValue({
    ...user,
    capabilities: {
      canManageAccount: false,
      canManageAuthorization: false,
      canManageAssets: false,
      canManageCourses: false,
      canManageFeedback: false,
      canUsePremiumLLM: false,
      ...capabilities
    }
  })
  localStorage.setItem(
    'builder-user',
    JSON.stringify({
      username,
      accessToken: 'test-token',
      accessTokenExpiresAt: Date.now() + 3_600_000,
      refreshToken: null
    })
  )
  window.dispatchEvent(new StorageEvent('storage', { key: 'builder-user' }))
}

export async function mountPages(path: string, { showTutorialsEntry = true } = {}) {
  const routes: RouteRecordRaw[] = [
    {
      path: '/',
      component: Community,
      children: [
        { path: '', component: Home },
        { path: 'explore', component: Explore },
        { path: 'project/:ownerInput/:nameInput', component: Project, props: true },
        { path: 'search', component: Search, meta: { isSearch: true } },
        {
          path: 'user/:nameInput',
          component: User,
          props: true,
          children: [
            { path: '', component: UserOverview, props: true },
            { path: 'projects', component: UserProjects, props: true },
            { path: 'likes', component: UserLikes, props: true },
            { path: 'followers', component: UserFollowers, props: true },
            { path: 'following', component: UserFollowing, props: true }
          ]
        }
      ]
    },
    { path: '/editor/:ownerNameInput/:projectNameInput/:inEditorPath*', component: Editor, props: true },
    { path: '/editor/:projectNameInput', component: OwnProjectEditor, props: true },
    { path: '/tutorials', component: Tutorials },
    {
      path: '/admin',
      component: Admin,
      children: [
        { path: 'users', component: AdminUsers },
        { path: 'apps', component: AdminApps },
        { path: 'apps/:appID', component: AdminApp, props: true },
        { path: 'apps/:appID/oauth-clients/:oauthClientID', component: AdminOAuthClient, props: true },
        { path: 'users/:userID/app-grants/:grantID', component: AdminGrant, props: true },
        { path: 'audit-logs', component: AdminAuditLogs },
        { path: 'feedback', component: AdminFeedbackList },
        { path: 'feedback/:feedbackID', component: AdminFeedback, props: true }
      ]
    },
    {
      path: '/course-management',
      component: CourseManagement,
      children: [{ path: ':courseIdInput', component: CourseManagementCourse, props: true }]
    },
    {
      path: '/admin/feedback/:feedbackID/project-snapshot/:inEditorPath*',
      component: AdminFeedbackProjectSnapshot,
      props: true
    },
    { path: '/tutorials/courses/:courseIdInput', component: CoursePage, props: true },
    { path: '/project/:ownerInput/:nameInput/start', component: ProjectStart, props: true },
    {
      path: '/project/:ownerInput/:nameInput/playground/:inPlaygroundPath*',
      component: ProjectPlayground,
      props: true
    },
    { path: '/:pathMatch(.*)*', component: { template: '<div>Destination</div>' } }
  ]
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  await router.isReady()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let signedIn!: ReturnType<typeof initSignedIn>
  const wrapper = mount(
    defineComponent({
      setup() {
        onUnmounted(() => queryClient.clear())
        return () => h(App)
      }
    }),
    {
      attachTo: document.body,
      global: {
        stubs: { 'v-stage': true, 'v-layer': true, 'v-rect': true, 'v-group': true },
        plugins: [
          router,
          createI18n({ lang: 'en' }),
          createRadar(),
          createSpotlight(),
          [VueQueryPlugin, { queryClient }],
          {
            install(app) {
              signedIn = initSignedIn(app, { oauthClientId: 'test-client' })
              initCloudStorage(app, signedIn)
              client.setTokenProvider(() => signedIn.ensureAccessToken())
            }
          },
          {
            install(app) {
              provideCommunityConfig(app, { showLicense: true, showTutorialsEntry })
              provideProjectConfig(app, { defaultFontPreferences: [] })
            }
          }
        ]
      }
    }
  )
  return { wrapper, router, signedIn }
}

export async function askCopilot(wrapper: VueWrapper, message: string) {
  await vi.waitFor(() => expect(wrapper.find('.copilot-trigger').exists()).toBe(true))
  await wrapper.get('.copilot-trigger').trigger('click')
  await vi.waitFor(() => expect(wrapper.find('.copilot-panel textarea').exists()).toBe(true))
  await wrapper.get('.copilot-panel textarea').setValue(message)
  await wrapper.get('.copilot-panel textarea').trigger('keypress', { key: 'Enter' })
}

export function findCopilotButton(wrapper: VueWrapper, text: string) {
  return wrapper.findAll<HTMLButtonElement>('.copilot-panel button').find((button) => button.text() === text)
}

export function mockProjectUploads() {
  vi.spyOn(cloud, 'saveFiles').mockImplementation(async (files) => {
    const storedFiles: Record<string, string> = {}
    for (const [path, file] of Object.entries(files)) {
      if (file == null || path.includes('assets/fonts/')) continue
      const url = `data:${file.type || 'application/octet-stream'},${encodeURIComponent(await toText(file))}`
      file.meta.universalUrl = url
      storedFiles[path] = url
    }
    return { fileCollection: storedFiles, fileCollectionHash: 'hash' }
  })
}

export function setupPageTests() {
  const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks')
  beforeAll(async () => {
    await loadMonaco('en')
  }, 30_000)
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    if (originalLocks != null) Object.defineProperty(navigator, 'locks', originalLocks)
    else Reflect.deleteProperty(navigator, 'locks')
  })
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: 'builder-user' }))
    vi.clearAllMocks()
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (_name: string, callback: () => Promise<void>) => {
          await Promise.resolve()
          return callback()
        }
      }
    })
    vi.spyOn(LocalBackup.prototype, 'load').mockResolvedValue(null)
    vi.spyOn(LocalBackup.prototype, 'save').mockResolvedValue()
    vi.spyOn(LocalBackup.prototype, 'updateRecord').mockResolvedValue()
    vi.spyOn(LocalBackup.prototype, 'clear').mockResolvedValue()
    class LanguageWorker extends EventTarget {
      postMessage(data: { type: string; message?: { id?: number; method: string; params?: { command?: string } } }) {
        if (data.type !== 'lsp' || data.message?.id == null) return
        const { id, method, params } = data.message
        const result =
          method === 'initialize'
            ? { capabilities: {} }
            : method === 'workspace/diagnostic'
              ? { items: [] }
              : params?.command === 'xgo.renameResources'
                ? { changes: {} }
                : []
        queueMicrotask(() =>
          this.dispatchEvent(
            new MessageEvent('message', { data: { type: 'lsp', message: { jsonrpc: '2.0', id, result } } })
          )
        )
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', LanguageWorker)
    vi.stubGlobal('scheduler', { postTask: async (callback: () => unknown) => callback() })
    // Keep the external WASM runner document on about:blank.
    vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(() => {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return {
        canvas: this,
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        quadraticCurveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        fill: vi.fn()
      } as unknown as CanvasRenderingContext2D
    })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (typeof input === 'string' && input.startsWith('data:')) return fetchDataUrl(input, init)
      if (typeof input === 'string' && input.startsWith('blob:')) {
        const blob = resolveObjectURL(input)
        if (blob != null) return new Response(await blob.arrayBuffer())
      }
      if (input === '/' && init?.method === 'HEAD') return new Response(null, { headers: { ETag: '"test-version"' } })
      throw new Error(`Unexpected request: ${input}`)
    })
    vi.mocked(userApis.getUser).mockResolvedValue({
      id: 'alice',
      username: 'alice',
      displayName: 'Alice',
      avatar: '',
      description: '',
      plan: 'free',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    })
    vi.mocked(projectApis.recordProjectView).mockResolvedValue()
    vi.mocked(projectApis.isLiking).mockResolvedValue(false)
    vi.mocked(projectApis.listSignedInUserProjects).mockResolvedValue({ data: [makeProject('My spaceship')], total: 1 })
    vi.mocked(projectApis.exploreProjects).mockImplementation(async ({ order }) => [makeProject(order)])
    vi.mocked(projectApis.getProject).mockImplementation(async (owner, name) => ({ ...makeProject(name), owner }))
    vi.mocked(releaseApis.listProjectReleases).mockResolvedValue({ data: [], total: 0 })
    vi.mocked(notificationApis.listNotifications).mockResolvedValue({ data: [], total: 0, nextPageToken: null })
    vi.mocked(projectApis.listUserPublicProjects).mockResolvedValue({ data: [makeProject('First flight')], total: 1 })
    vi.mocked(projectApis.listUserLikedProjects).mockResolvedValue({ data: [makeProject('Moon landing')], total: 1 })
    vi.mocked(projectApis.listProjects).mockResolvedValue({ data: [makeProject('Space game')], total: 1 })
    const course: Course = {
      id: 'space',
      owner: 'alice',
      kind: 'guided',
      title: 'Space adventures',
      description: 'Build your first space game',
      thumbnail: '',
      lessons: ['alice/project-first-flight', 'alice/project-landing'],
      units: [],
      order: 1,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    }
    vi.mocked(courseApis.listCourses).mockResolvedValue({ total: 1, data: [course] })
    vi.mocked(courseApis.getCourse).mockResolvedValue(course)
    vi.mocked(courseApis.listAllCourseLessons).mockResolvedValue([
      {
        ...makeProject('project-first-flight'),
        id: 'first-flight',
        displayName: 'First flight',
        type: ProjectType.GuidedLesson
      },
      { ...makeProject('project-landing'), id: 'landing', displayName: 'Landing', type: ProjectType.GuidedLesson }
    ])
  })
}
