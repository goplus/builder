import { flushPromises, mount } from '@vue/test-utils'
import { shallowRef } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { CourseSeriesDetail } from '@/apis/course-series'
import { ProjectType } from '@/apis/project'
import { cloudHelpers } from '@/models/common/cloud'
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
      expect(snapshot).toBeInstanceOf(PlaygroundCourseProject)
      expect((snapshot as PlaygroundCourseProject).courseCode).toBe(author.courseCode)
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
  it('previews the neighboring unit from its working project and returns to the original draft', async () => {
    const author = new PlaygroundCourseProject()
    const second = new PlaygroundCourseProject()
    const course = (id: string) => ({
      id,
      owner: 'alice',
      name: id,
      displayName: id,
      thumbnail: '',
      type: ProjectType.PlaygroundCourse as const,
      createdAt: '',
      updatedAt: ''
    })
    const courses = [course('first'), course('second')]
    const series: CourseSeriesDetail = {
      id: 'series',
      owner: 'alice',
      kind: 'playground',
      title: 'Series',
      description: '',
      thumbnail: '',
      order: 1,
      courseIDs: courses.map((item) => item.id),
      courses,
      units: courses.map((item) => ({ id: 'unit-' + item.id, title: item.displayName, courseIDs: [item.id] })),
      createdAt: '',
      updatedAt: ''
    }
    author.setMetadata({ id: 'first', name: 'first', owner: 'alice', displayName: 'First' })
    second.setMetadata({ id: 'second', name: 'second', owner: 'alice', displayName: 'Second' })
    const starter = createStarterCourseFiles({ 'assets/index.json': fromConfig('index.json', {}) })
    await Promise.all([author.loadFiles(starter), second.loadFiles(starter)])
    author.setCourseCode('showMessage "In-memory draft"')
    second.setCourseCode('showMessage "Saved working project"')
    second.setConfig({ inEditorPath: 'stage' })
    const load = vi
      .spyOn(cloudHelpers, 'load')
      .mockResolvedValue((await second.export()) as Awaited<ReturnType<typeof cloudHelpers.load>>)
    const currentPath = shallowRef<string[]>([])
    const router = {
      currentPath,
      push: vi.fn(async (path: string[]) => {
        currentPath.value = path
      })
    }
    const wrapper = mount(PlaygroundDraftPreview, {
      props: { project: author, series, router },
      global: {
        plugins: [createI18n({ lang: 'en' })],
        directives: { radar: {} },
        stubs: { CoursePlayground: true, UIButton: { template: '<button><slot /></button>' } }
      }
    })
    const jump = async (label: string) => {
      await wrapper
        .findAll('button')
        .find((button) => button.text() === label)!
        .trigger('click')
      await flushPromises()
    }
    const preview = wrapper.getComponent(CoursePlayground).props('projectQueryRet')
    try {
      await flushPromises()
      expect(load).not.toHaveBeenCalled()
      const initial = preview.data.value as PlaygroundCourseProject
      initial.project.stage.setCode('println "Practice"')
      await jump('Next course')
      expect(load).toHaveBeenCalledWith('alice', 'second', false, expect.any(AbortSignal))
      expect((preview.data.value as PlaygroundCourseProject).courseCode).toBe(second.courseCode)
      expect(currentPath.value).toEqual(['stage'])
      expect(initial.isDisposed).toBe(true)
      await jump('Previous course')
      expect((preview.data.value as PlaygroundCourseProject).courseCode).toBe(author.courseCode)
      expect(preview.data.value!.project.stage.code).toBe(author.project.stage.code)
      expect(currentPath.value).toEqual([])
      expect(load).toHaveBeenCalledTimes(1)
    } finally {
      wrapper.unmount()
      author.dispose()
      second.dispose()
      load.mockRestore()
    }
  })
})
