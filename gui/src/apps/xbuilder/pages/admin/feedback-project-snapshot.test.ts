import { describe, expect, it, vi } from 'vitest'
import { setupPageTests, mountPages, makeFeedback, signIn } from '@/apps/xbuilder/pages/test'
import { ReadinessProvider } from '@/utils/readiness'
import { stringifyDataUrl } from '@/utils/universal-url'
import * as feedbackAdminApis from '@/apis/admin/feedback'
import * as projectApis from '@/apis/project'
import { localHelpers } from '@/models/common/local'
import { UIError } from '@/components/ui'
import LessonContextProvider from '@/components/editor/common/EditorContextProvider.vue'
import EditorContextProvider from '@/components/editor/game/EditorContextProvider.vue'

const snapshotUrl = 'kodo://test/files/project-snapshot.json'
const snapshotWebUrl = 'https://assets.test/files/project-snapshot.json'
const snapshotCode = 'onStart => {\n\tprintln "from snapshot"\n}\n'

function mockFeedbackWithSnapshot(projectSnapshotUrl: string) {
  vi.mocked(feedbackAdminApis.getFeedback).mockResolvedValue(
    makeFeedback({
      context: {
        source: 'profileMenu',
        page: { path: '/editor/alice/space', language: 'en' },
        projectSnapshotUrl
      }
    })
  )
}

function mockSnapshotDownload() {
  const fetchMock = vi.mocked(globalThis.fetch)
  const fetchOther = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (input, init) => {
    if (input === snapshotWebUrl)
      return new Response(JSON.stringify({ files: { 'main.spx': stringifyDataUrl('text/plain', snapshotCode) } }))
    return fetchOther(input, init)
  })
}

describe('admin feedback project snapshot', () => {
  setupPageTests()

  it.each([projectApis.ProjectType.GuidedLesson, projectApis.ProjectType.PlaygroundLesson])(
    'opens a %s snapshot without touching the cloud project or draft',
    async (type) => {
      await signIn({ canManageFeedback: true })
      mockFeedbackWithSnapshot(snapshotUrl)
      const files =
        type === projectApis.ProjectType.GuidedLesson
          ? {
              'index.json': stringifyDataUrl('application/json', JSON.stringify({ entrypoint: '/' })),
              'prompt.md': stringifyDataUrl('text/plain', 'Hi')
            }
          : {
              'index.json': stringifyDataUrl(
                'application/json',
                JSON.stringify({ project: { type: 'spx', root: 'project' }, inEditorPath: '', copilotContext: '' })
              ),
              'main_lesson.gox': stringifyDataUrl('text/plain', 'onStart => {}'),
              'project/assets/index.json': stringifyDataUrl('application/json', '{}')
            }
      const other = vi.mocked(fetch).getMockImplementation()!
      vi.mocked(fetch).mockImplementation(async (input, init) =>
        input === snapshotWebUrl ? new Response(JSON.stringify({ type, files })) : other(input, init)
      )
      const { wrapper } = await mountPages('/admin/feedback/1/project-snapshot')
      await vi.waitFor(
        () => expect(wrapper.getComponent(LessonContextProvider).props('context').project.type).toBe(type),
        { timeout: 4000 }
      )
      expect(wrapper.getComponent(LessonContextProvider).props('context').project.owner).toBeUndefined()
      expect(localHelpers.load).not.toHaveBeenCalled()
      expect(localHelpers.save).not.toHaveBeenCalled()
      expect(localHelpers.clear).not.toHaveBeenCalled()
      expect(projectApis.updateProject).not.toHaveBeenCalled()
    }
  )

  it('opens the project snapshot of the feedback and keeps edits local', async () => {
    await signIn({ canManageFeedback: true })
    mockFeedbackWithSnapshot(snapshotUrl)
    mockSnapshotDownload()

    const { wrapper, router } = await mountPages('/admin/feedback/1/project-snapshot')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Stage overview"]').exists()).toBe(true), { timeout: 4000 })

    expect(feedbackAdminApis.getFeedback).toHaveBeenCalledWith('1')
    const project = wrapper.getComponent(EditorContextProvider).props('context').project
    expect(project.stage.code).toBe(snapshotCode)
    expect(project.displayName).toBe('Project snapshot')

    project.stage.setCode('onStart => {}\n')
    const leaving = router.push('/')
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Project edits will not be saved if you leave now')
    )
    Array.from(document.body.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Keep editing')!
      .click()
    await leaving
    expect(router.currentRoute.value.path).toMatch(/^\/admin\/feedback\/1\/project-snapshot/)
    expect(localHelpers.load).not.toHaveBeenCalled()
    expect(localHelpers.save).not.toHaveBeenCalled()
    expect(projectApis.addProject).not.toHaveBeenCalled()
    expect(projectApis.updateProject).not.toHaveBeenCalled()
  })

  it('retries editor initialization without fetching the feedback snapshot again', async () => {
    await signIn({ canManageFeedback: true })
    mockFeedbackWithSnapshot(snapshotUrl)
    mockSnapshotDownload()
    const monaco = await import('@/components/xgo-code-editor/monaco')
    const load = vi.spyOn(monaco, 'loadMonaco').mockRejectedValueOnce(new Error('Monaco unavailable'))
    const { wrapper } = await mountPages('/admin/feedback/1/project-snapshot')
    await vi.waitFor(() => expect(wrapper.getComponent(UIError).text()).toContain('Failed to load code editor'))
    const placeholder = wrapper.findAll('nav').find((nav) => nav.element.closest('[inert]') == null)!
    expect(placeholder.find('a[href="/"]').exists()).toBe(true)
    expect(wrapper.get('nav:has(+ main)').element.closest('[inert]')).not.toBeNull()
    await wrapper.getComponent(UIError).get('button').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('nav:has(+ main)').element.closest('[inert]')).toBeNull())
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Stage overview"]').exists()).toBe(true))
    expect(load).toHaveBeenCalledTimes(2)
    expect(feedbackAdminApis.getFeedback).toHaveBeenCalledOnce()
  })

  it('does not load a snapshot that is not a Kodo URL', async () => {
    await signIn({ canManageFeedback: true })
    const url = 'https://example.com/project-snapshot.json'
    mockFeedbackWithSnapshot(url)

    const { wrapper } = await mountPages('/admin/feedback/1/project-snapshot')

    await vi.waitFor(() => expect(wrapper.text()).toContain('No project snapshot is available for this feedback'))
    expect(wrapper.getComponent(ReadinessProvider).props('scope').ready.value).toBe(true)
    expect(globalThis.fetch).not.toHaveBeenCalledWith(url, expect.anything())
  })
})
