import { z } from "zod";

export const CitationState = z.enum(["current", "superseded", "deleted"]);
export type CitationState = z.infer<typeof CitationState>;

export const CitationKind = z.enum(["cited", "closest"]);
export type CitationKind = z.infer<typeof CitationKind>;

export const Citation = z.object({
  id: z.uuid(),
  /** Number shown in the answer as [n]. Closest-passage entries use 0. */
  marker: z.number().int(),
  kind: CitationKind,
  documentId: z.uuid().nullable(),
  documentTitle: z.string(),
  versionId: z.uuid().nullable(),
  versionNumber: z.number().int().nullable(),
  pageStart: z.number().int().nullable(),
  pageEnd: z.number().int().nullable(),
  headingPath: z.string().nullable(),
  quote: z.string(),
  state: CitationState,
});
export type Citation = z.infer<typeof Citation>;

export const MessageRole = z.enum(["user", "assistant"]);
export const MessageStatus = z.enum(["answered", "not_found", "redacted", "error"]);
export type MessageStatus = z.infer<typeof MessageStatus>;

export const Message = z.object({
  id: z.uuid(),
  role: MessageRole,
  content: z.string(),
  status: MessageStatus,
  citations: z.array(Citation),
  createdAt: z.iso.datetime(),
});
export type Message = z.infer<typeof Message>;

export const Conversation = z.object({
  id: z.uuid(),
  title: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Conversation = z.infer<typeof Conversation>;

export const ConversationListResponse = z.object({ conversations: z.array(Conversation) });
export type ConversationListResponse = z.infer<typeof ConversationListResponse>;

export const ConversationResponse = z.object({
  conversation: Conversation,
  messages: z.array(Message),
});
export type ConversationResponse = z.infer<typeof ConversationResponse>;

export const CreateConversationBody = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});
export type CreateConversationBody = z.infer<typeof CreateConversationBody>;

export const RenameConversationBody = z.object({ title: z.string().trim().min(1).max(120) });
export type RenameConversationBody = z.infer<typeof RenameConversationBody>;

export const AskBody = z.object({
  question: z.string().trim().min(1, "Ask a question.").max(2000),
  /** Limit the search to these documents. Omit to search all of them. */
  documentIds: z.array(z.uuid()).max(50).optional(),
});
export type AskBody = z.infer<typeof AskBody>;

export const CitationDetail = Citation.extend({
  /** The full passage, when the cited version is still stored. Null once superseded or deleted. */
  passage: z.string().nullable(),
});
export type CitationDetail = z.infer<typeof CitationDetail>;

export const CitationResponse = z.object({ citation: CitationDetail });
export type CitationResponse = z.infer<typeof CitationResponse>;

/** Server-sent events on POST /api/conversations/:id/messages. */
export const AskStage = z.enum(["rewriting", "searching", "reranking", "generating", "verifying"]);
export type AskStage = z.infer<typeof AskStage>;

export const AskEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("question"), message: Message }),
  z.object({ type: z.literal("stage"), stage: AskStage, documents: z.number().int().optional() }),
  z.object({ type: z.literal("answer"), message: Message }),
  z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
]);
export type AskEvent = z.infer<typeof AskEvent>;
