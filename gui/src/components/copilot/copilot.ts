import type { ZodObject, ZodTypeAny } from 'zod'
import { zodToJsonSchema, type JsonSchema7Type } from 'zod-to-json-schema'
import { debounce, throttle, uniq } from 'lodash'
import { shallowRef, ref, shallowReactive, type Component, watch } from 'vue'
import { localStorageRef } from '@/utils/utils'
import type { Position, Range } from '@/components/xgo-code-editor/common'
import type { LocaleMessage } from '@/utils/i18n'
import { mergeSignals, type Disposer } from '@/utils/disposable'
import Emitter from '@/utils/emitter'
import { ActionException, Cancelled, capture } from '@/utils/exception'
import * as apis from '@/apis/copilot'
import { wrapSkillContent } from './skills/content'
import { createLoadSkillResourceTool, createLoadSkillTool } from './skills/tools'
import type { SkillManifestItem, SkillRegistry } from './skills/types'
import { accumulateToolCallDelta, finalizeToolCalls, type ToolCallDraft } from './tool-call'
import { ToolExecutor, type ToolExecution } from './tool-executor'
import dayjs from 'dayjs'
import { ApiException } from '@/apis/common/exception'

/** Message with text content. */
export type TextMessage = {
  type: 'text'
  role: 'user' | 'copilot'
  content: string
}

export type UserTextMessage = TextMessage & {
  role: 'user'
}

/**
 * Message for user events.
 * For example, the user opened a project, or the user ran a project, etc.
 */
export type UserEventMessage = {
  type: 'event'
  role: 'user'
  /**
   * Name of the event, for display purpose.
   * The name should be localized, e.g. { en: 'Project Runner Exit with 0', zh: '项目运行正常退出' }
   */
  name: LocaleMessage
  /** Detailed description of the event, for prompt purpose. */
  detail: string
}

export type UserMessage = UserTextMessage | UserEventMessage

export type CopilotMessage = {
  role: 'copilot'
  /** Text content of the message. Not present if the message only contains tool calls. */
  content?: string
  /** Tool calls included in the message. */
  toolCalls?: apis.ToolCallInfo[]
}

export type ToolMessage = {
  role: 'tool'
  callId: string
  execution: ToolExecution
}

export type Message = UserMessage | CopilotMessage | ToolMessage

type ContextMessageOptions = {
  toolsCustomElementsEnabled?: boolean
  extraContext?: string
}

const oneShotRequestContext = `# Automated request

The message after this context is a one-off automated request, not written by the user. The current topic may say who sends such requests. Do what it asks, in the form it asks for. Your answer goes back to the sender, not to the user.`

function getToolExecutionText(execution: ToolExecution): string {
  switch (execution.state) {
    case 'executing':
      return 'Executing tool...'
    case 'completed': {
      if (typeof execution.result === 'string') return execution.result
      const serializedResult = JSON.stringify(execution.result)
      return serializedResult == null ? 'null' : serializedResult
    }
    case 'failed':
      return `Tool execution failed: ${execution.error}`
  }
}

function toMessageContent(text: string): apis.MessageContent {
  return { type: 'text', text }
}

function getUserMessageText(message: UserMessage): string {
  switch (message.type) {
    case 'text':
      return message.content
    case 'event':
      return `<event>${message.detail}</event>`
  }
}

export function toApiMessage(m: Message): apis.Message {
  switch (m.role) {
    case 'user':
      return {
        role: m.role,
        content: toMessageContent(getUserMessageText(m))
      }
    case 'copilot': {
      return {
        role: 'copilot',
        content: m.content != null ? toMessageContent(m.content) : undefined,
        toolCalls: m.toolCalls
      }
    }
    case 'tool':
      return {
        role: 'tool',
        toolCallId: m.callId,
        content: toMessageContent(getToolExecutionText(m.execution))
      }
  }
}

export type Topic = {
  /** Name of the topic, for display purpose. */
  title: LocaleMessage
  /**
   * Description of the topic. Sample:
   * * "Now you are about to help the user to fix a bug in the code."
   * * "Now you will help the user to finish learning a course. The course is about ..."
   */
  description: string
  /** Whether the copilot should react to user events under the topic */
  reactToEvents: boolean
  /** Whether the session can be ended by the user, defaults to `true` */
  endable?: boolean
  /** Whether code-block Copy/Insert and code-change Apply helpers are enabled, defaults to `true`. */
  codeHelperEnabled?: boolean
}

export enum RoundState {
  /** The round is initialized, while not sent to copilot yet. */
  Initialized = 'initialized',
  /** The round is loading, waiting for copilot response. */
  Loading = 'loading',
  /** The round is in progress, partial copilot response is available. */
  InProgress = 'in-progress',
  /** The round has completed successfully */
  Completed = 'completed',
  /** The round was cancelled by the user */
  Cancelled = 'cancelled',
  /** The round failed due to an error */
  Failed = 'failed'
}

export interface IMessageEventGenerator {
  generateCopilotMessage: typeof apis.generateCopilotMessage
}

export type JSONSchema = JsonSchema7Type

export type CopilotRound = {
  userMessage: string
  resultMessages: string[]
}

// NOTE: Keep backward compatibility of `RoundExported` to avoid errors when loading old sessions.
type RoundExported = {
  userMessage: UserMessage
  resultMessages: Array<CopilotMessage | ToolMessage>
  inProgressCopilotMessageContent: string | null
  error: LocaleMessage | null
  state: RoundState
  updatedAt?: number | null
  apiExceptionCode?: number | null
  apiExceptionMeta?: unknown | null
}

export interface CodeOperations {
  signal: AbortSignal
  readonly canInsert: boolean
  insert(code: string): Promise<void>
  bind(): BoundCodeOperations
}

export interface BoundCodeOperations {
  readonly writable: boolean
  open(file: string, position: Position | Range): void
  change(file: string, line: number, count: number): { original: string; apply(code: string): Promise<void> } | null
}

export class Round {
  // Never serialized. A restored message cannot act on a newly opened project.
  readonly code = shallowRef<BoundCodeOperations | null>(null)

  resultMessages: Array<CopilotMessage | ToolMessage> = shallowReactive([])
  private inProgressCopilotMessageContentRef = ref<string | null>(null)
  get inProgressCopilotMessageContent() {
    return this.inProgressCopilotMessageContentRef.value
  }
  private errorRef = ref<LocaleMessage | null>(null)
  /** Error message */
  get error() {
    return this.errorRef.value
  }

  /** When the round state changes, consider whether `updatedAt` needs to be updated. */
  private stateRef = ref(RoundState.Initialized)
  get state() {
    return this.stateRef.value
  }
  private setState(state: RoundState) {
    this.stateRef.value = state
    this.updatedAt = dayjs().valueOf()
  }

  private ctrl = new AbortController()

  constructor(
    public userMessage: UserMessage,
    private copilot: Copilot,
    private session: Session
  ) {
    this.userMessage = userMessage
    this.updatedAt = dayjs().valueOf()
  }

  /**
   * Not all `state changes` require updating `updatedAt`.
   * For example, when restoring from `load` function, the state change describes a previous state and does not represent new user interaction.
   */
  updatedAt: number

  /**
   * API exception code when the round failed.
   * Non-null indicates an api exception occurred
   * refer to `ApiExceptionCode` for the list of possible values.
   */
  apiExceptionCode?: number | null
  /**
   * API exception meta data when the round failed.
   */
  apiExceptionMeta?: unknown | null

  export(): RoundExported {
    return {
      userMessage: this.userMessage,
      // `resultMessages` keeps changing while the round runs (and is cleared on retry); the export must not.
      resultMessages: [...this.resultMessages],
      inProgressCopilotMessageContent: this.inProgressCopilotMessageContent,
      error: this.error,
      state: this.state,
      updatedAt: this.updatedAt,
      apiExceptionCode: this.apiExceptionCode,
      apiExceptionMeta: this.apiExceptionMeta
    }
  }

  static load(exported: RoundExported, copilot: Copilot, session: Session): Round {
    const round = new Round(exported.userMessage, copilot, session)
    round.resultMessages.push(...exported.resultMessages)
    round.inProgressCopilotMessageContentRef.value = exported.inProgressCopilotMessageContent
    round.errorRef.value = exported.error
    round.updatedAt = exported.updatedAt != null ? exported.updatedAt : dayjs().valueOf()
    round.apiExceptionCode = exported.apiExceptionCode
    round.apiExceptionMeta = exported.apiExceptionMeta
    switch (exported.state) {
      case RoundState.Loading:
      case RoundState.InProgress:
        // We will not resume the ongoing request, so we consider it as cancelled.
        round.stateRef.value = RoundState.Cancelled
        break
      default:
        round.stateRef.value = exported.state
    }
    return round
  }

  private sealInProgressCopilotMessage(toolCallDrafts: Array<ToolCallDraft | null>): CopilotMessage {
    const content = this.inProgressCopilotMessageContentRef.value
    const toolCalls = finalizeToolCalls(toolCallDrafts)
    if (content == null && toolCalls.length === 0)
      throw new Error('No in-progress copilot message content or tool calls to seal')
    this.inProgressCopilotMessageContentRef.value = null
    return {
      role: 'copilot',
      content: content ?? undefined,
      toolCalls
    }
  }

  private completeRound() {
    this.setState(RoundState.Completed)
    this.copilot.emit('roundComplete', {
      userMessage: getUserMessageText(this.userMessage),
      resultMessages: this.resultMessages.flatMap((message) =>
        message.role === 'copilot' && message.content != null ? [message.content] : []
      )
    })
  }

  private handleResponseError(err: unknown) {
    if (this.ctrl.signal.aborted) {
      err = this.ctrl.signal.reason
    } else {
      this.ctrl.abort(err)
    }
    if (err instanceof Cancelled) {
      this.setState(RoundState.Cancelled)
      return
    }

    this.inProgressCopilotMessageContentRef.value = null

    if (err instanceof ApiException) {
      this.apiExceptionCode = err.code
      this.apiExceptionMeta = err.meta
    }

    this.errorRef.value = new ActionException(err, {
      en: 'Failed to get a Copilot response',
      zh: '获取 Copilot 响应失败'
    }).userMessage
    this.setState(RoundState.Failed)
  }

  private async handleCopilotMessage(message: CopilotMessage, signal: AbortSignal) {
    this.resultMessages.push(message)
    const toolExecutionInputs = (message.toolCalls ?? []).map((c) => ({
      id: c.id,
      tool: c.function.name,
      parameters: c.function.arguments
    }))
    if (toolExecutionInputs.length === 0) {
      this.completeRound()
      return
    }
    const toolMessages = await Promise.all(
      toolExecutionInputs.map(async (calling) => {
        await this.copilot.executor.execute(calling, signal)
        signal.throwIfAborted()
        const execution = this.copilot.executor.getExecution(calling.id)
        if (execution == null) throw new Error(`Tool execution with ID ${calling.id} not found`)
        return {
          role: 'tool',
          callId: calling.id,
          execution
        } satisfies ToolMessage
      })
    )
    signal.throwIfAborted()
    this.resultMessages.push(...toolMessages)
    await this.generateCopilotMessage()
  }

  private async generateCopilotMessage() {
    const { signal } = this.ctrl
    try {
      const messages = this.session.rounds.flatMap((round) => [round.userMessage, ...round.resultMessages])
      messages.push(await this.copilot.getContextMessage())
      signal.throwIfAborted()
      const apiMessages = messages.map(toApiMessage)
      // TODO: history summarization with LLM instead of truncation
      const sampledApiMessages = sampleApiMessages(apiMessages)
      const toolCalls: Array<ToolCallDraft | null> = []
      const result = this.copilot.generator.generateCopilotMessage(sampledApiMessages, {
        signal,
        tools: this.copilot.getTools().map(toApiTool)
      })
      for await (const event of result) {
        signal.throwIfAborted()
        switch (event.type) {
          case 'text_delta':
            if (this.state === RoundState.Loading) this.setState(RoundState.InProgress)
            if (this.inProgressCopilotMessageContentRef.value == null) {
              this.inProgressCopilotMessageContentRef.value = ''
            }
            this.inProgressCopilotMessageContentRef.value += event.data.text
            break
          case 'tool_call_delta':
            if (this.state === RoundState.Loading) this.setState(RoundState.InProgress)
            accumulateToolCallDelta(toolCalls, event)
            break
          case 'done':
            break
          case 'error':
            throw new Error(event.data.message)
        }
      }
      signal.throwIfAborted()
      const message = this.sealInProgressCopilotMessage(toolCalls)
      await this.handleCopilotMessage(message, signal)
    } catch (err) {
      if (signal === this.ctrl.signal) this.handleResponseError(err)
    }
  }

  start() {
    this.resultMessages.length = 0
    this.inProgressCopilotMessageContentRef.value = null
    this.errorRef.value = null
    this.apiExceptionCode = null
    this.apiExceptionMeta = null
    this.setState(RoundState.Loading)
    this.ctrl = new AbortController()
    this.code.value = this.copilot.codeOperations?.bind() ?? null
    this.generateCopilotMessage()
  }

  abort() {
    if (this.state === RoundState.Loading || this.state === RoundState.InProgress) {
      this.ctrl.abort(new Cancelled())
    }
  }

  retry() {
    this.abort()
    this.start()
  }
}

// NOTE: Keep backward compatibility of `SessionExported` to avoid errors when loading old sessions.
export type SessionExported = {
  topic: Topic
  rounds: RoundExported[]
}

function isUserInteraction(message: UserMessage, earlierRounds: Round[]) {
  return message.type === 'text' || earlierRounds.some((round) => round.state === RoundState.Completed)
}

export class Session {
  topic: Topic
  rounds: Round[] = shallowReactive([])

  private maxRounds = 10
  private userInteractedRef = ref(false)

  /**
   * Whether the user has interacted in this session: sent a text message, or sent any message after a round
   * completed. It stays set when earlier rounds are dropped.
   */
  get userInteracted() {
    return this.userInteractedRef.value
  }

  constructor(
    topic: Topic,
    private copilot: Copilot
  ) {
    this.topic = topic
  }

  export(): SessionExported {
    return {
      topic: this.topic,
      rounds: this.rounds.map((round) => round.export())
    }
  }

  static load(exported: SessionExported, copilot: Copilot): Session {
    const session = new Session(exported.topic, copilot)
    session.rounds.push(...exported.rounds.map((round) => Round.load(round, copilot, session)))
    session.userInteractedRef.value = session.rounds.some((round, i) =>
      isUserInteraction(round.userMessage, session.rounds.slice(0, i))
    )
    return session
  }

  get currentRound() {
    return this.rounds[this.rounds.length - 1] ?? null
  }

  abortCurrentRound() {
    this.startCurrentRoundWithDelay.cancel()
    this.currentRound?.abort()
  }

  private startCurrentRound() {
    this.currentRound?.start()
  }

  private startCurrentRoundWithDelay = debounce(() => this.startCurrentRound(), 1000)

  // Limit the number of rounds to prevent excessive historical messages
  private limitRounds() {
    if (this.rounds.length > this.maxRounds) {
      this.rounds.splice(0, this.rounds.length - this.maxRounds)
    }
  }

  addUserMessage(m: UserMessage) {
    this.abortCurrentRound() // TODO: or should we wait for the current round to finish? Then there may be a user message queue
    if (isUserInteraction(m, this.rounds)) this.userInteractedRef.value = true
    const round = new Round(m, this.copilot, this)
    this.rounds.push(round)
    this.limitRounds()
    if (m.type === 'event' && this.rounds.length > 1) {
      // If the user event is added in the middle of a session,
      // we delay the starting of the current round to introduce batching.
      this.startCurrentRoundWithDelay()
    } else {
      this.startCurrentRound()
    }
  }
}

/**
 * ICopilotContextProvider is interface for copilot-context-providers.
 * It provides context information which is sent to the copilot together with chat messages.
 */
export interface ICopilotContextProvider {
  /**
   * Provide context information for the copilot.
   * Use plain text in English.
   */
  provideContext?(): string
  /** List skill names that should be preloaded as part of current context. */
  providePreloadSkills?(): string[]
}

/** A quick input represents a UI element (typically a button) which helps the user to quickly send some message */
export type QuickInput = {
  /** Text for the quick input, will be displayed on the UI element */
  text: LocaleMessage
  /** Message to send when the user accepts the quick input */
  message: UserMessage
}

/** IQuickInputProvider is an interface for quick input providers. */
export interface IQuickInputProvider {
  /** Provide quick inputs based on the last copilot message. */
  provideQuickInput(
    /** The last copilot message, may not exist. */
    lastCopilotMessage: CopilotMessage | null,
    /** The current topic, may not exist. */
    topic: Topic | null
  ): QuickInput[]
}

export type CustomElementDefinition = {
  /** Tag name for the tool. */
  tagName: string
  /**
   * Description of the tool about what it does and how to use it.
   * It will be used in the copilot's prompt.
   */
  description: string
  /** Attributes definition for the tool (Element). */
  attributes: ZodObject<any>
  /**
   * Whether the component is raw, that can include lines without exiting, just like `pre`/`textarea` tags.
   * See details in https://github.com/micromark/micromark/blob/774a70c6bae6dd94486d3385dbd9a0f14550b709/packages/micromark-util-html-tag-name/readme.md#htmlrawnames
   */
  isRaw: boolean
  /** Component to render the tool in the UI. */
  component: Component
}

export type MarkdownElementDefinitions = {
  /** Component for rendering markdown code blocks. */
  codeBlock?: Component
}

export type ToolImplementation = (params: any, signal?: AbortSignal) => Promise<unknown>

export type ToolDefinition = {
  /** Name of the function. */
  name: string
  /** Description of the function about what it does and how to use it. */
  description: string
  /** Parameters definition for the function. */
  parameters: ZodObject<any>
  /** Function to call when the tool is used. */
  implementation: ToolImplementation
}

function stringifyZodSchema(schema: ZodTypeAny): string {
  const { $schema, ...pruned } = zodToJsonSchema(schema)
  return JSON.stringify(pruned)
}

function toApiTool(tool: ToolDefinition): apis.Tool {
  const { $schema, ...parameters } = zodToJsonSchema(tool.parameters)
  return {
    type: apis.ToolType.Function,
    function: {
      name: tool.name,
      description: tool.description,
      parameters
    }
  }
}

export interface ISessionExportedStorage {
  set(value: SessionExported | null): void
  get(): SessionExported | null
}

/**
 * The maximum idle time (in milliseconds) allowed after the last Round state change.
 * If the time since the last round update exceeds this value, the session will be ended upon reopening.
 * Defaults to 2 hours.
 */
const defaultIdleTimeout = 2 * 60 * 60 * 1000

const defaultTopic: Topic = {
  title: { en: 'New chat', zh: '新会话' },
  description: '',
  reactToEvents: false
}

export class Copilot extends Emitter<{ roundComplete: CopilotRound }> {
  private codeOperationsRef = shallowRef<CodeOperations | null>(null)
  get codeOperations() {
    return this.codeOperationsRef.value
  }

  registerCodeOperations(operations: CodeOperations) {
    operations.signal.throwIfAborted()
    if (this.codeOperations != null) this.detachCodeOperations()
    this.codeOperationsRef.value = operations
    operations.signal.addEventListener(
      'abort',
      () => {
        if (this.codeOperations === operations) this.detachCodeOperations()
      },
      { once: true }
    )
  }

  private detachCodeOperations() {
    this.codeOperationsRef.value = null
    const session = this.currentSession
    if (session == null) return
    session.abortCurrentRound()
    for (const round of session.rounds) round.code.value = null
  }

  private contextProviders: ICopilotContextProvider[] = shallowReactive([])
  private quickInputProviders: IQuickInputProvider[] = shallowReactive([])
  private customElementMap = new Map<string, CustomElementDefinition>()
  private toolMap = new Map<string, ToolDefinition>()
  markdownElements = shallowReactive<MarkdownElementDefinitions>({})
  getTools(): ToolDefinition[] {
    return Array.from(this.toolMap.values())
  }

  executor = new ToolExecutor(() => this.getTools())

  constructor(
    private skillRegistry: SkillRegistry,
    public generator: IMessageEventGenerator = apis
  ) {
    super()
    this.registerTool(
      createLoadSkillTool(this.skillRegistry, (skillName) => this.getPreloadSkillNames().includes(skillName))
    )
    this.registerTool(createLoadSkillResourceTool(this.skillRegistry))
  }

  private globalActiveRef = localStorageRef('spx-gui-copilot-active', false)
  private dockedActiveRef = ref(false)
  get active() {
    return this.globalUIEnabled ? this.globalActiveRef.value : this.dockedActiveRef.value
  }
  private setActive(active: boolean) {
    if (this.globalUIEnabled) this.globalActiveRef.value = active
    else this.dockedActiveRef.value = active
  }

  private globalUIEnabledRef = ref(true)
  get globalUIEnabled() {
    return this.globalUIEnabledRef.value
  }
  enableGlobalUI() {
    this.globalUIEnabledRef.value = true
  }
  disableGlobalUI() {
    this.globalUIEnabledRef.value = false
  }

  private currentSessionRef = shallowRef<Session | null>(null)
  get currentSession() {
    return this.currentSessionRef.value
  }

  private getPreloadSkillNames(): string[] {
    const skillNames = this.contextProviders.map((p) => p.providePreloadSkills?.() ?? [])
    return uniq(skillNames.flat())
  }

  private formatSkillCatalogItems(items: SkillManifestItem[]): string {
    return items.map((item) => `- Skill name: ${item.name}\n  Description: ${item.description}`).join('\n')
  }

  private async getSkillCatalogContext(): Promise<string> {
    const items = await this.skillRegistry.list()
    if (items.length === 0) return ''
    return `# Skills

When a task matches a skill description, call \`load_skill\` with the exact skill name to read the skill.
You can also read resources in a skill by calling \`load_skill_resource\` with the skill name and the resource path.

Here are the available skills:

${this.formatSkillCatalogItems(items)}`
  }

  private async getPreloadSkillsContext(): Promise<string> {
    const skillNames = this.getPreloadSkillNames()
    if (skillNames.length === 0) return ''
    const skillContents = await Promise.all(
      skillNames.map(async (skillName) => {
        try {
          const skillDocument = await this.skillRegistry.load(skillName)
          return wrapSkillContent(
            skillDocument.name,
            'SKILL.md',
            skillDocument.instructions,
            skillDocument.resourcePaths
          )
        } catch (error) {
          capture(error, `Failed to preload skill ${skillName}`)
          return `Failed to preload skill "${skillName}".`
        }
      })
    )
    return `# Preloaded skills

These skills are already preloaded. Avoid calling \`load_skill\` for them again.

${skillContents.join('\n\n')}`
  }

  private async getContext(toolsEnabled = true): Promise<string> {
    const contextParts = await Promise.all([
      ...this.contextProviders.map((p) => p.provideContext?.()),
      ...(toolsEnabled ? [this.getSkillCatalogContext()] : []),
      this.getPreloadSkillsContext()
    ])
    return contextParts.filter((s) => s != null && s.trim() !== '').join('\n\n')
  }

  private getCustomElementPrompt(customElement: CustomElementDefinition) {
    return `### \`${customElement.tagName}\`
${customElement.description}
Attributes schema:
\`\`\`json
${stringifyZodSchema(customElement.attributes)}
\`\`\``
  }

  private getCustomElementsPrompt() {
    const customElements = this.getCustomElements()
    if (customElements.length === 0) return ''
    return `# Available custom elements

${customElements.map((ce) => this.getCustomElementPrompt(ce)).join('\n\n')}`
  }

  private getTopicPrompt() {
    if (this.currentSession == null) return ''
    const topic = this.currentSession.topic
    if (topic.description.trim() === '') return ''
    return `# Current topic between you and user

${topic.description}`
  }

  async getContextMessage({
    toolsCustomElementsEnabled = true,
    extraContext = ''
  }: ContextMessageOptions = {}): Promise<UserTextMessage> {
    const parts = [
      toolsCustomElementsEnabled ? this.getCustomElementsPrompt() : '',
      await this.getContext(toolsCustomElementsEnabled),
      this.getTopicPrompt(),
      extraContext
    ]
    const content = `<context>
${parts.filter((p) => p.trim() !== '').join('\n\n')}
</context>`
    return {
      type: 'text',
      role: 'user',
      content
    }
  }

  /**
   * Generates a one-shot text response without adding a session round.
   * Existing Builder user conversation is provided as reference context, separately from this request.
   */
  async generateTextResponse(message: string, signal?: AbortSignal): Promise<string> {
    let content = ''
    const ctrl = new AbortController()
    await this.streamOneShotResponse(message, { signal: mergeSignals(ctrl.signal, signal) }, (event) => {
      switch (event.type) {
        case 'text_delta':
          content += event.data.text
          break
        case 'tool_call_delta':
          ctrl.abort()
          throw new Error('Unexpected tool call in text response')
        case 'done':
          break
      }
    })
    return content
  }

  /**
   * Generates a one-shot JSON response without adding a session round.
   * Existing Builder user conversation is provided as reference context, separately from this request.
   */
  async generateJSONResponse(message: string, schema: JSONSchema, signal?: AbortSignal): Promise<unknown> {
    const toolCalls: Array<ToolCallDraft | null> = []
    await this.streamOneShotResponse(
      `${message}\n\nReturn the result through the return_json tool.`,
      {
        signal,
        tools: [
          {
            type: apis.ToolType.Function,
            function: {
              name: 'return_json',
              description: 'Return the requested JSON response.',
              parameters: schema
            }
          }
        ]
      },
      (event) => {
        if (event.type === 'tool_call_delta') accumulateToolCallDelta(toolCalls, event)
      }
    )
    const call = finalizeToolCalls(toolCalls).find((item) => item.function.name === 'return_json')
    if (call == null) throw new Error('Copilot did not return JSON')
    try {
      return JSON.parse(call.function.arguments)
    } catch {
      throw new Error('Copilot returned invalid JSON')
    }
  }

  getCustomElements(): CustomElementDefinition[] {
    return Array.from(this.customElementMap.values())
  }

  getQuickInputs(): QuickInput[] {
    const session = this.currentSession
    const topic = session?.topic ?? null
    const lastRound = session?.rounds.at(-1)
    if (lastRound != null && lastRound.state !== RoundState.Completed) return []
    const lastMessage = lastRound?.resultMessages.at(-1)
    const lastCopilotMessage = lastMessage?.role === 'copilot' ? lastMessage : null
    return this.quickInputProviders.map((provider) => provider.provideQuickInput(lastCopilotMessage, topic)).flat()
  }

  /**
   * Start a new session for the copilot.
   * If a session is already running, it will be ended first.
   * This does not change the Copilot UI state; callers open it when needed.
   */
  async startSession(topic: Topic, userMessage?: Message): Promise<void> {
    this.endCurrentSession()
    const session = new Session(topic, this)
    this.currentSessionRef.value = session
    if (userMessage != null) session.addUserMessage(userMessage as UserMessage)
  }

  /**
   * Check for idle timeout when copilot is reopened, ending the session if idle too long
   */
  private checkIdleTimeout() {
    const session = this.currentSession
    if (session == null || this.active) return

    const lastRoundUpdatedTime = session.currentRound?.updatedAt
    if (lastRoundUpdatedTime == null) return

    // Check idle timeout when reopening copilot
    // Terminates session if lastRoundUpdatedTime is too old (user was idle for too long)
    if (dayjs().valueOf() - lastRoundUpdatedTime > defaultIdleTimeout) {
      this.endCurrentSession()
    }
  }

  syncSessionWith(storage: ISessionExportedStorage): void {
    try {
      const saved = storage.get()
      if (saved != null) {
        this.currentSessionRef.value = Session.load(saved, this)
      }
    } catch (e) {
      capture(e, 'Failed to load session from storage')
    }

    this.addDisposer(
      watch(
        () => this.currentSession?.export() ?? null,
        // inProgressCopilotMessageContent may change quite often when streaming, so we throttle the save operation
        throttle((exported: SessionExported | null) => {
          storage.set(exported)
        }, 300)
      )
    )
  }

  /** End the current session. */
  endCurrentSession(): void {
    this.currentSession?.abortCurrentRound()
    this.currentSessionRef.value = null
  }

  /** Export the current session (`null` if none) so that it can be brought back later with `restoreSession`. */
  exportCurrentSession(): SessionExported | null {
    return this.currentSession?.export() ?? null
  }

  /**
   * Restore an exported session as the current one, ending the current session first. In-progress rounds come
   * back cancelled (not resumed). The panel is left as it is.
   */
  restoreSession(exported: SessionExported): void {
    this.endCurrentSession()
    this.currentSessionRef.value = Session.load(exported, this)
  }

  /** Open copilot, checks idle timeout and may end the current session if conditions are met */
  open() {
    this.checkIdleTimeout()
    this.setActive(true)
  }

  close() {
    this.currentSession?.abortCurrentRound()
    this.setActive(false)
  }

  /**
   * Add a user message in current session.
   * If no session is running, a new session will be started with given message and topic.
   */
  addUserTextMessage(content: string, topic: Topic = defaultTopic): void {
    this.open()
    const userMessage: UserTextMessage = {
      type: 'text',
      role: 'user',
      content
    }
    if (this.currentSession == null) {
      this.startSession(topic, userMessage)
    } else {
      this.currentSession.addUserMessage(userMessage)
    }
  }

  /**
   * Notify the copilot of a user event.
   * If no session is running, nothing will happen.
   */
  notifyUserEvent(name: LocaleMessage, detail: string): void {
    this.checkIdleTimeout()
    if (this.currentSession == null) return
    if (this.currentSession.topic.reactToEvents === false) return
    this.open()
    const userEventMessage: UserEventMessage = {
      type: 'event',
      role: 'user',
      name,
      detail
    }
    this.currentSession.addUserMessage(userEventMessage)
  }

  private async streamOneShotResponse(
    message: string,
    options: apis.GenerateCopilotMessageOptions,
    handleEvent: (event: Exclude<apis.MessageEvent, { type: 'error' }>) => void
  ) {
    const messages: Message[] = [
      await this.getContextMessage({
        toolsCustomElementsEnabled: false,
        extraContext: [oneShotRequestContext, this.getUserConversationContext()].filter((s) => s !== '').join('\n\n')
      }),
      { type: 'text', role: 'user', content: message }
    ]
    const result = this.generator.generateCopilotMessage(messages.map(toApiMessage), options)
    for await (const event of result) {
      if (event.type === 'error') throw new Error(event.data.message)
      handleEvent(event)
    }
  }

  private getUserConversationContext(): string {
    const conversation: apis.Message[] = []
    for (const round of this.currentSession?.rounds ?? []) {
      conversation.push(toApiMessage(round.userMessage))
      for (const message of round.resultMessages) {
        if (message.role === 'copilot' && message.content != null) {
          conversation.push({ role: 'copilot', content: toMessageContent(message.content) })
        }
      }
    }
    if (conversation.length === 0) return ''
    const messages = sampleApiMessages(conversation)
    return `# User conversation context

The following is an existing conversation between the Builder user and Copilot. It is reference context only. The following user-role message is a separate request and may come from a different identity.

<conversation>
${messages.map((message) => `<${message.role}>${message.content?.text ?? ''}</${message.role}>`).join('\n')}
</conversation>`
  }

  /** Register a context provider for the copilot. */
  registerContextProvider(provider: ICopilotContextProvider): Disposer {
    this.contextProviders.push(provider)
    return () => {
      const index = this.contextProviders.indexOf(provider)
      if (index !== -1) this.contextProviders.splice(index, 1)
    }
  }

  registerQuickInputProvider(provider: IQuickInputProvider): Disposer {
    this.quickInputProviders.push(provider)
    return () => {
      const index = this.quickInputProviders.indexOf(provider)
      if (index !== -1) this.quickInputProviders.splice(index, 1)
    }
  }

  registerCustomElement(customElement: CustomElementDefinition): Disposer {
    this.customElementMap.set(customElement.tagName, customElement)
    return () => {
      if (this.customElementMap.get(customElement.tagName) === customElement) {
        this.customElementMap.delete(customElement.tagName)
      }
    }
  }

  /**
   * Register renderers for built-in markdown elements.
   * When the same element is registered multiple times, only the latest registration takes effect.
   */
  registerMarkdownElements(elements: MarkdownElementDefinitions): Disposer {
    Object.entries(elements).forEach(([name, component]) => {
      if (component == null) return
      const key = name as keyof MarkdownElementDefinitions
      this.markdownElements[key] = component
    })
    return () => {
      Object.entries(elements).forEach(([name, component]) => {
        if (component == null) return
        const key = name as keyof MarkdownElementDefinitions
        if (this.markdownElements[key] !== component) return
        delete this.markdownElements[key]
      })
    }
  }

  registerTool(tool: ToolDefinition): Disposer {
    this.toolMap.set(tool.name, tool)
    return () => {
      if (this.toolMap.get(tool.name) === tool) {
        this.toolMap.delete(tool.name)
      }
    }
  }
}

export function sampleApiMessages(
  messages: apis.Message[],
  limit = 100_000 // Context size for Deepseek V3 / Kimi K2: 128K
): apis.Message[] {
  let totalSize = 0
  const sampled: apis.Message[] = []
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    const size = getMessageSize(msg)
    if (totalSize + size > limit) break
    totalSize += size
    sampled.unshift(msg)
  }
  return sampled
}

/**
 * Get the size of a message for context sampling.
 * Note that the size is not strictly defined, but should reflect the relative token usage of messages to some extent.
 */
function getMessageSize(message: apis.Message): number {
  switch (message.role) {
    case 'user':
    case 'tool':
      return message.content.text.length
    case 'copilot': {
      const contentSize = message.content?.text.length ?? 0
      const toolCallsSize = (message.toolCalls ?? []).reduce(
        (sum, c) => sum + c.function.name.length + c.function.arguments.length,
        0
      )
      return contentSize + toolCallsSize
    }
  }
  throw new Error(`Unknown message role: ${(message as any).role}`)
}
