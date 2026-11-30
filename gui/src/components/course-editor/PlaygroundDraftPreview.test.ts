import { flushPromises, mount } from '@vue/test-utils'
import { shallowRef } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { fromConfig } from '@/models/common/file'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import CoursePlayground from '@/components/tutorials/playground/CoursePlayground.vue'
import { createStarterCourseFiles } from './starter'
import PlaygroundDraftPreview from './PlaygroundDraftPreview.vue'

vi.mock('@/components/copilot/context', () => ({
  useCopilot: () => ({ exportCurrentSession: () => null, active: false, endCurrentSession: vi.fn(), close: vi.fn() })
}))
vi.mock('@/components/ui', async (original) => ({
  ...(await original<typeof import('@/components/ui')>()),
  useModal: () => vi.fn(),
  useMessage: () => ({ error: vi.fn() })
}))

describe('standalone Playground preview', () => {
  it('runs an isolated copy of the current program and embedded game and discards practice edits on retry', async () => {
    const author = new PlaygroundCourseProject()
    author.setMetadata({ id: 'course', name: 'lesson', displayName: 'Lesson' })
    await author.loadFiles(createStarterCourseFiles({ 'assets/index.json': fromConfig('index.json', {}) }))
    author.setConfig({ inEditorPath: 'stage' })
    author.setCourseCode('showMessage "Unsaved instructions"')
    author.project.stage.setCode('println "Draft"')
    const currentPath = shallowRef<string[]>([])
    const router = {
      currentPath,
      push: vi.fn(async (path: string[]) => {
        currentPath.value = path
      })
    }
    const wrapper = mount(PlaygroundDraftPreview, {
      props: { project: author, router },
      global: {
        plugins: [createI18n({ lang: 'en' })],
        directives: { radar: {} },
        stubs: { CoursePlayground: true, UIButton: true }
      }
    })
    try {
      await flushPromises()
      const playground = wrapper.getComponent(CoursePlayground)
      const preview = playground.props('projectQueryRet')
      const snapshot = preview.data.value!
      expect(currentPath.value).toEqual(['stage'])
      expect(snapshot.mainCourse.code).toBe(author.courseCode)
      expect(snapshot.project.stage.code).toBe('println "Draft"')
      snapshot.project.stage.setCode('println "Practice"')
      expect(author.project.stage.code).toBe('println "Draft"')
      playground.vm.$emit('courseRestart')
      await flushPromises()
      expect(snapshot.isDisposed).toBe(true)
      expect(preview.data.value!.project.stage.code).toBe('println "Draft"')
    } finally {
      wrapper.unmount()
      author.dispose()
    }
  })
})
