/**
 * Agent2Agent (A2A) Protocol Core Types (Compatible with A2A v0.3 & v1.0)
 * Provides standardized Agent Card discovery, JSON-RPC 2.0 envelopes,
 * Task lifecycle states, Parts (text / data / file), and Artifacts.
 */

export type A2ATaskState =
  | 'submitted'
  | 'working'
  | 'input-required'
  | 'completed'
  | 'canceled'
  | 'failed'
  | 'rejected'
  | 'auth-required'
  | 'unknown';

export type A2ARole = 'user' | 'agent' | 'ROLE_USER' | 'ROLE_AGENT';

export interface A2ATextPart {
  kind?: 'text';
  text: string;
  mediaType?: string;
  metadata?: Record<string, unknown>;
}

export interface A2ADataPart<T = Record<string, unknown>> {
  kind?: 'data';
  data: T;
  mediaType?: string;
  metadata?: Record<string, unknown>;
}

export interface A2AFilePart {
  kind?: 'file';
  file?: {
    name?: string;
    mimeType?: string;
    bytes?: string;
    uri?: string;
  };
  url?: string;
  raw?: string;
  mediaType?: string;
  filename?: string;
  metadata?: Record<string, unknown>;
}

export type A2APart = A2ATextPart | A2ADataPart<any> | A2AFilePart;

export interface A2AMessage {
  messageId: string;
  contextId?: string;
  taskId?: string;
  role: A2ARole;
  parts: A2APart[];
  metadata?: Record<string, unknown>;
}

export interface A2ATaskStatus {
  state: A2ATaskState;
  message?: A2AMessage;
  timestamp?: string;
}

export interface A2AArtifact {
  artifactId: string;
  name?: string;
  description?: string;
  parts: A2APart[];
  index?: number;
  append?: boolean;
  lastChunk?: boolean;
  metadata?: Record<string, unknown>;
}

export interface A2ATask {
  id: string;
  contextId: string;
  status: A2ATaskStatus;
  artifacts?: A2AArtifact[];
  history?: A2AMessage[];
  metadata?: Record<string, unknown>;
}

export interface A2ATaskStatusUpdateEvent {
  kind?: 'status-update';
  taskId: string;
  contextId: string;
  status: A2ATaskStatus;
  final?: boolean;
  metadata?: Record<string, unknown>;
}

export interface A2ATaskArtifactUpdateEvent {
  kind?: 'artifact-update';
  taskId: string;
  contextId: string;
  artifact: A2AArtifact;
  append?: boolean;
  lastChunk?: boolean;
  metadata?: Record<string, unknown>;
}

export interface A2AAgentInterface {
  url: string;
  protocolBinding: 'JSONRPC' | 'HTTP+JSON' | 'GRPC' | string;
  protocolVersion: string;
}

export interface A2AAgentExtension {
  uri: string;
  description?: string;
  required?: boolean;
  params?: Record<string, unknown>;
}

export interface A2AAgentCapabilities {
  streaming?: boolean;
  pushNotifications?: boolean;
  stateTransitionHistory?: boolean;
  extendedAgentCard?: boolean;
  extensions?: A2AAgentExtension[];
}

export interface A2AAgentSkill {
  id: string;
  name: string;
  description: string;
  tags: string[];
  examples?: string[];
  inputModes?: string[];
  outputModes?: string[];
}

export interface A2AAgentCard {
  name: string;
  description: string;
  version: string;
  protocolVersion?: string;
  url?: string;
  supportedInterfaces?: A2AAgentInterface[];
  provider?: {
    organization: string;
    url?: string;
  };
  capabilities: A2AAgentCapabilities;
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: A2AAgentSkill[];
  securitySchemes?: Record<string, unknown>;
  security?: Array<Record<string, string[]>>;
}

export interface A2AMessageSendParams {
  message: A2AMessage;
  configuration?: {
    acceptedOutputModes?: string[];
    blocking?: boolean;
    historyLength?: number;
  };
  metadata?: Record<string, unknown>;
}

export interface A2AJsonRpcRequest<T = unknown> {
  jsonrpc: '2.0';
  id: string | number | null;
  method:
    | 'message/send'
    | 'message/stream'
    | 'tasks/send'
    | 'tasks/sendSubscribe'
    | 'tasks/get'
    | 'tasks/list'
    | 'tasks/cancel'
    | 'agent/authenticatedExtendedCard'
    | string;
  params?: T;
}

export interface A2AJsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface A2AJsonRpcResponse<T = unknown> {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: T;
  error?: A2AJsonRpcError;
}

export interface EquolConnectionConfig {
  mode?: 'builtin' | 'external';
  agentName: string;
  baseUrl: string;
  rpcEndpoint?: string;
  authToken?: string;
  preferredLanguage?: 'fa' | 'en' | 'bilingual';
  includeTableContext: boolean;
  includeRecentHistory: boolean;
  useStreaming?: boolean;
}
