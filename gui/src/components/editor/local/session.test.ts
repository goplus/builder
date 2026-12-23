import { onTestFinished, describe, expect, it, vi } from 'vitest'
import { fromText, toConfig, toText, type Files, type File } from '@/models/common/file'
import { GameProject } from '@/models/game/project'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { DirectorySession } from './session'
import { checkPath, same } from '@/models/common/localdir'
import { readPortableProject } from '@/models/common/portable-layout'

const file = (value: string) => fromText('file', value)
function fixture() {
  const disk: Files = {
    'builder-meta.json': file('{"type":"guided-lesson","owner":"other"}'),
    'index.json': file('{ "entrypoint": "/" }\n'),
    'prompt.md': file('original'),
    'README.md': file('initial')
  }
  const project = new GuidedLessonProject()
  onTestFinished(() => project.dispose())
  const storage = {
    observe: vi.fn(),
    requestWrite: vi.fn(),
    async read() {
      return { ...disk }
    },
    async check(path: string, expected?: File) {
      if (!(await same(disk[path], expected))) throw new Error('stale')
    },
    write: vi.fn(async (path: string, value?: File) => {
      if (value) disk[path] = value
      else delete disk[path]
    })
  }
  const signal = project.getSignal()
  const session = new DirectorySession('lesson', storage)
  return { disk, storage, project, session, start: () => session.start(project, GuidedLessonProject, signal) }
}

describe('local projects', () => {
  it('requires explicit type and rejects excluded paths', async () => {
    await expect(readPortableProject({})).rejects.toThrow()
    for (const path of ['.git/config', 'a/.env.test', '.env', '.DS_Store', 'a/../b', '/a'])
      expect(() => checkPath(path)).toThrow()
  })
  it('reads fresh files on retry and observes only for the loaded project lifetime', async () => {
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { disk, storage, project, start } = fixture()
    delete disk['prompt.md']
    await expect(start()).rejects.toThrow()
    expect(storage.observe).not.toHaveBeenCalled()
    disk['prompt.md'] = file('ready')
    await start()
    expect(project.prompt).toBe('ready')
    const [notify, signal] = storage.observe.mock.calls[0]
    window.dispatchEvent(new Event('pointerdown'))
    disk['prompt.md'] = file('during drag')
    notify()
    await vi.advanceTimersByTimeAsync(600)
    expect(project.prompt).toBe('ready')
    window.dispatchEvent(new Event('pointerup'))
    await vi.advanceTimersByTimeAsync(600)
    expect(project.prompt).toBe('during drag')
    disk['prompt.md'] = file('on focus')
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(600)
    expect(project.prompt).toBe('on focus')
    project.dispose()
    expect(signal.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps original files, prior history and supporting changes across a batch', async () => {
    const { disk, storage, project, session, start } = fixture()
    const history = await start()
    expect(project.owner).toBeUndefined()
    await session.sync()
    expect(storage.write).not.toHaveBeenCalled()
    await history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => project.setPrompt('mine'))
    await session.sync()
    expect(await toText(disk['prompt.md']!)).toBe('mine')
    disk['README.md'] = file('latest')
    await session.sync()
    expect(history.getUndoAction()?.name.en).toBe('Edit')
    disk['index.json'] = file('{"entrypoint":"/test"}')
    disk['prompt.md'] = file('agent')
    await session.sync()
    await session.sync()
    expect(session.status.synced).toBe(2)
    expect(project.prompt).toBe('agent')
    await history.undo()
    await session.sync()
    expect(await toConfig(disk['index.json']!)).toEqual({ entrypoint: '/' })
    expect(await toText(disk['prompt.md']!)).toBe('mine')
    expect(await toText(disk['README.md']!)).toBe('latest')
    expect(history.getUndoAction()?.name.en).toBe('Edit')
    await history.redo()
    await session.sync()
    expect(await toText(disk['prompt.md']!)).toBe('agent')
  })
  it('undoes metadata-only changes even when the model reuses its export', async () => {
    const { start, project, disk, session } = fixture()
    const history = await start()
    const before = project.metadata.displayName
    disk['builder-meta.json'] = file('{"type":"guided-lesson","displayName":"Updated"}')
    await session.sync()
    expect(project.metadata.displayName).toBe('Updated')
    await history.undo()
    expect(session.status.pending).toBe(true)
    await session.sync()
    expect(await toConfig(disk['builder-meta.json']!)).toMatchObject({ displayName: before, type: 'guided-lesson' })
    await history.redo()
    await session.sync()
    expect(project.metadata.displayName).toBe('Updated')
  })

  it('combines disjoint changes before saving and retries invalid versions', async () => {
    const { disk, project, session, start } = fixture()
    const history = await start()
    project.setPrompt('mine')
    disk['index.json'] = file('{')
    await expect(session.sync()).rejects.toThrow()
    expect(history.getUndoAction()).toBeNull()
    expect(project.prompt).toBe('mine')
    disk['index.json'] = file('{"entrypoint":"/agent"}')
    await session.sync()
    expect(project.entrypoint).toBe('/agent')
    expect(await toText(disk['prompt.md']!)).toBe('mine')
  })
  it('advances both versions when the same change arrives from both sides', async () => {
    const { disk, storage, project, session, start } = fixture()
    const history = await start()
    project.setPrompt('same')
    disk['prompt.md'] = file('same')
    await session.sync()
    expect(history.getUndoAction()).toBeNull()
    project.setPrompt('original')
    await session.sync()
    expect(await toText(disk['prompt.md']!)).toBe('original')
    expect(storage.write).toHaveBeenCalledOnce()
  })

  it('blocks the batch on conflicts and rechecks the decision', async () => {
    const { disk, project, session, storage, start } = fixture()
    await start()
    project.setPrompt('mine')
    project.setEntrypoint('/mine')
    delete disk['prompt.md']
    await expect(session.sync()).rejects.toThrow()
    expect(session.status.conflicts).toEqual(['prompt.md'])
    expect(storage.write).not.toHaveBeenCalled()
    disk['prompt.md'] = file('new')
    await expect(session.sync('editor')).rejects.toThrow()
    await session.sync('disk')
    expect(project.prompt).toBe('new')
    expect(project.entrypoint).toBe('/mine')
  })
  it('writes nothing if the second target changes after the scan but before preflight', async () => {
    const { storage, session, project, disk, start } = fixture()
    await start()
    project.setEntrypoint('/edit')
    project.setPrompt('mine')
    const read = storage.read
    vi.spyOn(storage, 'read').mockImplementationOnce(async () => {
      const scanned = await read()
      disk['prompt.md'] = file('agent')
      return scanned
    })
    await expect(session.sync()).rejects.toThrow('stale')
    expect(storage.write).not.toHaveBeenCalled()
    await expect(session.sync()).rejects.toThrow('Conflicting changes')
    expect(session.status.conflicts).toEqual(['prompt.md'])
  })

  it('stops before overwriting a target changed during an earlier write', async () => {
    const { storage, session, project, disk, start } = fixture()
    await start()
    project.setEntrypoint('/edit')
    project.setPrompt('mine')
    const write = storage.write.getMockImplementation()!
    storage.write.mockImplementationOnce(async (path, value) => {
      await write(path, value)
      disk['prompt.md'] = file('agent')
    })
    await expect(session.sync()).rejects.toThrow('stale')
    expect(storage.write.mock.calls.map(([path]) => path)).toEqual(['index.json'])
    expect(await toText(disk['prompt.md']!)).toBe('agent')
    await expect(session.sync()).rejects.toThrow('Conflicting changes')
  })

  it('reconciles partial saves and edits queued during writes', async () => {
    const { storage, session, project, disk, start } = fixture()
    await start()
    project.setEntrypoint('/edit')
    project.setPrompt('first')
    const write = storage.write.getMockImplementation()!
    storage.write.mockImplementationOnce(write).mockRejectedValueOnce(new Error('permission'))
    await expect(session.sync()).rejects.toThrow('permission')
    expect(session.status.pending).toBe(true)
    storage.write.mockImplementationOnce(async (path, entry) => {
      project.setPrompt('newer')
      await write(path, entry)
    })
    await session.sync()
    expect(await toText(disk['prompt.md']!)).toBe('newer')
    expect(session.status.pending).toBe(false)
  })
  it('syncs an external media replacement across undo and redo', async () => {
    const name = 'sound.mp3'
    const { disk, storage } = fixture()
    const project = new GameProject()
    onTestFinished(() => project.dispose())
    const sound = `assets/sounds/Bell/${name}`
    Object.assign(disk, {
      'builder-meta.json': file('{"type":"game"}'),
      'assets/index.json': file('{"fontPreferences":["default"]}'),
      'assets/sounds/Bell/index.json': file(JSON.stringify({ path: name })),
      [sound]: fromText(name, 'original media')
    })
    const session = new DirectorySession('game', storage)
    const history = await session.start(project, GameProject, project.getSignal())
    const save = vi.spyOn(project, 'export')
    disk[sound] = fromText(name, 'new media')
    await session.sync()
    expect(save).toHaveBeenCalledWith(project.getSignal(), { updateThumbnail: false, ensureAIDescription: false })
    expect(await toText(project.sounds[0].file)).toBe('new media')
    await history.undo()
    await session.sync()
    expect(await toText(disk[sound]!)).toBe('original media')
    await history.redo()
    await session.sync()
    expect(await toText(disk[sound]!)).toBe('new media')
  })

  it('cancels a queued undo if another action changes its target', async () => {
    const { start, project } = fixture()
    const history = await start()
    const action = { name: { en: 'Type', zh: '输入' } }
    await history.doAction(action, () => project.setPrompt('A'))
    await Promise.all([history.doAction(action, () => project.setPrompt('B')), history.undo()])
    expect(project.prompt).toBe('B')
  })

  it('keeps nested game metadata separate and shares the lesson lock', async () => {
    const project = new PlaygroundLessonProject()
    onTestFinished(() => project.dispose())
    const { storage, disk } = fixture()
    Object.assign(disk, {
      'builder-meta.json': file('{"type":"playground-lesson","displayName":"lesson"}'),
      'index.json': file('{"project":{"type":"spx","root":"exercise"},"inEditorPath":"","copilotContext":""}'),
      'main_lesson.gox': file('// test'),
      'exercise/builder-meta.json': file('{"type":"game","displayName":"game"}'),
      'exercise/assets/index.json': file('{}')
    })
    const session = new DirectorySession('local', storage)
    await session.start(project, PlaygroundLessonProject, project.getSignal())
    expect(project.metadata.displayName).toBe('lesson')
    expect(project.project.displayName).toBe('game')
    expect(project.mutex).toBe(project.project.mutex)
    project.setLessonCode('// edit')
    await session.sync()
    expect(storage.write.mock.calls.map(([path]) => path)).toEqual(['main_lesson.gox'])
    project.project.setDisplayName('changed game')
    await session.sync()
    expect(await toConfig(disk['exercise/builder-meta.json']!)).toMatchObject({
      type: 'game',
      displayName: 'changed game'
    })
    expect(await toConfig(disk['builder-meta.json']!)).toEqual({ type: 'playground-lesson', displayName: 'lesson' })
    disk['exercise/builder-meta.json'] = file('{"type":"game","displayName":"agent"}')
    await session.sync()
    expect(project.project.displayName).toBe('agent')
  })
})
