import type * as lsp from 'vscode-languageserver-protocol'
import type { NotificationMessage, RequestMessage } from './index'

export enum ResourceReferenceKind {
  /** String literal as a resource-reference, e.g., `play "explosion"` */
  StringLiteral = 'stringLiteral',
  /** Auto-binding variable as a resource-reference, e.g., `var explosion Sound` */
  AutoBinding = 'autoBinding',
  /** Reference for auto-binding variable as a resource-reference, e.g., `play explosion` */
  AutoBindingReference = 'autoBindingReference',
  /** Reference for constant as a resource-reference, e.g., `play EXPLOSION` (`EXPLOSION` is a constant) */
  ConstantReference = 'constantReference'
}

// The spx scheme is retained for compatibility; migrate it to a framework-independent scheme later.
export const resourceURIPrefix = 'spx://resources/'

/** Check if given URI is a resource URI or a resource context URI. */
export function isResourceUri(uri: string): boolean {
  return uri.startsWith(resourceURIPrefix)
}

/**
 * URI of the resource. Examples:
 * - `spx://resources/sprites/<name>`
 * - `spx://resources/sounds/<name>`
 * - `spx://resources/sprites/<sName>/costumes/<cName>`
 */
export type ResourceURI = string

/**
 * URI of the resource context. Examples:
 * - `spx://resources/sprites`
 * - `spx://resources/sounds`
 * - `spx://resources/sprites/<sName>/costumes`
 */
export type ResourceContextURI = string

export type ResourceIdentifier = {
  uri: ResourceURI
}

type DocumentLinkForResourceReference = {
  range: lsp.Range
  /** Resource URI */
  target: string
  data: {
    kind: ResourceReferenceKind
  }
}

export function isDocumentLinkForResourceReference(link: lsp.DocumentLink): link is DocumentLinkForResourceReference {
  return link.target != null && isResourceUri(link.target)
}

export type DefinitionIdentifier = {
  /**
   * Full name of source package.
   * If not provided, it's assumed to be kind-statement.
   * If `main`, it's the current user package.
   * Examples:
   * - `fmt`
   * - `github.com/goplus/spx/v4`
   * - `main`
   */
  package?: string
  /**
   * Exported name of the definition.
   * If not provided, it's assumed to be kind-package.
   * Examples:
   * - `Println`
   * - `Sprite`
   * - `Sprite.turn`
   * - `for_statement_with_single_condition`: kind-statement
   */
  name?: string
  /** Overload Identifier. */
  overloadId?: string
}

export type Property = {
  /** The property name, for example `x` or `y` */
  name: string
  /** The property type, for example `number` or `string` */
  type: string
  /** The kind of the property, either a field or a method */
  kind: 'field' | 'method'
  /** Optional documentation for the property */
  doc?: string
  /** The definition identifier for the property */
  definition: DefinitionIdentifier
}

export type GetPropertiesOptions = {
  /** Exclude properties marked with `//xgols:notRecommended` when true. Defaults to false. */
  excludeNotRecommended?: boolean
}

export enum InputSlotKind {
  /**
   * The slot accepts value, which may be a in-place value or a predefined identifier.
   * For example: `123` in `println 123`
   */
  Value = 'value',
  /**
   * The slot accepts address, which must be a predefined identifier.
   * For example: `x` in `x = 123`
   */
  Address = 'address'
}

export enum InputKind {
  /**
   * In-place value
   * For example: `"hello world"`, `123`, `true`, spx `Left`, spx `RGB(0,0,0)`
   */
  InPlace = 'in-place',
  /**
   * (Reference to) user predefined identifier
   * For example: var `costume1`, const `name2`, field `num3`
   */
  Predefined = 'predefined'
}

export type InputType = string

export type InPlaceInput = {
  kind: InputKind.InPlace
  type: InputType
  value: unknown
}

type PredefinedInput = {
  kind: InputKind.Predefined
  type: InputType
  /** Name of the user-defined identifier. */
  name: string
}

export type Input = InPlaceInput | PredefinedInput

export type InputSlotAccept = {
  /** Input type accepted by the slot */
  type: InputType
  [key: string]: unknown
}

export namespace xgoRenameResources {
  export const command = 'xgo.renameResources'
  export type Arguments = Array<{
    resource: ResourceIdentifier
    newName: string
  }>
  export type Result = lsp.WorkspaceEdit | null
}

export namespace xgoGetInputSlots {
  export const command = 'xgo.getInputSlots'
  type XGoGetInputSlotsParams = {
    textDocument: lsp.TextDocumentIdentifier
  }
  export type Arguments = [XGoGetInputSlotsParams]
  export type XGoInputSlot = {
    /** Kind of the slot */
    kind: InputSlotKind
    /** Info describing what inputs are accepted by the slot */
    accept: InputSlotAccept
    /** Current input in the slot */
    input: Input
    /** Names for available user-predefined identifiers */
    predefinedNames: string[]
    /** Range in code for the slot */
    range: lsp.Range
  }
  export type Result = XGoInputSlot[] | null
}

export namespace xgoGetProperties {
  export const command = 'xgo.getProperties'
  type XGoGetPropertiesParams = GetPropertiesOptions & {
    /** The target type name in the current workspace. */
    target: string
  }
  export type Arguments = [XGoGetPropertiesParams]
  export type Result = Property[]
}

/**
 * The custom `textDocument/xgo.propertyRenamed` notification is sent from the server to the client
 * when a property (field or method) is renamed through the `textDocument/rename` request.
 */
export namespace xgoPropertyRenamedNotification {
  export const method = 'textDocument/xgo.propertyRenamed'
  export type Params = {
    /** The target type name in the current workspace. */
    target: string
    /** The original name of the property before renaming */
    oldName: string
    /** The new name of the property after renaming */
    newName: string
    /** The text document where the property is defined */
    textDocument: lsp.TextDocumentIdentifier
  }
}

type TelemetryEventBaseParams = {
  initTimestamp: number
  startTimestamp: number
  endTimestamp: number
  success: boolean
}

type TelemetryEventParamsForCall = TelemetryEventBaseParams & {
  call: RequestMessage
}

type TelemetryEventParamsForNotification = TelemetryEventBaseParams & {
  notification: NotificationMessage
}

export type TelemetryEventParams = TelemetryEventParamsForCall | TelemetryEventParamsForNotification
