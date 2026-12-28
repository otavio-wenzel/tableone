export interface UserPreferences {
  skipOrgModeConfirm: boolean;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  skipOrgModeConfirm: false,
};

export function parseUserPreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_USER_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    skipOrgModeConfirm: Boolean(obj.skipOrgModeConfirm),
  };
}