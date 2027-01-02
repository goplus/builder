import { describe, it, expect, vi } from 'vitest'
import * as aigc from '@/apis/aigc'
import { Cancelled } from '@/utils/exception'
import { FS } from '@/models/common/fs'
import { GameProject } from '@/models/game/project'
import { hashFiles } from '@/models/common/hash'
import { CloudEditing } from '../../common/editing'
import { AIDescriptionUpdater } from './ai-description-updater'

function setup(project: GameProject) {
  const editing = new CloudEditing(project, () => true, {
    confirmDiscardOtherBackup: vi.fn(),
    confirmDiscardStaleBackup: vi.fn(),
    openProject: vi.fn()
  })
  editing.disposeOnSignal(project.getSignal())
  const updater = new AIDescriptionUpdater(project, editing.mutex, () => true)
  editing.registerUpdater(updater)
  editing.init()
  return { updater, editing }
}

describe('AIDescriptionUpdater', () => {
  it('shares on-demand generation in Playground and refreshes only changed playable files', async () => {
    const project = new GameProject(new FS())
    const { updater } = setup(project)
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockResolvedValue('Generated')
    try {
      project.stage.setCode('var player ai.Player')
      await Promise.all([updater.flush(), updater.ensure(), updater.ensure(true)])
      expect(generate).toHaveBeenCalledOnce()
      expect(project.aiDescription).toBe('Generated')
      expect(project.aiDescriptionHash).toBe(await hashFiles(project.exportGame().files))
      project.stage.setCode('var player ai.Player\nprintln "updated"')
      await updater.flush()
      expect(generate).toHaveBeenCalledOnce()
      await updater.ensure(true)
      expect(generate).toHaveBeenCalledTimes(2)
      const hash = project.aiDescriptionHash
      project.stage.setCode('println "no interaction"')
      await updater.ensure(true)
      expect(generate).toHaveBeenCalledTimes(2)
      expect(project.export().metadata).toMatchObject({ aiDescription: 'Generated', aiDescriptionHash: hash })
    } finally {
      generate.mockRestore()
      project.dispose()
    }
  })

  it.each(['files', 'description'])(
    'discards a generated description if the %s changed during generation',
    async (change) => {
      const project = new GameProject(new FS())
      project.stage.setCode('var player ai.Player')
      const { updater, editing } = setup(project)
      const generate = vi.spyOn(aigc, 'generateProjectDescription').mockImplementationOnce(async () => {
        await editing.history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => {
          if (change === 'files') project.stage.setCode('println "new code"')
          else project.setAIDescription('Imported', 'imported')
        })
        return 'Obsolete'
      })
      try {
        await expect(updater.flush()).rejects.toBeInstanceOf(Cancelled)
        expect(project.export().metadata).toMatchObject(
          change === 'files'
            ? { aiDescription: '', aiDescriptionHash: '' }
            : { aiDescription: 'Imported', aiDescriptionHash: 'imported' }
        )
      } finally {
        generate.mockRestore()
        project.dispose()
      }
    }
  )
})
