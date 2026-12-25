import { generateProjectDescription } from '@/apis/aigc'
import { toText, type File } from '@/models/common/file'
import { hashFiles } from '@/models/common/hash'
import { GameProject, isProjectUsingAIInteraction, projectConfigFilePath } from '@/models/game/project'
import Mutex from '@/utils/mutex'
import { Cancelled } from '@/utils/exception'
import { join } from '@/utils/path'
import { getSpxProjectKnowledge } from '@/utils/spx'
import { getStringLengthInCodePoints, unicodeSafeSlice } from '@/utils/utils'

const aiDescriptionMaxContentLength = 150_000 // Keep in sync with maxContentLength in spx-backend/internal/controller/aidescription.go
const aiDescriptionTruncationNotice = '\n[TRUNCATED]\n'
const aiDescriptionTruncationNoticeLength = getStringLengthInCodePoints(aiDescriptionTruncationNotice)
const mainFileMaxLength = 60_000
const spriteFileMaxLength = 20_000
const projectConfigMaxLength = 15_000
const spriteConfigMaxLength = 5_000

function generationInput(project: GameProject) {
  const { displayName, description, instructions, aiDescription, aiDescriptionHash } = project
  return {
    files: project.exportGameFiles(),
    sprites: project.sprites.map(({ name }) => ({ name })),
    displayName,
    description,
    instructions,
    aiDescription,
    aiDescriptionHash
  }
}

export async function ensureAIDescription(
  project: GameProject,
  checkForUpdate = false,
  signal?: AbortSignal,
  mutex = new Mutex()
) {
  const input = await mutex.runExclusive(() => {
    signal?.throwIfAborted()
    if (!(project instanceof GameProject) || !isProjectUsingAIInteraction(project)) return null
    if (project.aiDescription != null && !checkForUpdate) return project.aiDescription
    return generationInput(project)
  })
  if (input == null || typeof input === 'string') return input

  const checkCurrent = () => {
    signal?.throwIfAborted()
    if (
      project.exportGameFiles() !== input.files ||
      project.displayName !== input.displayName ||
      project.description !== input.description ||
      project.instructions !== input.instructions ||
      project.aiDescription !== input.aiDescription ||
      project.aiDescriptionHash !== input.aiDescriptionHash
    ) {
      throw new Cancelled('Game changed while generating its AI description')
    }
  }

  const hash = await hashFiles(input.files, signal)
  if (input.aiDescription != null && input.aiDescriptionHash === hash) {
    return mutex.runExclusive(() => {
      checkCurrent()
      return input.aiDescription
    })
  }
  try {
    const content = await serializeForAI(input)
    await mutex.runExclusive(checkCurrent)
    const description = await generateProjectDescription(content, getSpxProjectKnowledge(), signal)
    return await mutex.runExclusive(() => {
      checkCurrent()
      project.setMetadata({ aiDescription: description, aiDescriptionHash: hash })
      return description
    })
  } catch (e) {
    if (e instanceof Cancelled) throw e
    throw new Error(`failed to generate AI description: ${e instanceof Error ? e.message : String(e)}`)
  }
}

/** Serialize only the inputs captured together under the edit lock. */
async function serializeForAI(project: ReturnType<typeof generationInput>) {
  const { files } = project
  let remaining = aiDescriptionMaxContentLength
  let result = ''
  const skippedSections: string[] = []

  const appendKnownLength = (value: string, valueLength: number) => {
    if (remaining <= 0) return false
    if (valueLength === 0) return true
    const toWrite = Math.min(valueLength, remaining)
    result += unicodeSafeSlice(value, 0, toWrite)
    remaining -= toWrite
    return toWrite === valueLength
  }
  const append = (value: string) => appendKnownLength(value, getStringLengthInCodePoints(value))
  const appendLine = (line: string) => append(`${line}\n`)
  const appendBlankLine = () => append('\n')

  const appendBody = (body: string) => {
    const bodyLength = getStringLengthInCodePoints(body)
    if (bodyLength === 0) return true
    if (bodyLength <= remaining) {
      return appendKnownLength(body, bodyLength)
    }
    if (remaining < aiDescriptionTruncationNoticeLength) {
      return false
    }
    const allowedLength = remaining - aiDescriptionTruncationNoticeLength
    if (allowedLength > 0) {
      appendKnownLength(unicodeSafeSlice(body, 0, allowedLength), allowedLength)
    }
    appendKnownLength(aiDescriptionTruncationNotice, aiDescriptionTruncationNoticeLength)
    return false
  }

  const appendSection = async (title: string, file: File, maxBodyLength?: number) => {
    if (remaining <= 0) {
      skippedSections.push(title)
      return
    }

    const header = `=== ${title} ===`
    const headerLine = `${header}\n`
    const headerLength = getStringLengthInCodePoints(headerLine)
    if (remaining <= headerLength) {
      skippedSections.push(title)
      return
    }

    const body = await toText(file)
    const bodyLength = getStringLengthInCodePoints(body)
    let sectionBudget = remaining - headerLength
    if (maxBodyLength != null) sectionBudget = Math.min(sectionBudget, maxBodyLength)
    if (sectionBudget <= 0) {
      skippedSections.push(title)
      return
    }
    let bodyToAppend = body
    let bodyToAppendLength = bodyLength
    if (bodyLength > sectionBudget) {
      const sliceLength = sectionBudget - aiDescriptionTruncationNoticeLength
      if (sliceLength <= 0) {
        skippedSections.push(title)
        return
      }
      bodyToAppend = unicodeSafeSlice(body, 0, sliceLength) + aiDescriptionTruncationNotice
      bodyToAppendLength = sliceLength + aiDescriptionTruncationNoticeLength
    }

    appendKnownLength(headerLine, headerLength)
    appendKnownLength(bodyToAppend, bodyToAppendLength)
    if (remaining > 0) appendBlankLine()
  }

  const metadataLines: string[] = []
  if (project.displayName != null && project.displayName !== '') {
    metadataLines.push(`Game: ${project.displayName}`)
  }
  if (project.description != null && project.description !== '') {
    metadataLines.push(`Description: ${project.description}`)
  }
  if (project.instructions != null && project.instructions !== '') {
    metadataLines.push(`Instructions: ${project.instructions}`)
  }
  if (metadataLines.length > 0) {
    appendBody(`${metadataLines.join('\n')}\n`)
    if (remaining > 0) appendBlankLine()
  }

  const mainSpxFile = files['main.spx']
  if (mainSpxFile != null) {
    await appendSection('File: main.spx', mainSpxFile, mainFileMaxLength)
  }

  for (const sprite of project.sprites) {
    const spriteFile = files[`${sprite.name}.spx`]
    if (spriteFile != null) {
      await appendSection(`File: ${sprite.name}.spx`, spriteFile, spriteFileMaxLength)
    }
  }

  const projectConfig = files[projectConfigFilePath]
  if (projectConfig != null) {
    await appendSection('Project Config (assets/index.json)', projectConfig, projectConfigMaxLength)
  }

  for (const sprite of project.sprites) {
    const spriteConfigPath = join('assets', 'sprites', sprite.name, 'index.json')
    const spriteConfig = files[spriteConfigPath]
    if (spriteConfig != null) {
      await appendSection(`Sprite Config: ${spriteConfigPath}`, spriteConfig, spriteConfigMaxLength)
    }
  }

  if (skippedSections.length > 0 && remaining > 0) {
    const header = '=== Skipped Sections ==='
    if (remaining > getStringLengthInCodePoints(`${header}\n`)) {
      appendLine(header)
      for (const name of skippedSections) {
        if (remaining <= 0) break
        appendLine(name)
      }
    }
  }

  return result
}
