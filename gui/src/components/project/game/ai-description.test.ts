import { describe, it, expect, vi } from 'vitest'
import * as aigc from '@/apis/aigc'
import { Cancelled } from '@/utils/exception'
import { GameProject } from '@/models/game/project'
import { ensureAIDescription } from './ai-description'

describe('ensureAIDescription', () => {
  it.each(['files', 'description'])(
    'discards a generated description if the %s changed during generation',
    async (change) => {
      const project = new GameProject()
      project.stage.setCode('var player ai.Player')
      const generate = vi.spyOn(aigc, 'generateProjectDescription').mockImplementationOnce(async () => {
        if (change === 'files') project.stage.setCode('println "new code"')
        else project.setMetadata({ aiDescription: 'Imported', aiDescriptionHash: 'imported' })
        return 'Obsolete'
      })
      try {
        await expect(ensureAIDescription(project)).rejects.toBeInstanceOf(Cancelled)
        expect(project.metadata).toMatchObject(
          change === 'files'
            ? { aiDescription: null, aiDescriptionHash: null }
            : { aiDescription: 'Imported', aiDescriptionHash: 'imported' }
        )
      } finally {
        generate.mockRestore()
        project.dispose()
      }
    }
  )
})
