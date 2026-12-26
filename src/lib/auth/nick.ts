/**
 * Normaliza o nick seguindo a regra do Pokémon GO (case-insensitive).
 * "AnaSilva" e "anasilva" apontam para o mesmo Player.
 */
export function normalizeNick(nick: string): string {
  return nick.trim().toLowerCase();
}

/**
 * Remove espaços/hífens e retorna apenas os 12 dígitos do código de amizade, ou null.
 */
export function sanitizeFriendCode(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  return digits.length === 12 ? digits : null;
}

/**
 * Formata 12 dígitos como "1234 5678 9012" para exibição e cópia rápida.
 */
export function formatFriendCode(code?: string | null): string | null {
  if (!code || code.length !== 12) return null;
  return `${code.slice(0, 4)} ${code.slice(4, 8)} ${code.slice(8, 12)}`;
}