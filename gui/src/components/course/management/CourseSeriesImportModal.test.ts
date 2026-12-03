// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CourseSeriesDetail } from '@/stores/course-series'
import { makeProject } from '@/apis/project-test'
import { ProjectType } from '@/apis/project'
import { ActionException } from '@/utils/exception'
import { importCourseSeriesFile, readCourseSeriesFile, type SeriesArchive } from './course-series-file'
import CourseSeriesImportModal from './CourseSeriesImportModal.vue'

vi.mock('./course-series-file', () => ({ readCourseSeriesFile: vi.fn(), importCourseSeriesFile: vi.fn() }))
vi.mock('@/utils/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/i18n')>()),
  useI18n: () => ({ t: (message: { en: string }) => message.en })
}))
vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: 'alice' }) }))
vi.mock('@/utils/query', () => ({ useQueryCache: () => ({ invalidate: vi.fn() }) }))

function archive(): SeriesArchive {
  return {
    series: { kind: 'guided', title: 'New lessons', description: '', thumbnail: null },
    courses: [{ project: { metadata: { type: ProjectType.GuidedCourse }, files: {} } }],
    units: [{ title: 'Basics', courseCount: 1 }],
    projects: []
  }
}

function series(): CourseSeriesDetail {
  return {
    id: '1',
    owner: 'alice',
    kind: 'guided',
    title: 'Old series',
    description: '',
    order: 1,
    thumbnail: '',
    createdAt: '',
    updatedAt: '',
    courses: ['alice/old-course'],
    units: [],
    courseProjects: [
      {
        ...makeProject('old-course'),
        id: '10',
        owner: 'alice',
        name: 'old-course',
        displayName: 'Old course',
        type: ProjectType.GuidedCourse,
        thumbnail: '',
        createdAt: '',
        updatedAt: ''
      }
    ]
  }
}

async function open(target: CourseSeriesDetail | null) {
  const wrapper = mount(CourseSeriesImportModal, {
    props: { visible: true, file: new File([], 'test.xbcs.zip'), target, newSeriesOrder: 3 },
    global: {
      mocks: { $t: (message: { en: string }) => message.en },
      directives: { radar: {} },
      stubs: {
        UIModal: { name: 'UIModal', emits: ['update:visible'], template: '<div><slot /></div>' },
        UIButton: { template: '<button><slot /></button>' },
        UICheckbox: {
          props: ['checked'],
          emits: ['update:checked'],
          template:
            '<label><input type="checkbox" :checked="checked" @change="$emit(\'update:checked\', $event.target.checked)" /><slot /></label>'
        }
      }
    }
  })
  await flushPromises()
  return wrapper
}

describe('course series import confirmation', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(readCourseSeriesFile).mockResolvedValue(archive())
    vi.mocked(importCourseSeriesFile).mockResolvedValue({ series: series(), retainedProjects: [] })
  })

  it('previews the import as private drafts and allows cancellation before writing', async () => {
    const wrapper = await open(null)
    expect(wrapper.get('h2').text()).toBe('Import as a new course series')
    expect(wrapper.text()).toContain('New lessons')
    expect(wrapper.text()).toContain('1 course')
    expect(wrapper.text()).toContain('private drafts')
    expect(wrapper.get<HTMLInputElement>('input').element.checked).toBe(false)
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('cancelled')).toHaveLength(1)
    expect(importCourseSeriesFile).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('names the projects to be deleted and publishes all courses only when selected', async () => {
    const target = series()
    const wrapper = await open(target)
    expect(wrapper.get('h2').text()).toBe('Import into "Old series"')
    expect(wrapper.text()).toContain('alice/old-course')
    await wrapper.get('input').setValue(true)
    expect(wrapper.text()).toContain('will be public')
    const submit = wrapper.findAll('button').find((button) => button.text() === 'Replace series contents')!
    await Promise.all([submit.trigger('click'), submit.trigger('click')])
    expect(importCourseSeriesFile).toHaveBeenCalledTimes(1)
    expect(importCourseSeriesFile).toHaveBeenCalledWith(
      archive(),
      expect.objectContaining({ owner: 'alice', target, newSeriesOrder: 3, createReleases: true }),
      expect.any(AbortSignal)
    )
    wrapper.unmount()
  })

  it.each(['clean rollback', 'retained project'] as const)(
    'waits for cancellation to finish and reports the outcome of %s',
    async (outcome) => {
      let failImport!: (error: unknown) => void
      vi.mocked(importCourseSeriesFile).mockImplementation(async (_archive, options) => {
        options.onProgress?.({ step: 'upload', done: 1, total: 2 })
        return new Promise((_resolve, reject) => {
          failImport = reject
        })
      })
      const wrapper = await open(null)
      const submit = wrapper.findAll('button').find((button) => button.text() === 'Import')!
      await submit.trigger('click')
      expect(wrapper.get('ol').text()).toContain('1 / 2')
      const signal = vi.mocked(importCourseSeriesFile).mock.calls[0][2]!
      await wrapper.get('button').trigger('click')
      expect(signal.aborted).toBe(true)
      expect(wrapper.get('[role="status"]').text()).toContain('undoing what was written')
      expect(wrapper.get('button').element.disabled).toBe(true)
      expect(wrapper.emitted('cancelled')).toBeUndefined()
      if (outcome === 'clean rollback') {
        failImport(signal.reason)
        await flushPromises()
        expect(wrapper.get('[role="status"]').text()).toContain('what it wrote was undone')
        expect(wrapper.emitted('cancelled')).toBeUndefined()
        await wrapper.get('button').trigger('click')
        expect(wrapper.emitted('cancelled')).toHaveLength(1)
      } else {
        failImport(new ActionException(signal.reason, { en: 'Check alice/retained.', zh: '检查 alice/retained。' }))
        await flushPromises()
        expect(wrapper.get('[role="alert"]').text()).toContain('alice/retained')
        expect(wrapper.emitted('cancelled')).toBeUndefined()
        await wrapper.get('button').trigger('click')
        expect(wrapper.emitted('cancelled')).toHaveLength(1)
      }
      wrapper.unmount()
    }
  )

  it('prevents cancellation once the series write starts', async () => {
    let finish!: (value: Awaited<ReturnType<typeof importCourseSeriesFile>>) => void
    vi.mocked(importCourseSeriesFile).mockImplementation(async (_archive, options) => {
      options.onProgress?.({ step: 'commit' })
      return new Promise((resolve) => {
        finish = resolve
      })
    })
    const wrapper = await open(null)
    const submit = wrapper.findAll('button').find((button) => button.text() === 'Import')!
    await submit.trigger('click')
    expect(wrapper.get('[role="status"]').text()).toContain('the import can no longer be cancelled')
    expect(wrapper.get('button').element.disabled).toBe(true)
    wrapper.getComponent({ name: 'UIModal' }).vm.$emit('update:visible', false)
    expect(vi.mocked(importCourseSeriesFile).mock.calls[0][2]!.aborted).toBe(false)
    expect(wrapper.emitted('cancelled')).toBeUndefined()
    finish({ series: series(), retainedProjects: [] })
    await flushPromises()
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('resolved')).toEqual([[series()]])
    wrapper.unmount()
  })

  it('lists the retained projects and returns the successfully replaced series on Done', async () => {
    const target = series()
    const imported = { ...target, title: 'New lessons' }
    vi.mocked(importCourseSeriesFile).mockResolvedValue({ series: imported, retainedProjects: ['alice/old-course'] })
    const wrapper = await open(target)
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Replace series contents')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toContain('New lessons')
    expect(wrapper.get('[role="alert"]').text()).toContain('alice/old-course')
    const done = wrapper.get('button')
    expect(done.text()).toBe('Done')
    await done.trigger('click')
    expect(wrapper.emitted('resolved')).toEqual([[imported]])
    wrapper.unmount()
  })

  it('rejects replacing a series with an archive of a different kind before writing', async () => {
    const wrapper = await open({ ...series(), kind: 'playground' })
    expect(wrapper.get('[role="alert"]').text()).toContain('cannot replace')
    expect(wrapper.find('input').exists()).toBe(false)
    expect(importCourseSeriesFile).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
