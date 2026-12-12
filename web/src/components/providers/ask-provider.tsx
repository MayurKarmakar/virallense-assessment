"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from "react";
import type { AskBody, AskStage, ConversationResponse, Message } from "@docchat/shared";
import { ApiError, errorMessage } from "@/lib/api";
import { streamAsk } from "@/lib/ask-stream";
import { keys } from "@/lib/queries";

export type PendingAsk = {
  question: string;
  /** True once the server has stored the question and it shows up in the cached messages. */
  stored: boolean;
  stage: AskStage | "starting";
  documents: number | undefined;
  error: { message: string; code: string } | null;
  body: AskBody;
};

type State = Record<string, PendingAsk | undefined>;
type Action =
  | { type: "start"; id: string; pending: PendingAsk }
  | { type: "patch"; id: string; patch: Partial<PendingAsk> }
  | { type: "clear"; id: string };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "start":
      return { ...state, [action.id]: action.pending };
    case "patch": {
      const current = state[action.id];
      return current ? { ...state, [action.id]: { ...current, ...action.patch } } : state;
    }
    case "clear": {
      const { [action.id]: _done, ...rest } = state;
      return rest;
    }
  }
}

type AskApi = {
  pending: State;
  ask: (conversationId: string, body: AskBody) => Promise<void>;
  cancel: (conversationId: string) => void;
  dismissError: (conversationId: string) => void;
};

const AskContext = createContext<AskApi | null>(null);

export function useAsk(): AskApi {
  const ctx = useContext(AskContext);
  if (!ctx) throw new Error("useAsk must be used inside AskProvider");
  return ctx;
}

/**
 * Owns in-flight questions so an answer keeps arriving while the user moves between chats.
 * The stream writes straight into the TanStack cache, so the thread just renders the cache
 * plus whatever is still pending here.
 */
export function AskProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [pending, dispatch] = useReducer(reducer, {});
  const controllers = useRef(new Map<string, AbortController>());

  const append = useCallback(
    (id: string, message: Message) => {
      qc.setQueryData<ConversationResponse>(keys.conversation(id), (old) =>
        old && !old.messages.some((m) => m.id === message.id)
          ? { ...old, messages: [...old.messages, message] }
          : old,
      );
    },
    [qc],
  );

  const ask = useCallback(
    async (id: string, body: AskBody) => {
      if (controllers.current.has(id)) return;
      const controller = new AbortController();
      controllers.current.set(id, controller);
      dispatch({
        type: "start",
        id,
        pending: {
          question: body.question,
          stored: false,
          stage: "starting",
          documents: undefined,
          error: null,
          body,
        },
      });

      const outcome = { finished: false };
      try {
        await streamAsk(
          id,
          body,
          (event) => {
            switch (event.type) {
              case "question":
                append(id, event.message);
                dispatch({ type: "patch", id, patch: { stored: true } });
                break;
              case "stage":
                dispatch({
                  type: "patch",
                  id,
                  // Later stages carry no count; keep the one the search step reported.
                  patch: {
                    stage: event.stage,
                    ...(event.documents !== undefined ? { documents: event.documents } : {}),
                  },
                });
                break;
              case "answer":
                append(id, event.message);
                outcome.finished = true;
                dispatch({ type: "clear", id });
                break;
              case "error":
                outcome.finished = true;
                dispatch({
                  type: "patch",
                  id,
                  patch: { error: { message: event.message, code: event.code } },
                });
                break;
            }
          },
          controller.signal,
        );
        if (!outcome.finished) {
          dispatch({
            type: "patch",
            id,
            patch: {
              error: { message: "The answer stream ended early. Try again.", code: "network" },
            },
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          dispatch({ type: "clear", id });
        } else {
          dispatch({
            type: "patch",
            id,
            patch: {
              error: {
                message: errorMessage(err),
                code: err instanceof ApiError ? err.code : "internal",
              },
            },
          });
        }
      } finally {
        controllers.current.delete(id);
        // Re-sync with the server: the stored question/answer, the auto-title, the usage count.
        void qc.invalidateQueries({ queryKey: keys.conversation(id) });
        void qc.invalidateQueries({ queryKey: keys.conversations });
        void qc.invalidateQueries({ queryKey: keys.me });
      }
    },
    [append, qc],
  );

  const cancel = useCallback((id: string) => {
    controllers.current.get(id)?.abort();
  }, []);

  const dismissError = useCallback((id: string) => {
    dispatch({ type: "clear", id });
  }, []);

  const value = useMemo(
    () => ({ pending, ask, cancel, dismissError }),
    [pending, ask, cancel, dismissError],
  );
  return <AskContext value={value}>{children}</AskContext>;
}
