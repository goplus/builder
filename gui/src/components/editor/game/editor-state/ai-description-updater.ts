import { toValue, watch, type WatchSource } from 'vue'
import { debounce } from 'lodash'
import { toText, type File, type Files } from '@/models/common/file'
import { join } from '@/utils/path'
import { getStringLengthInCodePoints, unicodeSafeSlice } from '@/utils/utils'
import { promiseForSignal } from '@/utils/disposable'
import { Cancelled, capture, DefaultException } from '@/utils/exception'
import { projectConfigFilePath, type GameProject } from '@/models/game/project'
import { hashFiles } from '@/models/common/hash'
import { generateProjectDescription } from '@/apis/aigc'
import { getSpxProjectKnowledge } from '@/utils/spx'
import type Mutex from '@/utils/mutex'
import type { IAutoUpdater, AutoUpdateContext } from '../../common/editing'

/** Fill missing descriptions in any editing mode. Only publishing requests a freshness check. */
export class AIDescriptionUpdater implements IAutoUpdater {
  private signal?: AbortSignal
  private pending: Promise<void> | null = null
  private schedule = debounce(() => {
    void this.flush().catch((error) => capture(error, 'Failed to prepare AI description'))
  }, 1500)

  constructor(
    private project: GameProject,
    private mutex: Mutex,
    private isOnline: WatchSource<boolean>
  ) {}

  update({ signal }: AutoUpdateContext) {
    this.pending = null
    this.signal = signal
    if (this.project.aiDescription || !this.project.usesAIInteraction()) return
    const stop = watch(
      this.isOnline,
      (online) => {
        if (online) this.schedule()
        else this.schedule.cancel()
      },
      { immediate: true }
    )
    signal.addEventListener(
      'abort',
      () => {
        stop()
        this.schedule.cancel()
      },
      { once: true }
    )
  }

  flush() {
    return this.ensure()
  }

  /** Running requires a description. Publishing also checks the hash of an existing one. */
  async ensure(refresh = false) {
    this.schedule.cancel()
    const signal = this.signal
    if (!signal) throw new Cancelled('Updater has not started')
    signal.throwIfAborted()
    while (this.pending) {
      await this.pending
      signal.throwIfAborted()
      if (!refresh) return
    }
    const task = Promise.race([this.generate(refresh, signal), promiseForSignal(signal)])
    this.pending = task
    try {
      await task
    } finally {
      if (this.pending === task) this.pending = null
    }
  }

  private async generate(refresh: boolean, signal: AbortSignal) {
    const { project, mutex } = this
    const input = await mutex.runExclusive(() => {
      signal.throwIfAborted()
      if (!project.usesAIInteraction() || (project.aiDescription && !refresh)) return null
      if (!toValue(this.isOnline))
        throw new DefaultException({
          en: 'An internet connection is required to generate the AI description',
          zh: '生成 AI 描述需要联网'
        })
      const { displayName, description, instructions, aiDescription, aiDescriptionHash } = project
      return {
        files: project.exportGame().files,
        sprites: project.sprites.map((sprite) => sprite.name),
        displayName,
        description,
        instructions,
        aiDescription,
        aiDescriptionHash
      }
    })
    if (!input) return

    // A later edit aborts this round. Other updaters can change the exported files
    // (e.g. image dimensions) without invalidating this generation.
    const checkCurrent = () => {
      signal.throwIfAborted()
      if (
        project.displayName !== input.displayName ||
        project.description !== input.description ||
        project.instructions !== input.instructions ||
        project.aiDescription !== input.aiDescription ||
        project.aiDescriptionHash !== input.aiDescriptionHash
      )
        throw new Cancelled('Game changed while generating its AI description')
    }

    // Hash only playable files. Pending asset generation is editor state.
    const hash = await hashFiles(input.files, signal)
    checkCurrent()
    if (input.aiDescription && input.aiDescriptionHash === hash) return
    const content = await serializeForAI(input)
    checkCurrent()
    const description = await generateProjectDescription(content, getSpxProjectKnowledge(), signal)
    await mutex.runExclusive(() => {
      checkCurrent()
      project.setAIDescription(description, hash)
    })
  }
}

const aiDescriptionMaxContentLength = 150_000 // Keep in sync with maxContentLength in spx-backend/internal/controller/aidescription.go
const aiDescriptionTruncationNotice = '\n[TRUNCATED]\n'
const aiDescriptionTruncationNoticeLength = getStringLengthInCodePoints(aiDescriptionTruncationNotice)
const mainFileMaxLength = 60_000
const spriteFileMaxLength = 20_000
const projectConfigMaxLength = 15_000
const spriteConfigMaxLength = 5_000

type AIDescriptionInput = {
  files: Files
  sprites: string[]
  displayName: string
  description: string
  instructions: string
}

async function serializeForAI(project: AIDescriptionInput) {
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
    const spriteFile = files[`${sprite}.spx`]
    if (spriteFile != null) {
      await appendSection(`File: ${sprite}.spx`, spriteFile, spriteFileMaxLength)
    }
  }

  const projectConfig = files[projectConfigFilePath]
  if (projectConfig != null) {
    await appendSection('Project Config (assets/index.json)', projectConfig, projectConfigMaxLength)
  }

  for (const sprite of project.sprites) {
    const spriteConfigPath = join('assets', 'sprites', sprite, 'index.json')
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
