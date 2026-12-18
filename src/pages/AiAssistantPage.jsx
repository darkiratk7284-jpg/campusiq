import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Globe,
  History,
  Loader2,
  MessageSquarePlus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { useAuth } from "../context/useAuth";
import { AlertBanner } from "../components/UI";

const MAX_CHARS = 4000;

const STARTER_PROMPTS = [
  "Explain machine learning and its real-world applications.",
  "What are the latest developments in civil engineering?",
  "Write a Python function for binary search with time complexity.",
  "Explain React hooks (useState and useEffect) with examples.",
];

function createEmptyConversation() {
  return {
    id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: "New Conversation",
    interactionId: null,
    updatedAt: new Date().toISOString(),
    messages: [],
  };
}

function loadUserConversations(uid) {
  if (!uid) return [createEmptyConversation()];
  try {
    const raw = localStorage.getItem(`campusiq_ai_chats_${uid}`);
    if (!raw) return [createEmptyConversation()];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [createEmptyConversation()];
  } catch {
    return [createEmptyConversation()];
  }
}

function renderInlineMarkdown(text) {
  const parts = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+)/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={match.index}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={match.index}
          style={{
            background: "rgba(15, 23, 42, 0.08)",
            padding: "1px 5px",
            borderRadius: 4,
            fontSize: "0.86em",
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else {
      parts.push(
        <a key={match.index} href={token} target="_blank" rel="noreferrer">
          {token}
        </a>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function MarkdownMessage({ content, onCopyCode, copiedCodeKey }) {
  const segments = useMemo(() => {
    const out = [];
    const fence = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let last = 0;
    let match;
    while ((match = fence.exec(content || "")) !== null) {
      if (match.index > last) {
        out.push({ type: "text", value: content.slice(last, match.index) });
      }
      out.push({ type: "code", lang: match[1] || "code", value: match[2].replace(/\n$/, "") });
      last = fence.lastIndex;
    }
    if (last < (content || "").length) {
      out.push({ type: "text", value: content.slice(last) });
    }
    return out;
  }, [content]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {segments.map((seg, idx) => {
        if (seg.type === "code") {
          const codeKey = `${idx}_${seg.value.length}`;
          return (
            <div key={idx} className="ai-code-block">
              <div className="ai-code-header">
                <span>{seg.lang}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: "#cbd5e1", padding: "2px 8px" }}
                  onClick={() => onCopyCode(seg.value, codeKey)}
                >
                  {copiedCodeKey === codeKey ? <Check size={13} /> : <Copy size={13} />}
                  {copiedCodeKey === codeKey ? "Copied" : "Copy"}
                </button>
              </div>
              <pre>
                <code>{seg.value}</code>
              </pre>
            </div>
          );
        }

        return seg.value.split("\n").map((line, lIdx) => {
          const trimmed = line.trim();
          if (!trimmed) return <div key={`${idx}_${lIdx}`} style={{ height: 4 }} />;
          if (trimmed.startsWith("### ")) {
            return (
              <h4 key={`${idx}_${lIdx}`} style={{ margin: "6px 0 2px", fontSize: "0.96rem" }}>
                {renderInlineMarkdown(trimmed.slice(4))}
              </h4>
            );
          }
          if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
            const stripped = trimmed.replace(/^#+\s*/, "");
            return (
              <h3 key={`${idx}_${lIdx}`} style={{ margin: "6px 0 2px", fontSize: "1.02rem" }}>
                {renderInlineMarkdown(stripped)}
              </h3>
            );
          }
          if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
            return (
              <div key={`${idx}_${lIdx}`} style={{ paddingLeft: 14, display: "flex", gap: 6 }}>
                <span>•</span>
                <span>{renderInlineMarkdown(trimmed.slice(2))}</span>
              </div>
            );
          }
          return (
            <p key={`${idx}_${lIdx}`} style={{ margin: 0 }}>
              {renderInlineMarkdown(line)}
            </p>
          );
        });
      })}
    </div>
  );
}

export default function AiAssistantPage() {
  const { firebaseUser, userProfile } = useAuth();
  const uid = userProfile?.uid;

  const [conversations, setConversations] = useState(() => loadUserConversations(uid));
  const [activeId, setActiveId] = useState(() => loadUserConversations(uid)[0]?.id || "");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const [copiedCodeKey, setCopiedCodeKey] = useState("");

  const abortRef = useRef(null);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    if (!uid) return;
    try {
      localStorage.setItem(`campusiq_ai_chats_${uid}`, JSON.stringify(conversations.slice(0, 25)));
    } catch {
      // Ignore storage quota errors
    }
  }, [conversations, uid]);

  const activeChat = useMemo(
    () => conversations.find((c) => c.id === activeId) || conversations[0],
    [conversations, activeId]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeChat?.messages?.length, sending]);

  function startNewChat() {
    if (sending) return;
    const next = createEmptyConversation();
    setConversations((prev) => [next, ...prev]);
    setActiveId(next.id);
    setError("");
    setShowHistoryMobile(false);
  }

  function clearCurrentChat() {
    if (sending || !activeChat) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeChat.id
          ? { ...c, title: "New Conversation", interactionId: null, messages: [] }
          : c
      )
    );
    setError("");
  }

  function deleteChat(chatId) {
    if (sending) return;
    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== chatId);
      const nextList = remaining.length > 0 ? remaining : [createEmptyConversation()];
      if (activeId === chatId) setActiveId(nextList[0].id);
      return nextList;
    });
  }

  async function sendPrompt(promptText) {
    const trimmed = promptText.trim();
    if (!trimmed || sending || !firebaseUser) return;
    if (trimmed.length > MAX_CHARS) {
      setError(`Message exceeds ${MAX_CHARS} characters.`);
      return;
    }

    setError("");
    setInput("");
    setSending(true);

    const targetChatId = activeChat.id;
    const previousInteractionId = activeChat.interactionId || null;
    const userMsg = {
      id: `u_${crypto.randomUUID()}`,
      role: "user",
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === targetChatId
          ? {
              ...c,
              title: c.messages.length === 0 ? trimmed.slice(0, 42) : c.title,
              updatedAt: new Date().toISOString(),
              messages: [...c.messages, userMsg],
            }
          : c
      )
    );

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const idToken = await firebaseUser.getIdToken();
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          message: trimmed,
          previousInteractionId,
        }),
        signal: controller.signal,
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || `Request failed (${resp.status})`);
      }

      const aiMsg = {
        id: `a_${crypto.randomUUID()}`,
        role: "assistant",
        text: data.text,
        searchUsed: Boolean(data.searchUsed),
        searchNote: data.searchNote || "",
        citations: Array.isArray(data.citations) ? data.citations : [],
        model: data.model || "",
        timestamp: new Date().toISOString(),
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetChatId
            ? {
                ...c,
                interactionId: data.interactionId || c.interactionId,
                updatedAt: new Date().toISOString(),
                messages: [...c.messages, aiMsg],
              }
            : c
        )
      );
    } catch (err) {
      const errMsg =
        err.name === "AbortError"
          ? "Generation stopped."
          : err.message || "Failed to reach Gemini AI endpoint.";
      setError(errMsg);
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetChatId
            ? {
                ...c,
                messages: [
                  ...c.messages,
                  {
                    id: `e_${crypto.randomUUID()}`,
                    role: "error",
                    text: errMsg,
                    retryPrompt: trimmed,
                    timestamp: new Date().toISOString(),
                  },
                ],
              }
            : c
        )
      );
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleCopy(text, id, isCode = false) {
    navigator.clipboard?.writeText(text);
    if (isCode) {
      setCopiedCodeKey(id);
      setTimeout(() => setCopiedCodeKey(""), 1500);
    } else {
      setCopiedId(id);
      setTimeout(() => setCopiedId(""), 1500);
    }
  }

  return (
    <div className="ai-shell">
      <aside className={`ai-history-panel ${showHistoryMobile ? "" : "hidden-mobile"}`}>
        <div style={{ padding: 14, borderBottom: "1px solid var(--border)", display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={startNewChat}
            disabled={sending}
          >
            <MessageSquarePlus size={16} /> New Chat
          </button>
        </div>

        <div className="ai-history-list">
          {conversations.map((chat) => (
            <div
              key={chat.id}
              className={`ai-history-item ${chat.id === activeChat?.id ? "active" : ""}`}
              onClick={() => {
                setActiveId(chat.id);
                setShowHistoryMobile(false);
              }}
            >
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontSize: "0.86rem",
                  flex: 1,
                }}
              >
                {chat.title}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: "3px 5px" }}
                onClick={(e) => {
                  e.stopPropagation();
                  deleteChat(chat.id);
                }}
                aria-label="Delete conversation"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      <section className="ai-chat-panel">
        <div
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Sparkles size={19} color="var(--primary)" />
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.98rem" }}>CampusIQ Gemini AI Assistant</div>
              <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                General AI, Research, Coding &amp; Live Google Search Grounding
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowHistoryMobile((v) => !v)}
            >
              <History size={14} /> History
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={clearCurrentChat}
              disabled={sending || !activeChat?.messages?.length}
            >
              <Trash2 size={14} /> Clear
            </button>
          </div>
        </div>

        {error && (
          <div style={{ padding: "10px 16px 0" }}>
            <AlertBanner type="danger" message={error} onClose={() => setError("")} />
          </div>
        )}

        <div className="ai-messages">
          {!activeChat?.messages?.length ? (
            <div style={{ margin: "auto", maxWidth: 620, textAlign: "center", padding: 16 }}>
              <Sparkles size={36} color="var(--primary)" style={{ marginBottom: 10 }} />
              <h2 style={{ margin: "0 0 6px", fontSize: "1.15rem" }}>
                Ask anything — powered by Gemini &amp; Google Search
              </h2>
              <p style={{ margin: "0 0 18px", fontSize: "0.88rem", color: "var(--text-muted)" }}>
                Ask academic questions, debug code, solve math problems, or research current topics with real citations.
              </p>
              <div style={{ display: "grid", gap: 8 }}>
                {STARTER_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="btn btn-secondary"
                    style={{ justifyContent: "flex-start", whiteSpace: "normal", textAlign: "left" }}
                    onClick={() => sendPrompt(p)}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            activeChat.messages.map((msg) => {
              if (msg.role === "error") {
                return (
                  <div key={msg.id} className="alert alert-danger" style={{ alignSelf: "flex-start" }}>
                    <div style={{ flex: 1 }}>
                      <div>{msg.text}</div>
                      {msg.retryPrompt && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ marginTop: 8 }}
                          onClick={() => sendPrompt(msg.retryPrompt)}
                          disabled={sending}
                        >
                          <RotateCcw size={13} /> Retry
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className={`ai-msg ${msg.role}`}>
                  {msg.role === "user" ? (
                    <div style={{ whiteSpace: "pre-wrap" }}>{msg.text}</div>
                  ) : (
                    <>
                      <MarkdownMessage
                        content={msg.text}
                        onCopyCode={(code, k) => handleCopy(code, k, true)}
                        copiedCodeKey={copiedCodeKey}
                      />

                      {msg.searchUsed ? (
                        <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 6 }}>
                          <span className="badge badge-info">
                            <Globe size={12} /> Grounded with Google Search
                          </span>
                        </div>
                      ) : msg.searchNote ? (
                        <div style={{ marginTop: 10, fontSize: "0.75rem", color: "var(--text-subtle)" }}>
                          {msg.searchNote}
                        </div>
                      ) : null}

                      {msg.citations?.length > 0 && (
                        <div
                          style={{
                            marginTop: 10,
                            paddingTop: 8,
                            borderTop: "1px solid var(--border)",
                            fontSize: "0.8rem",
                          }}
                        >
                          <strong style={{ display: "block", marginBottom: 4 }}>Sources:</strong>
                          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            {msg.citations.map((c, i) => (
                              <a key={i} href={c.url} target="_blank" rel="noreferrer">
                                [{i + 1}] {c.title || c.url}
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  <div
                    style={{
                      marginTop: 6,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      fontSize: "0.72rem",
                      opacity: 0.78,
                    }}
                  >
                    <span>{new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                    {msg.role === "assistant" && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: "2px 6px", fontSize: "0.73rem" }}
                        onClick={() => handleCopy(msg.text, msg.id)}
                      >
                        {copiedId === msg.id ? <Check size={12} /> : <Copy size={12} />}
                        {copiedId === msg.id ? "Copied" : "Copy"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="ai-msg assistant" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
              <span>Thinking &amp; checking Google Search...</span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <form
          className="ai-composer"
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
        >
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
            <textarea
              className="textarea"
              rows={2}
              placeholder="Ask anything... (Enter to send, Shift+Enter for new line)"
              value={input}
              maxLength={MAX_CHARS}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendPrompt(input);
                }
              }}
              style={{ minHeight: 52, flex: 1 }}
            />
            {sending ? (
              <button type="button" className="btn btn-danger" onClick={handleStop}>
                <Square size={15} /> Stop
              </button>
            ) : (
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!input.trim()}
              >
                <Send size={15} /> Send
              </button>
            )}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.74rem", color: "var(--text-subtle)" }}>
            <span>For personal marks, attendance, or timetable, use your CampusIQ dashboard tabs.</span>
            <span className="tabular">
              {input.length}/{MAX_CHARS}
            </span>
          </div>
        </form>
      </section>
    </div>
  );
}
