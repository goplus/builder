import { describe, expect, it } from 'vitest'
import { fromText } from '@/models/common/file'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { Sprite } from '@/models/game/sprite'
import { Stage } from '@/models/game/stage'
import { composeImageEditInstruction, ImageEdit, type ImageEditComment } from './image-edit'

function makeImg(name: string) {
  return fromText(name, '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>')
}

describe('composeImageEditInstruction', () => {
  it('returns the trimmed instruction when there are no local comments', () => {
    expect(composeImageEditInstruction('  Make the hat blue  ', [])).toBe('Make the hat blue')
    expect(composeImageEditInstruction('   ', [])).toBe('')
  })

  it('appends 0-999 point coordinates when local comments are provided', () => {
    const comments: ImageEditComment[] = [
      { id: 'c1', x: 0, y: 1, content: 'Add a bow' },
      { id: 'c2', x: 0.5, y: 0.25, content: 'Change to gold' }
    ]
    const result = composeImageEditInstruction('  Keep art style  ', comments)
    expect(result).toBe(
      [
        'Keep art style',
        'Apply the following local edits to the reference image. Coordinates use a 0–999 scale: origin at the top-left, x increases rightward, y increases downward.',
        '<point>0 999</point>: Add a bow',
        '<point>500 250</point>: Change to gold',
        'Each coordinate identifies only the part containing that point. Preserve everything else. Do not draw markers, labels, or coordinates.'
      ].join('\n')
    )
  })

  it('omits empty main instruction when only local comments are provided', () => {
    const result = composeImageEditInstruction('   ', [{ id: 'c1', x: 0.2, y: 0.4, content: 'Remove shadow' }])
    expect(result.startsWith('Apply the following local edits')).toBe(true)
    expect(result).toContain('<point>200 400</point>: Remove shadow')
  })
})

describe('ImageEdit', () => {
  it('navigates between Original (-1) and generated versions', () => {
    const edit = new ImageEdit('costume-1')
    expect(edit.versionIndex).toBe(-1)
    expect(edit.currentVersion).toBeNull()
    expect(edit.currentTaskId).toBeNull()
    expect(edit.canGoPrevious).toBe(false)
    expect(edit.canGoNext).toBe(false)

    edit.pushVersion({ taskId: 'task-1', instruction: 'Turn red', comments: [] })
    expect(edit.versionIndex).toBe(0)
    expect(edit.currentTaskId).toBe('task-1')
    expect(edit.canGoPrevious).toBe(true)
    expect(edit.canGoNext).toBe(false)

    edit.pushVersion({ taskId: 'task-2', instruction: 'Add hat', comments: [] })
    expect(edit.versionIndex).toBe(1)
    expect(edit.currentTaskId).toBe('task-2')
    expect(edit.canGoPrevious).toBe(true)
    expect(edit.canGoNext).toBe(false)

    expect(edit.previousVersion()).toBe(true)
    expect(edit.versionIndex).toBe(0)
    expect(edit.currentTaskId).toBe('task-1')
    expect(edit.canGoPrevious).toBe(true)
    expect(edit.canGoNext).toBe(true)

    expect(edit.previousVersion()).toBe(true)
    expect(edit.versionIndex).toBe(-1)
    expect(edit.currentVersion).toBeNull()
    expect(edit.currentTaskId).toBeNull()
    expect(edit.canGoPrevious).toBe(false)
    expect(edit.canGoNext).toBe(true)

    expect(edit.previousVersion()).toBe(false)
    expect(edit.nextVersion()).toBe(true)
    expect(edit.versionIndex).toBe(0)
  })

  it('truncates redo branch when pushing from an earlier version or Original', () => {
    const edit = new ImageEdit('costume-1')
    edit.pushVersion({ taskId: 'task-1', instruction: 'v1', comments: [] })
    edit.pushVersion({ taskId: 'task-2', instruction: 'v2', comments: [] })
    edit.previousVersion() // now at index 0 (v1)

    edit.pushVersion({ taskId: 'task-3', instruction: 'v3', comments: [] })
    expect(edit.versions.map((v) => v.taskId)).toEqual(['task-1', 'task-3'])
    expect(edit.versionIndex).toBe(1)

    edit.previousVersion()
    edit.previousVersion() // now at index -1 (Original)
    edit.pushVersion({ taskId: 'task-4', instruction: 'v4', comments: [] })
    expect(edit.versions.map((v) => v.taskId)).toEqual(['task-4'])
    expect(edit.versionIndex).toBe(0)
  })

  it('replaces the current version when replaceCurrent is true', () => {
    const edit = new ImageEdit('costume-1')
    edit.pushVersion({ taskId: 'task-1', instruction: 'v1', comments: [] })
    edit.pushVersion({ taskId: 'task-failed', instruction: 'v2', comments: [] })

    edit.pushVersion({ taskId: 'task-retry', instruction: 'v2 retry', comments: [] }, true)
    expect(edit.versions.map((v) => v.taskId)).toEqual(['task-1', 'task-retry'])
    expect(edit.versionIndex).toBe(1)
  })

  it('roundtrips through export and load starting at the latest version', () => {
    const edit = new ImageEdit('costume-1')
    edit.pushVersion({
      taskId: 'task-1',
      instruction: 'Add scarf',
      comments: [{ id: 'c1', x: 0.4, y: 0.6, content: 'Green scarf' }]
    })
    edit.pushVersion({ taskId: 'task-2', instruction: 'Make brighter', comments: [] })
    edit.previousVersion()

    const loaded = ImageEdit.load(edit.export())
    expect(loaded.targetId).toBe('costume-1')
    expect(loaded.versions).toEqual(edit.versions)
    // Transient viewed index resets to latest on reload.
    expect(loaded.versionIndex).toBe(1)
  })
})

describe('Sprite costumeEdits persistence and cleanup', () => {
  it('persists costume edits only when includeGens is true, ignores orphans, and clears on costume removal', async () => {
    const sprite = Sprite.create('Hero', '')
    const c1 = new Costume('idle', makeImg('idle.svg'))
    const c2 = new Costume('jump', makeImg('jump.svg'))
    sprite.addCostume(c1)
    sprite.addCostume(c2)

    const edit = new ImageEdit(c1.id)
    edit.pushVersion({ taskId: 'task-c1', instruction: 'Add cape', comments: [] })
    sprite.setCostumeEdit(edit)

    const withoutGens = sprite.export({ sounds: [], includeGens: false })
    expect(Object.keys(withoutGens).some((k) => k.includes('/gens/'))).toBe(false)

    const withGens = sprite.export({ sounds: [], includeGens: true })
    const loaded = await Sprite.load('Hero', withGens, { sounds: [] })
    expect(loaded).not.toBeNull()
    expect(loaded!.costumeEdits).toHaveLength(1)
    expect(loaded!.getCostumeEdit(c1.id)?.currentTaskId).toBe('task-c1')

    // Cloning does not carry over in-progress edit drafts.
    expect(sprite.clone().costumeEdits).toHaveLength(0)

    // Removing the target costume clears its edit draft.
    sprite.removeCostume(c1.id)
    expect(sprite.getCostumeEdit(c1.id)).toBeNull()
    expect(sprite.costumeEdits).toHaveLength(0)
  })
})

describe('Stage backdropEdits persistence and cleanup', () => {
  it('persists backdrop edits only when includeGens is true and clears on backdrop removal', async () => {
    const stage = new Stage('')
    const b1 = new Backdrop('forest', makeImg('forest.svg'))
    const b2 = new Backdrop('desert', makeImg('desert.svg'))
    stage.addBackdrop(b1)
    stage.addBackdrop(b2)

    const edit = new ImageEdit(b1.id)
    edit.pushVersion({ taskId: 'task-b1', instruction: 'Sunset sky', comments: [] })
    stage.setBackdropEdit(edit)

    const [, filesWithoutGens] = stage.export({ includeGens: false })
    expect(Object.keys(filesWithoutGens).some((k) => k.includes('backdrop-edits'))).toBe(false)

    const [rawConfig, filesWithGens] = stage.export({ includeGens: true })
    const loaded = await Stage.load(rawConfig, filesWithGens)
    expect(loaded.backdropEdits).toHaveLength(1)
    expect(loaded.getBackdropEdit(b1.id)?.currentTaskId).toBe('task-b1')

    stage.removeBackdrop(b1.id)
    expect(stage.getBackdropEdit(b1.id)).toBeNull()
    expect(stage.backdropEdits).toHaveLength(0)
  })
})
