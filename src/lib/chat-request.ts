import type { UIMessage } from "ai";
import { MAX_CHAT_MESSAGES, MAX_CHAT_TEXT_CHARS } from "@/lib/validation";

export function extractUserText(message: UIMessage): string {
  if (!message.parts?.length) return "";
  return message.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n")
    .slice(0, MAX_CHAT_TEXT_CHARS);
}

/**
 * Build conversation from DB history plus only the newest user turn.
 * A client-supplied transcript is not trusted as history.
 */
export function resolveMessages(
  previous: UIMessage[],
  body: { messages?: UIMessage[]; message?: UIMessage },
): UIMessage[] | { error: string } {
  if (body.message && body.message.role === "user") {
    const text = extractUserText(body.message);
    if (!text.trim()) return { error: "Empty message" };
    return [
      ...previous.slice(-(MAX_CHAT_MESSAGES - 1)),
      {
        id: body.message.id || crypto.randomUUID(),
        role: "user",
        parts: [{ type: "text", text }],
      },
    ];
  }

  if (Array.isArray(body.messages) && body.messages.length > 0) {
    const last = body.messages[body.messages.length - 1];
    if (!last || last.role !== "user") {
      return { error: "Last message must be from the user" };
    }
    const text = extractUserText(last);
    if (!text.trim()) return { error: "Empty message" };

    return [
      ...previous.slice(-(MAX_CHAT_MESSAGES - 1)),
      {
        id: last.id || crypto.randomUUID(),
        role: "user",
        parts: [{ type: "text", text }],
      },
    ];
  }

  return { error: "No messages provided" };
}
