import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import {
  CitationResponse,
  ConversationListResponse,
  ConversationResponse,
  DocumentListResponse,
  DocumentResponse,
  MeResponse,
  type Conversation,
  type DocumentSummary,
} from "@docchat/shared";
import { api, apiVoid, isUnauthorized } from "./api.ts";

export const keys = {
  me: ["me"] as const,
  documents: ["documents"] as const,
  document: (id: string) => ["documents", id] as const,
  conversations: ["conversations"] as const,
  conversation: (id: string) => ["conversations", id] as const,
  citation: (id: string) => ["citations", id] as const,
  health: ["health"] as const,
};

const Health = z.object({ ok: z.boolean() });

/** Pings the API; used to show a "server waking up" note while a free-tier host cold starts. */
export function useHealth() {
  return useQuery({
    queryKey: keys.health,
    queryFn: () => api("/health", Health),
    retry: 6,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    staleTime: Infinity,
  });
}

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: () => api("/auth/me", MeResponse),
    staleTime: 30_000,
    retry: (count, err) => !isUnauthorized(err) && count < 2,
  });
}

export const isIngesting = (d: DocumentSummary) =>
  d.pendingVersion?.status === "queued" || d.pendingVersion?.status === "processing";

/** The list refreshes every 1.5 s while any document is still being processed, then stops. */
export function useDocuments() {
  return useQuery({
    queryKey: keys.documents,
    queryFn: () => api("/documents", DocumentListResponse),
    select: (r) => r.documents,
    refetchInterval: (query) => (query.state.data?.documents.some(isIngesting) ? 1500 : false),
    placeholderData: keepPreviousData,
  });
}

export function useDocument(id: string | null) {
  return useQuery({
    queryKey: keys.document(id ?? ""),
    queryFn: () => api(`/documents/${id ?? ""}`, DocumentResponse),
    select: (r) => r.document,
    enabled: id !== null,
    refetchInterval: (query) => {
      const d = query.state.data?.document;
      return d && isIngesting(d) ? 1500 : false;
    },
  });
}

export function useConversations() {
  return useQuery({
    queryKey: keys.conversations,
    queryFn: () => api("/conversations", ConversationListResponse),
    select: (r) => r.conversations,
  });
}

export function useConversation(id: string) {
  return useQuery({
    queryKey: keys.conversation(id),
    queryFn: () => api(`/conversations/${id}`, ConversationResponse),
    retry: (count, err) =>
      !(err instanceof Error && "status" in err && err.status === 404) && count < 2,
  });
}

export function useCitation(id: string | null) {
  return useQuery({
    queryKey: keys.citation(id ?? ""),
    queryFn: () => api(`/citations/${id ?? ""}`, CitationResponse),
    select: (r) => r.citation,
    enabled: id !== null,
    staleTime: 60_000,
  });
}

/** Deleting a document redacts the answers that cited it, so chats must be refetched. */
export function refreshAfterDocumentChange(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: keys.documents });
  void qc.invalidateQueries({ queryKey: keys.me });
  void qc.invalidateQueries({ queryKey: keys.conversations });
}

export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiVoid(`/documents/${id}`, { method: "DELETE" }),
    // Optimistic: the row disappears at once and comes back if the server refuses.
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: keys.documents });
      const previous = qc.getQueryData<DocumentListResponse>(keys.documents);
      if (previous) {
        qc.setQueryData<DocumentListResponse>(keys.documents, {
          documents: previous.documents.filter((d) => d.id !== id),
        });
      }
      return { previous };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.documents, ctx.previous);
    },
    onSettled: () => {
      refreshAfterDocumentChange(qc);
      // Conversations may now hold redacted answers; drop their cached messages.
      void qc.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

export function useRenameDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      api(`/documents/${id}`, DocumentResponse, { method: "PATCH", json: { title } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.documents });
    },
  });
}

export function useCreateConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api("/conversations", z.object({ conversation: ConversationResponse.shape.conversation }), {
        json: {},
      }),
    onSuccess: ({ conversation }) => {
      qc.setQueryData<ConversationResponse>(keys.conversation(conversation.id), {
        conversation,
        messages: [],
      });
      qc.setQueryData<ConversationListResponse>(keys.conversations, (old) => ({
        conversations: [conversation, ...(old?.conversations ?? [])],
      }));
    },
  });
}

export function useRenameConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      api(
        `/conversations/${id}`,
        z.object({ conversation: ConversationResponse.shape.conversation }),
        {
          method: "PATCH",
          json: { title },
        },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.conversations });
    },
  });
}

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiVoid(`/conversations/${id}`, { method: "DELETE" }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: keys.conversations });
      const previous = qc.getQueryData<ConversationListResponse>(keys.conversations);
      if (previous) {
        qc.setQueryData<ConversationListResponse>(keys.conversations, {
          conversations: previous.conversations.filter((c: Conversation) => c.id !== id),
        });
      }
      return { previous };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.conversations, ctx.previous);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.conversations });
    },
  });
}
