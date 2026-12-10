export type {
  File,
  Files,
  Message,
  MessageID,
  NotificationMessage,
  RequestMessage,
  ResponseMessage,
  SupportedDirectImports,
  XGoLanguageServer,
  XGoLanguageServerOptions
} from './xgolsw'

export { XGoLanguageClient, ResponseError, type IConnection, type OngoingRequest } from './client'

export {
  InputKind,
  InputSlotKind,
  ResourceReferenceKind,
  isDocumentLinkForResourceReference,
  isResourceUri,
  resourceURIPrefix,
  xgoGetInputSlots,
  xgoGetProperties,
  xgoPropertyRenamedNotification,
  xgoRenameResources,
  type DefinitionIdentifier,
  type GetPropertiesOptions,
  type InPlaceInput,
  type Input,
  type InputSlotAccept,
  type InputType,
  type Property,
  type ResourceContextURI,
  type ResourceIdentifier,
  type ResourceURI,
  type TelemetryEventParams
} from './protocol'
