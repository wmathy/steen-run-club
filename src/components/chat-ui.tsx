"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppLogo } from "@/components/app-logo";
import { ChatRecoveryRegion } from "@/components/chat-recovery-region";
import { fetchChatWithImmediateRetry } from "@/lib/chat-fetch";
import {
  mergeBackgroundCoachReply,
  pollForSavedChatReply,
  recoverChatOnVisible,
} from "@/lib/chat-stream-recovery";
import { isXaiCreditsOrSpendingLimitError } from "@/lib/coach-errors";
import {
  isCoachReplyPending,
  isCoachTurnBusy,
  messagesToDisplay,
} from "@/lib/coach-message-display";

/** How close to the bottom counts as "following" the stream (px). */
const STICK_BOTTOM_THRESHOLD = 120;

export function ChatUI({ initialMessages }: { initialMessages: UIMessage[] }) {
  const router = useRouter();
  const [input, setInput] = useState("");
  /** Show "Jump to latest" when user scrolled up during a long reply */
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [streamRecovered, setStreamRecovered] = useState(false);
  const [checkingSavedReply, setCheckingSavedReply] = useState(false);
  const [longWait, setLongWait] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** When true, the latest coach bubble stays pinned to the bottom */
  const stickToBottomRef = useRef(true);
  const messagesRef = useRef(initialMessages);
  const recoveryTokenRef = useRef(0);
  const recoveryKeyRef = useRef<string | null>(null);
  const streamRecoveredRef = useRef(false);
  const lastStreamErrorRef = useRef<unknown>(null);
  const mountedRef = useRef(true);
  const beginRecoveryRef = useRef<(snapshot: UIMessage[]) => void>(() => {});

  function isNearBottom(el: HTMLDivElement): boolean {
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    return distance <= STICK_BOTTOM_THRESHOLD;
  }

  function scrollToBottom(behavior: ScrollBehavior = "auto") {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const near = isNearBottom(el);
    stickToBottomRef.current = near;
    setShowJumpToLatest(!near);
  }

  function jumpToLatest() {
    stickToBottomRef.current = true;
    setShowJumpToLatest(false);
    scrollToBottom("smooth");
  }

  function resizeTextarea() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const max = typeof window !== "undefined" && window.innerWidth < 768 ? 140 : 240;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
  }

  useEffect(() => {
    resizeTextarea();
  }, [input]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function cancelStreamRecovery() {
    recoveryTokenRef.current += 1;
    recoveryKeyRef.current = null;
    streamRecoveredRef.current = false;
    setStreamRecovered(false);
    setCheckingSavedReply(false);
  }

  const transport = useMemo(() => {
    const timeZone =
      typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : undefined;
    return new DefaultChatTransport({
      api: "/api/chat",
      // Send device timezone so the coach knows the athlete's real "today"
      body: timeZone ? { timeZone } : {},
      // Safari can fail a stale keep-alive socket before the POST is sent.
      // Retry that once. A response that already started is not retried.
      fetch: fetchChatWithImmediateRetry,
    });
  }, []);

  const { messages, sendMessage, status, error, setMessages, clearError } = useChat({
    messages: initialMessages,
    transport,
    onError: (streamError) => {
      lastStreamErrorRef.current = streamError;
      // Show the typing indicator on the same paint as the stream error so
      // the red banner does not flash before recovery polling starts.
      if (!isXaiCreditsOrSpendingLimitError(streamError)) {
        setCheckingSavedReply(true);
      }
    },
    onFinish: async ({ messages: finished, isError, isAbort, isDisconnect }) => {
      if (isAbort) return;
      if (isError || isDisconnect) {
        // The stream failed before a complete reply. Drop the partial
        // assistant message so the next send cannot reveal it as history.
        // A network drop can still finish on the server, so poll the saved chat.
        streamRecoveredRef.current = false;
        setStreamRecovered(false);
        const visible = messagesToDisplay(finished, "error");
        setMessages(visible);
        const credits =
          isXaiCreditsOrSpendingLimitError(lastStreamErrorRef.current) ||
          isXaiCreditsOrSpendingLimitError(error);
        if (!(credits && !isDisconnect)) {
          // Compare against the transcript with the partial reply removed so a
          // fully saved assistant still counts as new.
          beginRecoveryRef.current(visible);
        }
        return;
      }
      lastStreamErrorRef.current = null;

      const clientCount = finished.length;
      const lastUser = [...finished].reverse().find((m) => m.role === "user");
      const lastUserText =
        lastUser?.parts
          ?.filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
          .join("\n")
          .trim() ?? "";

      try {
        for (let attempt = 0; attempt < 8; attempt++) {
          await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
          const res = await fetch("/api/chat");
          if (!res.ok) continue;
          const data = (await res.json()) as { messages?: UIMessage[] };
          if (!Array.isArray(data.messages)) continue;

          const server = data.messages;
          const serverHasLastUser =
            !lastUserText ||
            server.some((m) => {
              if (m.role !== "user") return false;
              const t = m.parts
                ?.filter(
                  (p): p is { type: "text"; text: string } => p.type === "text",
                )
                .map((p) => p.text)
                .join("\n")
                .trim();
              return t === lastUserText || t?.includes(lastUserText.slice(0, 200));
            });

          if (serverHasLastUser && server.length >= Math.min(clientCount, 2)) {
            setMessages(server);
            return;
          }
        }
      } catch {
        // non-fatal
      }
    },
  });

  const beginStreamRecovery = useCallback((snapshot: UIMessage[]) => {
    if (streamRecoveredRef.current) return;
    const key = snapshot.map((message) => message.id).join("|");
    if (recoveryKeyRef.current === key) return;
    recoveryKeyRef.current = key;
    const token = ++recoveryTokenRef.current;
    setCheckingSavedReply(true);
    void (async () => {
      const saved = await pollForSavedChatReply({
        snapshot,
        shouldContinue: () =>
          mountedRef.current && recoveryTokenRef.current === token,
        load: async () => {
          const res = await fetch("/api/chat");
          if (!res.ok) return null;
          const data = (await res.json()) as { messages?: UIMessage[] };
          return Array.isArray(data.messages) ? data.messages : null;
        },
      });
      if (!mountedRef.current || recoveryTokenRef.current !== token) return;
      setCheckingSavedReply(false);
      if (!saved) return;
      streamRecoveredRef.current = true;
      setMessages(saved);
      setStreamRecovered(true);
      clearError();
      router.refresh();
    })();
  }, [clearError, router, setMessages]);

  useEffect(() => {
    beginRecoveryRef.current = beginStreamRecovery;
  }, [beginStreamRecovery]);

  const recoverVisibleChat = useCallback(() => {
    const snapshot = messages;
    void (async () => {
      const outcome = await recoverChatOnVisible({
        visibilityState: document.visibilityState,
        clientMessages: snapshot,
        refresh: () => router.refresh(),
        load: async () => {
          const res = await fetch("/api/chat");
          if (!res.ok) return null;
          const data = (await res.json()) as { messages?: UIMessage[] };
          return Array.isArray(data.messages) ? data.messages : null;
        },
      });
      if (!mountedRef.current || !outcome) return;
      recoveryTokenRef.current += 1;
      recoveryKeyRef.current = null;
      setCheckingSavedReply(false);
      setMessages(outcome.messages);
      streamRecoveredRef.current = true;
      setStreamRecovered(true);
      lastStreamErrorRef.current = null;
      clearError();
    })();
  }, [clearError, messages, router, setMessages]);

  useEffect(() => {
    document.addEventListener("visibilitychange", recoverVisibleChat);
    return () => {
      document.removeEventListener("visibilitychange", recoverVisibleChat);
    };
  }, [recoverVisibleChat]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const busy = isCoachTurnBusy(status, checkingSavedReply);
  const creditError = isXaiCreditsOrSpendingLimitError(error);

  useEffect(() => {
    if (!busy) {
      setLongWait(false);
      return;
    }
    const id = window.setTimeout(() => setLongWait(true), 8_000);
    return () => window.clearTimeout(id);
  }, [busy]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const sync = () => {
      document.documentElement.style.setProperty("--vvh", `${viewport.height}px`);
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      document.documentElement.style.removeProperty("--vvh");
    };
  }, []);

  // Plan check-ins and new Strava runs write a coach message in the background.
  // Pick it up while this tab is already open.
  useEffect(() => {
    if (busy) return;
    let cancelled = false;
    const tick = async () => {
      if (document.visibilityState !== "visible" || cancelled) return;
      try {
        const res = await fetch("/api/chat");
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { messages?: UIMessage[] };
        if (!Array.isArray(data.messages) || cancelled) return;
        const merged = mergeBackgroundCoachReply(
          messagesRef.current,
          data.messages,
        );
        if (!merged || cancelled) return;
        setMessages(merged);
      } catch {
        // The next tick will try again.
      }
    };
    const id = window.setInterval(() => {
      void tick();
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [busy, setMessages]);

  useEffect(() => {
    if (status !== "error") return;
    if (
      isXaiCreditsOrSpendingLimitError(error) ||
      isXaiCreditsOrSpendingLimitError(lastStreamErrorRef.current)
    ) {
      recoveryTokenRef.current += 1;
      recoveryKeyRef.current = null;
      setCheckingSavedReply(false);
      return;
    }
    beginRecoveryRef.current(messages);
  }, [status, error, messages]);

  // Auto-follow only if the user hasn't scrolled up to read earlier text
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    // Instant scroll while a reply is still pending so we don't fight touch
    // gestures with "smooth". The bubble itself appears in one shot.
    const behavior: ScrollBehavior = isCoachReplyPending(status)
      ? "auto"
      : "smooth";
    requestAnimationFrame(() => scrollToBottom(behavior));
  }, [messages, status]);

  function sendUserText(text: string) {
    cancelStreamRecovery();
    lastStreamErrorRef.current = null;
    clearError();
    stickToBottomRef.current = true;
    setShowJumpToLatest(false);
    void sendMessage({ text });
  }

  function submitMessage() {
    const text = input.trim();
    if (!text || busy) return;
    sendUserText(text);
    setInput("");
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      scrollToBottom("smooth");
    });
  }

  async function clearChat() {
    if (!confirm("Clear conversation history?")) return;
    cancelStreamRecovery();
    clearError();
    await fetch("/api/chat", { method: "DELETE" });
    setMessages([]);
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Compact header on mobile */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-card-border px-3 py-2.5 sm:px-4 md:px-6 md:py-3">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold sm:text-base">
            Coach
          </h1>
          <p className="hidden text-xs text-muted sm:block">
            Assessment → plans → daily feedback
          </p>
        </div>
        <button
          type="button"
          onClick={clearChat}
          className="min-h-10 shrink-0 rounded-lg px-3 py-2 text-sm text-muted active:bg-white/5 hover:text-danger"
        >
          Clear
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="absolute inset-0 space-y-3 overflow-y-auto overscroll-contain px-3 py-3 touch-pan-y sm:space-y-4 sm:px-4 md:px-6 md:py-4"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        {messages.length === 0 && (
          <div className="mx-auto max-w-md rounded-2xl border border-card-border bg-card/70 p-5 text-center sm:p-6">
            <div className="mb-3 flex justify-center sm:mb-4">
              <AppLogo size={56} />
            </div>
            <h2 className="mb-2 text-base font-semibold sm:text-lg">
              Welcome to Steen Run Club
            </h2>
            <p className="mb-4 text-sm text-muted">
              Your coach is ready. Start with a quick check-in so we can build a
              plan that fits your life.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
              {[
                "I'm new — help me start running 3x/week",
                "I have a half marathon in 12 weeks",
                "My knee niggles on long runs — what should I do?",
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  disabled={busy}
                  onClick={() => sendUserText(suggestion)}
                  className="min-h-11 w-full rounded-xl border border-card-border bg-input-bg px-3 py-2.5 text-left text-sm text-foreground/90 transition active:bg-accent-soft sm:w-auto sm:rounded-full sm:py-1.5 sm:text-xs"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        <ChatRecoveryRegion
          messages={messages}
          status={status}
          error={error}
          checkingSavedReply={checkingSavedReply}
          streamRecovered={streamRecovered}
          creditError={creditError}
          progressNote={
            longWait
              ? "Still working. A full plan can take a minute."
              : "Coach is working"
          }
        />

        <div ref={bottomRef} className="h-1 shrink-0" />
      </div>

      {showJumpToLatest && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-card-border bg-card/95 px-3 py-2 text-xs font-medium text-accent shadow-lg backdrop-blur active:scale-[0.98]"
        >
          Jump to latest
        </button>
      )}
      </div>

      {/* Composer stays above bottom nav on mobile */}
      <form
        className="shrink-0 border-t border-card-border bg-card/80 p-2.5 backdrop-blur-sm sm:p-3 md:p-4"
        onSubmit={(e) => {
          e.preventDefault();
          submitMessage();
        }}
      >
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // Desktop: Enter sends. Mobile: Enter = newline (easier on soft keyboards).
              const isMobile =
                typeof window !== "undefined" && window.innerWidth < 768;
              if (e.key === "Enter" && !e.shiftKey && !isMobile) {
                e.preventDefault();
                if (!busy && input.trim()) submitMessage();
              }
            }}
            disabled={busy}
            rows={1}
            enterKeyHint="send"
            autoComplete="off"
            autoCorrect="on"
            onFocus={() => {
              requestAnimationFrame(() => {
                textareaRef.current?.scrollIntoView({ block: "nearest" });
              });
            }}
            placeholder="Message your coach…"
            className="max-h-[140px] min-h-[48px] min-w-0 flex-1 resize-none overflow-y-auto rounded-2xl border border-card-border bg-input-bg px-3.5 py-3 text-base leading-relaxed outline-none ring-accent/40 placeholder:text-muted/70 focus:ring-2 disabled:opacity-60 sm:max-h-[240px] sm:text-sm md:rounded-xl"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="flex h-12 min-w-12 shrink-0 items-center justify-center rounded-2xl bg-accent px-4 text-sm font-semibold text-black transition active:scale-[0.98] hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-50 md:h-auto md:rounded-xl md:py-3"
          >
            Send
          </button>
        </div>
        <p className="mx-auto mt-1 hidden max-w-3xl text-[11px] text-muted md:block">
          Enter to send · Shift+Enter for a new line
        </p>
      </form>
    </div>
  );
}
