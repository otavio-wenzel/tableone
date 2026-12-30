export interface UserPreferences {
  skipOrgModeConfirm: boolean;
  chatBubbleVisible: boolean;
  chatsEnabled: boolean;
  mutedTournamentIds: string[];
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  skipOrgModeConfirm: false,
  chatBubbleVisible: true,
  chatsEnabled: true,
  mutedTournamentIds: [],
};

export function parseUserPreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_USER_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  const mutedRaw = Array.isArray(obj.mutedTournamentIds)
    ? obj.mutedTournamentIds.filter((x): x is string => typeof x === "string")
    : [];

  return {
    skipOrgModeConfirm: Boolean(obj.skipOrgModeConfirm),
    chatBubbleVisible:
      obj.chatBubbleVisible === undefined
        ? true
        : Boolean(obj.chatBubbleVisible),
    chatsEnabled:
      obj.chatsEnabled === undefined ? true : Boolean(obj.chatsEnabled),
    mutedTournamentIds: [...new Set(mutedRaw)],
  };
}