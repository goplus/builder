import { afterEach, describe, expect, it, vi } from 'vitest'
import { Backdrop } from '@/models/game/backdrop'
import { Sound } from '@/models/game/sound'
import { Sprite } from '@/models/game/sprite'
import { createDefaultProject } from './default-project'
import { projectTemplates } from './templates'

describe('createDefaultProject', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each(projectTemplates)('creates a project with the $id viewport', async ({ viewportSize }) => {
    vi.spyOn(Backdrop, 'create').mockImplementation(async (name, file) => new Backdrop(name, file))
    vi.spyOn(Sound, 'loadAll').mockResolvedValue([])
    vi.spyOn(Sprite, 'load').mockResolvedValue(new Sprite('Squirrel'))

    const project = await createDefaultProject('alice', 'game', [], viewportSize)
    expect(project.viewportSize).toEqual(viewportSize)
  })
})
