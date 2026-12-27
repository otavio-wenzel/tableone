"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AwardBadge } from "./AwardBadge";
import type { BestAwardBadge } from "@/lib/awards-constants";
import { formatFriendCode } from "@/lib/auth/nick";

interface ChatMessageItem {
  id: string;
  content: string;
  mentionedPlayerIds: string[];
  createdAt: string;
  sender: {
    playerId: string;
    displayNick: string;
    isAdmin: boolean;
    bestAward: BestAwardBadge | null;
  };
}

interface MentionOption {
  playerId: string;
  displayNick: string;
}

interface ChatResponse {
  enabled: boolean;
  expired: boolean;
  chatExpiresAt: string | null;
  canPost: boolean;
  isAdmin: boolean;
  myPlayerId: string | null;
  myFriendCode: string | null;
  messages: ChatMessageItem[];
  mentions: MentionOption[];
}

interface TournamentChatPanelProps {
  slug: string;
}

function extractFriendCodeDigits(text: string): string | null {
  const match = text.match(/(?:\d[\s-]?){12}/);
  if (!match) return null;
  const digits = match[0].replace(/\D/g, "");
  return digits.length === 12 ? digits : null;
}

export function TournamentChatPanel({ slug }: TournamentChatPanelProps) {
  const [chat, setChat] = useState<ChatResponse | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadChat = useCallback(async () => {
    try {
      const res = await fetch(`/api/tournaments/${slug}/chat`);
      if (!res.ok) return;
      const json: ChatResponse = await res.json();
      setChat(json);
    } catch {
      // Silencia erro transitório de polling
    }
  }, [slug]);

  useEffect(() => {
    loadChat();
    const timer = setInterval(loadChat, 4000);
    return () => clearInterval(timer);
  }, [loadChat]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat?.messages.length]);

  // Autocomplete para @nick no final do texto digitado
  const mentionSuggestions = useMemo(() => {
    if (!chat) return [];
    const match = text.match(/@([a-zA-Z0-9]*)$/);
    if (!match) return [];
    const query = match[1].toLowerCase();
    return chat.mentions
      .filter((m) => m.displayNick.toLowerCase().includes(query))
      .slice(0, 6);
  }, [text, chat]);

  function applyMention(nick: string) {
    setText((prev) => prev.replace(/@([a-zA-Z0-9]*)$/, `@${nick} `));
  }

  async function sendContent(contentToSend: string) {
    if (!contentToSend.trim()) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: contentToSend.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Erro ao enviar mensagem.");
        return;
      }
      setText("");
      await loadChat();
    } catch {
      setError("Erro de conexão ao enviar mensagem.");
    } finally {
      setSending(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await sendContent(text);
  }

  async function handleSendMyCode() {
    if (!chat?.myFriendCode) return;
    const formatted = formatFriendCode(chat.myFriendCode) ?? chat.myFriendCode;
    await sendContent(`Meu código de amizade: ${formatted}`);
  }

  async function handleCopyCode(msgId: string, digits: string) {
    try {
      await navigator.clipboard.writeText(digits);
      setCopiedId(msgId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Fallback silencioso
    }
  }

  if (!chat || !chat.enabled) return null;

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            💬 Chat do Torneio
            {!chat.expired && (
              <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                Ao vivo
              </span>
            )}
          </h2>
          <p className="text-xs text-zinc-400">
            Use <span className="font-mono text-emerald-300">@nick</span> para chamar seu adversário e compartilhar seu código de amizade.
            {chat.chatExpiresAt && (
              <>
                {" "}
                · Expira em{" "}
                {new Date(chat.chatExpiresAt).toLocaleDateString("pt-BR")}
              </>
            )}
          </p>
        </div>

        {chat.isAdmin && !chat.expired && (
          <a
            href={`/api/tournaments/${slug}/chat/export`}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-emerald-500"
          >
            ⬇ Exportar Chat (.json)
          </a>
        )}
      </div>

      {chat.expired ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-center text-sm text-zinc-500">
          O chat deste torneio foi removido automaticamente após 7 dias do encerramento.
        </div>
      ) : (
        <>
          <div className="max-h-80 overflow-y-auto space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
            {chat.messages.length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-500">
                Nenhuma mensagem ainda. Chame seu adversário com @nick!
              </p>
            ) : (
              chat.messages.map((m) => {
                const mentionsMe =
                  chat.myPlayerId !== null &&
                  m.mentionedPlayerIds.includes(chat.myPlayerId);
                const detectedCode = extractFriendCodeDigits(m.content);

                return (
                  <div
                    key={m.id}
                    className={`rounded-lg border px-3 py-2 text-sm space-y-1 ${
                      mentionsMe
                        ? "border-amber-400/50 bg-amber-500/10"
                        : "border-zinc-800/80 bg-zinc-900/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/players/${encodeURIComponent(m.sender.displayNick)}`}
                          className="font-bold text-zinc-100 hover:text-emerald-300"
                        >
                          {m.sender.displayNick}
                        </Link>
                        <AwardBadge award={m.sender.bestAward} />
                        {m.sender.isAdmin && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            ADMIN
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-zinc-500">
                        {new Date(m.createdAt).toLocaleTimeString("pt-BR", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>

                    <p className="text-zinc-200 whitespace-pre-wrap break-words text-xs sm:text-sm">
                      {m.content}
                    </p>

                    {detectedCode && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => handleCopyCode(m.id, detectedCode)}
                          className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20"
                        >
                          {copiedId === m.id
                            ? "✔ Código copiado!"
                            : `📋 Copiar código (${formatFriendCode(detectedCode)})`}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {chat.canPost ? (
            <div className="space-y-2">
              {mentionSuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {mentionSuggestions.map((opt) => (
                    <button
                      key={opt.playerId}
                      type="button"
                      onClick={() => applyMention(opt.displayNick)}
                      className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
                    >
                      @{opt.displayNick}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleSubmit} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={text}
                  maxLength={500}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Digite uma mensagem ou @nick para chamar seu adversário..."
                  className="flex-1 min-w-56 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />

                {chat.myFriendCode && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={handleSendMyCode}
                    className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
                  >
                    📤 Enviar meu código
                  </button>
                )}

                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  Enviar
                </button>
              </form>

              {!chat.myFriendCode && (
                <p className="text-[11px] text-zinc-500">
                  Dica: cadastre seu Código de Amizade no seu perfil para enviá-lo aqui com 1 clique.
                </p>
              )}

              {error && (
                <p className="text-xs text-red-400">{error}</p>
              )}
            </div>
          ) : (
            <p className="text-xs text-zinc-500">
              Apenas participantes inscritos com conta (ou admins) podem enviar mensagens neste chat.
            </p>
          )}
        </>
      )}
    </section>
  );
}