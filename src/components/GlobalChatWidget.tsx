"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useAccountMode } from "./AccountModeContext";
import { AwardBadge } from "./AwardBadge";
import type { BestAwardBadge } from "@/lib/awards-constants";
import { formatFriendCode } from "@/lib/auth/nick";

interface ActiveChatSummary {
  tournamentId: string;
  slug: string;
  name: string;
  status: string;
  isAdmin: boolean;
  messageCount: number;
  lastMessageAt: string | null;
  lastMessageSenderId: string | null;
  lastMessagePreview: string | null;
}

interface ChatMessageItem {
  id: string;
  content: string;
  isSystem?: boolean;
  mentionedPlayerIds: string[];
  createdAt: string;
  sender: {
    playerId: string | null;
    displayNick: string;
    isAdmin: boolean;
    isSystem?: boolean;
    bestAward: BestAwardBadge | null;
  };
}

interface ChatRoomData {
  enabled: boolean;
  expired: boolean;
  tournamentStatus?: string;
  isPreStartAdminOnly?: boolean;
  canPost: boolean;
  isAdmin: boolean;
  myPlayerId: string | null;
  myFriendCode: string | null;
  messages: ChatMessageItem[];
  mentions: Array<{ playerId: string; displayNick: string }>;
}

const BUBBLE_POS_KEY = "tableone_chat_bubble_pos";
const LAST_READ_KEY = "tableone_chat_last_read";

export function dispatchOpenGlobalChat(slug?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("tableone:open-chat", { detail: { slug: slug ?? null } })
  );
}

function extractFriendCodeDigits(text: string): string | null {
  const match = text.match(/(?:\d[\s-]?){12}/);
  if (!match) return null;
  const digits = match[0].replace(/\D/g, "");
  return digits.length === 12 ? digits : null;
}

function loadLastReadMap(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(LAST_READ_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    return {};
  }
}

function saveLastReadTimestamp(tournamentId: string, ts: number) {
  try {
    const map = loadLastReadMap();
    map[tournamentId] = Math.max(map[tournamentId] ?? 0, ts);
    window.localStorage.setItem(LAST_READ_KEY, JSON.stringify(map));
  } catch {
    // ignora
  }
}

function clampBubblePosition(x: number, y: number) {
  if (typeof window === "undefined") return { x, y };
  const isMobile = window.innerWidth < 768;
  const size = 56;
  const margin = 14;
  const topLimit = 68;
  const bottomReserved = isMobile ? 84 : 20;
  const maxX = Math.max(margin, window.innerWidth - size - margin);
  const maxY = Math.max(topLimit, window.innerHeight - size - bottomReserved);
  return {
    x: Math.min(Math.max(margin, x), maxX),
    y: Math.min(Math.max(topLimit, y), maxY),
  };
}

export function GlobalChatWidget() {
  const { session, updatePreferences } = useAccountMode();
  const prefs = session.preferences;

  const [activeChats, setActiveChats] = useState<ActiveChatSummary[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [room, setRoom] = useState<ChatRoomData | null>(null);
  const [lastReadMap, setLastReadMap] = useState<Record<string, number>>({});

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLastReadMap(loadLastReadMap());
    const initPosition = () => {
      const isMobile = window.innerWidth < 768;
      const defaultX = window.innerWidth - 56 - 16;
      const defaultY = window.innerHeight - 56 - (isMobile ? 84 : 20);
      try {
        const saved = window.localStorage.getItem(BUBBLE_POS_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as { x: number; y: number };
          setPos(clampBubblePosition(parsed.x, parsed.y));
          return;
        }
      } catch {
        // ignora
      }
      setPos(clampBubblePosition(defaultX, defaultY));
    };

    initPosition();
    const handleResize = () => {
      setPos((prev) => (prev ? clampBubblePosition(prev.x, prev.y) : null));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const mutedSet = useMemo(
    () => new Set(prefs.mutedTournamentIds),
    [prefs.mutedTournamentIds]
  );

  const loadActiveChats = useCallback(async () => {
    if (!session.authenticated || !prefs.chatsEnabled) {
      setActiveChats([]);
      return;
    }
    try {
      const res = await fetch("/api/chat/active");
      if (!res.ok) return;
      const json = await res.json();
      const list: ActiveChatSummary[] = json.chats ?? [];
      setActiveChats(list);
      setSelectedSlug((prev) => {
        if (prev && list.some((c) => c.slug === prev)) return prev;
        const firstUnmuted = list.find((c) => !mutedSet.has(c.tournamentId));
        return firstUnmuted?.slug ?? list[0]?.slug ?? null;
      });
    } catch {
      // ignora falha transitória
    }
  }, [session.authenticated, prefs.chatsEnabled, mutedSet]);

  useEffect(() => {
    loadActiveChats();
    if (!session.authenticated || !prefs.chatsEnabled) return;
    const timer = setInterval(loadActiveChats, 8000);
    return () => clearInterval(timer);
  }, [loadActiveChats, session.authenticated, prefs.chatsEnabled]);

  useEffect(() => {
    function handleOpenEvent(e: Event) {
      const detail = (e as CustomEvent<{ slug?: string | null }>).detail;
      if (detail?.slug) {
        setSelectedSlug(detail.slug);
      }
      setDrawerOpen(true);
      if (!prefs.chatsEnabled) {
        updatePreferences({ chatsEnabled: true, chatBubbleVisible: true });
      } else if (!prefs.chatBubbleVisible) {
        updatePreferences({ chatBubbleVisible: true });
      }
      loadActiveChats();
    }
    window.addEventListener("tableone:open-chat", handleOpenEvent);
    return () =>
      window.removeEventListener("tableone:open-chat", handleOpenEvent);
  }, [
    prefs.chatsEnabled,
    prefs.chatBubbleVisible,
    updatePreferences,
    loadActiveChats,
  ]);

  const selectedChatSummary = useMemo(
    () => activeChats.find((c) => c.slug === selectedSlug) ?? null,
    [activeChats, selectedSlug]
  );

  const loadRoom = useCallback(async () => {
    if (!drawerOpen || !selectedSlug) return;
    try {
      const res = await fetch(`/api/tournaments/${selectedSlug}/chat`);
      if (!res.ok) return;
      const json: ChatRoomData = await res.json();
      setRoom(json);

      if (selectedChatSummary) {
        const latestMsg = json.messages[json.messages.length - 1];
        const ts = latestMsg
          ? new Date(latestMsg.createdAt).getTime()
          : Date.now();
        saveLastReadTimestamp(selectedChatSummary.tournamentId, ts);
        setLastReadMap(loadLastReadMap());
      }
    } catch {
      // silencia polling
    }
  }, [drawerOpen, selectedSlug, selectedChatSummary]);

  useEffect(() => {
    if (!drawerOpen || !selectedSlug) return;
    loadRoom();
    const timer = setInterval(loadRoom, 4000);
    return () => clearInterval(timer);
  }, [drawerOpen, selectedSlug, loadRoom]);

  useEffect(() => {
    if (drawerOpen) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [room?.messages.length, drawerOpen]);

  const unreadByTournamentId = useMemo(() => {
    const map: Record<string, boolean> = {};
    const myId = session.player?.id ?? null;

    for (const c of activeChats) {
      if (mutedSet.has(c.tournamentId)) {
        map[c.tournamentId] = false;
        continue;
      }
      if (!c.lastMessageAt) {
        map[c.tournamentId] = false;
        continue;
      }
      if (myId && c.lastMessageSenderId && c.lastMessageSenderId === myId) {
        map[c.tournamentId] = false;
        continue;
      }
      const msgTime = new Date(c.lastMessageAt).getTime();
      const readTime = lastReadMap[c.tournamentId] ?? 0;
      map[c.tournamentId] = msgTime > readTime;
    }
    return map;
  }, [activeChats, mutedSet, lastReadMap, session.player?.id]);

  const hasAnyUnread = useMemo(
    () => Object.values(unreadByTournamentId).some(Boolean),
    [unreadByTournamentId]
  );

  const mentionSuggestions = useMemo(() => {
    if (!room) return [];
    const match = text.match(/@([a-zA-Z0-9]*)$/);
    if (!match) return [];
    const q = match[1].toLowerCase();
    return room.mentions
      .filter((m) => m.displayNick.toLowerCase().includes(q))
      .slice(0, 5);
  }, [text, room]);

  async function sendContent(contentToSend: string) {
    if (!selectedSlug || !contentToSend.trim()) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/tournaments/${selectedSlug}/chat`, {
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
      await loadRoom();
      await loadActiveChats();
    } catch {
      setError("Erro de conexão.");
    } finally {
      setSending(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await sendContent(text);
  }

  async function handleCopyCode(msgId: string, digits: string) {
    try {
      await navigator.clipboard.writeText(digits);
      setCopiedId(msgId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignora
    }
  }

  function handlePointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (!pos) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      dragRef.current.moved = true;
    }
    const next = clampBubblePosition(
      dragRef.current.originX + dx,
      dragRef.current.originY + dy
    );
    setPos(next);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLButtonElement>) {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    const wasDrag = dragRef.current.moved;
    dragRef.current = null;

    if (wasDrag && pos) {
      const snapX =
        pos.x + 28 < window.innerWidth / 2
          ? 14
          : window.innerWidth - 56 - 14;
      const snapped = clampBubblePosition(snapX, pos.y);
      setPos(snapped);
      try {
        window.localStorage.setItem(BUBBLE_POS_KEY, JSON.stringify(snapped));
      } catch {
        // ignora
      }
    } else {
      setDrawerOpen(true);
    }
  }

  if (!session.authenticated || !prefs.chatsEnabled) return null;

  if (!drawerOpen && (!prefs.chatBubbleVisible || activeChats.length === 0)) {
    return null;
  }

  const isSelectedMuted = selectedChatSummary
    ? mutedSet.has(selectedChatSummary.tournamentId)
    : false;

  return (
    <>
      {!drawerOpen && prefs.chatBubbleVisible && pos && (
        <div
          style={{ left: pos.x, top: pos.y }}
          className="fixed z-50 select-none touch-none"
        >
          <div className="relative">
            <button
              type="button"
              aria-label="Ocultar balão de chat"
              title="Fechar balão (reative no menu da conta)"
              onClick={(e) => {
                e.stopPropagation();
                updatePreferences({ chatBubbleVisible: false });
              }}
              className="absolute -left-1.5 -top-1.5 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 text-[10px] font-bold text-zinc-300 shadow hover:border-red-400 hover:bg-red-500/20 hover:text-red-200"
            >
              ✕
            </button>

            {hasAnyUnread && (
              <span
                aria-label="Novas mensagens"
                className="pointer-events-none absolute -right-0.5 -top-0.5 z-10 flex h-3.5 w-3.5"
              >
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-zinc-950 bg-red-500" />
              </span>
            )}

            <button
              type="button"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              aria-label="Abrir chat dos torneios"
              className="flex h-14 w-14 items-center justify-center rounded-full border border-emerald-400/50 bg-zinc-900/95 text-emerald-300 shadow-2xl shadow-black/70 backdrop-blur-md transition-transform active:scale-95 hover:border-emerald-300"
            >
              <svg
                className="h-6 w-6"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {drawerOpen && (
        <div
          role="dialog"
          aria-label="Chats ativos de torneios"
          className="fixed bottom-20 right-3 left-3 sm:left-auto sm:right-5 sm:bottom-5 z-50 flex h-[70vh] max-h-[540px] sm:w-[600px] flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950/95 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-bold text-emerald-300">
                💬 Chats dos Torneios
              </span>
              <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                {activeChats.length} ativo(s)
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Minimizar para balão"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg px-2 py-1 text-xs font-bold text-zinc-300 hover:bg-zinc-800"
              >
                —
              </button>
              <button
                type="button"
                title="Fechar chat e ocultar balão"
                onClick={() => {
                  setDrawerOpen(false);
                  updatePreferences({ chatBubbleVisible: false });
                }}
                className="rounded-lg px-2 py-1 text-xs font-bold text-zinc-400 hover:bg-red-500/15 hover:text-red-300"
              >
                ✕
              </button>
            </div>
          </div>

          {activeChats.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-zinc-400">
              <p>Nenhum chat de torneio ativo no momento.</p>
              <p className="text-[11px] text-zinc-500">
                Quando você participar ou administrar torneios com chat habilitado, eles aparecerão automaticamente aqui.
              </p>
            </div>
          ) : (
            <div className="flex flex-1 min-h-0 flex-col sm:flex-row">
              <aside className="flex sm:w-44 shrink-0 gap-1 overflow-x-auto sm:overflow-y-auto sm:flex-col border-b sm:border-b-0 sm:border-r border-zinc-800 bg-zinc-900/50 p-2 [color-scheme:dark]">
                {activeChats.map((c) => {
                  const selected = c.slug === selectedSlug;
                  const muted = mutedSet.has(c.tournamentId);
                  const unread = unreadByTournamentId[c.tournamentId];

                  return (
                    <button
                      key={c.tournamentId}
                      type="button"
                      onClick={() => {
                        setSelectedSlug(c.slug);
                        setError(null);
                      }}
                      className={`relative flex shrink-0 sm:shrink items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-left text-xs transition ${
                        selected
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-100"
                          : "border-transparent bg-zinc-950/60 text-zinc-300 hover:border-zinc-700"
                      } ${muted ? "opacity-55" : ""}`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold max-w-28 sm:max-w-full">
                          {c.name}
                        </p>
                        <p className="text-[10px] text-zinc-500 truncate">
                          {muted ? "Desativado" : `${c.messageCount} msg`}
                        </p>
                      </div>

                      {unread && (
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
                      )}
                    </button>
                  );
                })}
              </aside>

              <div className="flex flex-1 min-w-0 min-h-0 flex-col">
                {selectedChatSummary && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-3 py-2 text-xs">
                    <Link
                      href={`/tournaments/${selectedChatSummary.slug}`}
                      onClick={() => setDrawerOpen(false)}
                      className="font-bold text-zinc-100 hover:text-emerald-300 truncate"
                    >
                      {selectedChatSummary.name} →
                    </Link>

                    <button
                      type="button"
                      onClick={() =>
                        updatePreferences(
                          isSelectedMuted
                            ? {
                                unmuteTournamentId:
                                  selectedChatSummary.tournamentId,
                              }
                            : {
                                muteTournamentId:
                                  selectedChatSummary.tournamentId,
                              }
                        )
                      }
                      className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
                        isSelectedMuted
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : "border-zinc-700 text-zinc-400 hover:border-red-400 hover:text-red-300"
                      }`}
                    >
                      {isSelectedMuted
                        ? "Reativar este chat"
                        : "Desativar este chat"}
                    </button>
                  </div>
                )}

                {isSelectedMuted ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-zinc-400">
                    <p>Você desativou o chat deste torneio.</p>
                    <p className="text-[11px] text-zinc-500">
                      Novos torneios que você entrar continuarão com o chat ativo por padrão.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex-1 overflow-y-auto space-y-2 p-3 [color-scheme:dark]">
                      {!room ? (
                        <p className="py-8 text-center text-xs text-zinc-500">
                          Carregando mensagens...
                        </p>
                      ) : room.messages.length === 0 ? (
                        <p className="py-8 text-center text-xs text-zinc-500">
                          {room.isPreStartAdminOnly
                            ? "Nenhum aviso ainda. Administradores podem usar @nick para notificar inscritos antes do início."
                            : "Nenhuma mensagem ainda. Use @nick para chamar seu adversário!"}
                        </p>
                      ) : (
                        room.messages.map((m) => {
                          if (m.isSystem || m.sender.isSystem || !m.sender.playerId) {
                            return (
                              <div
                                key={m.id}
                                className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-300">
                                    <span>⚡ Table One</span>
                                    <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-emerald-200">
                                      Sistema
                                    </span>
                                  </span>
                                  <span className="text-[10px] text-emerald-300/70 shrink-0">
                                    {new Date(m.createdAt).toLocaleTimeString(
                                      "pt-BR",
                                      { hour: "2-digit", minute: "2-digit" }
                                    )}
                                  </span>
                                </div>
                                <p className="text-emerald-100 whitespace-pre-wrap break-words">
                                  {m.content}
                                </p>
                              </div>
                            );
                          }

                          const mentionsMe =
                            room.myPlayerId !== null &&
                            m.mentionedPlayerIds.includes(room.myPlayerId);
                          const detectedCode = extractFriendCodeDigits(
                            m.content
                          );

                          return (
                            <div
                              key={m.id}
                              className={`rounded-xl border px-2.5 py-2 text-xs space-y-1 ${
                                mentionsMe
                                  ? "border-amber-400/50 bg-amber-500/10"
                                  : "border-zinc-800/80 bg-zinc-900/70"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Link
                                    href={`/players/${encodeURIComponent(
                                      m.sender.displayNick
                                    )}`}
                                    onClick={() => setDrawerOpen(false)}
                                    className="font-bold text-zinc-100 hover:text-emerald-300 truncate"
                                  >
                                    {m.sender.displayNick}
                                  </Link>
                                  <AwardBadge award={m.sender.bestAward} />
                                  {m.sender.isAdmin && (
                                    <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold text-emerald-300">
                                      ADMIN
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] text-zinc-500 shrink-0">
                                  {new Date(m.createdAt).toLocaleTimeString(
                                    "pt-BR",
                                    { hour: "2-digit", minute: "2-digit" }
                                  )}
                                </span>
                              </div>

                              <p className="text-zinc-200 whitespace-pre-wrap break-words">
                                {m.content}
                              </p>

                              {detectedCode && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyCode(m.id, detectedCode)
                                  }
                                  className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/20"
                                >
                                  {copiedId === m.id
                                    ? "✔ Código copiado!"
                                    : `📋 Copiar ${formatFriendCode(detectedCode)}`}
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                      <div ref={bottomRef} />
                    </div>

                    {room?.canPost ? (
                      <div className="border-t border-zinc-800 bg-zinc-900/60 p-2.5 space-y-1.5">
                        {room.isPreStartAdminOnly && room.isAdmin && (
                          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
                            📢 Pré-torneio: apenas administradores podem escrever até o torneio iniciar. Use @nick para cobrar cadastros de Show 6.
                          </p>
                        )}

                        {mentionSuggestions.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {mentionSuggestions.map((opt) => (
                              <button
                                key={opt.playerId}
                                type="button"
                                onClick={() =>
                                  setText((prev) =>
                                    prev.replace(
                                      /@([a-zA-Z0-9]*)$/,
                                      `@${opt.displayNick} `
                                    )
                                  )
                                }
                                className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-200"
                              >
                                @{opt.displayNick}
                              </button>
                            ))}
                          </div>
                        )}

                        <form onSubmit={handleSubmit} className="flex gap-1.5">
                          <input
                            type="text"
                            value={text}
                            maxLength={500}
                            onChange={(e) => setText(e.target.value)}
                            placeholder="Mensagem ou @nick..."
                            className="flex-1 min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                          />
                          {room.myFriendCode && (
                            <button
                              type="button"
                              disabled={sending}
                              title="Enviar meu código de amizade"
                              onClick={() => {
                                const fc =
                                  formatFriendCode(room.myFriendCode) ??
                                  room.myFriendCode!;
                                sendContent(`Meu código de amizade: ${fc}`);
                              }}
                              className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1.5 text-xs text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
                            >
                              📤
                            </button>
                          )}
                          <button
                            type="submit"
                            disabled={sending || !text.trim()}
                            className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                          >
                            Enviar
                          </button>
                        </form>
                        {error && (
                          <p className="text-[10px] text-red-400">{error}</p>
                        )}
                      </div>
                    ) : room?.isPreStartAdminOnly ? (
                      <div className="border-t border-zinc-800 bg-zinc-900/70 px-3 py-2.5 text-center text-[11px] text-amber-200/90">
                        🔒 Apenas administradores podem enviar mensagens neste chat até que o torneio inicie.
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}