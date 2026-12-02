import {
  createDefaultState,
  sanitizeProfile,
} from "../shared/protocol";
import type { MouseProfile, MouseState } from "../shared/types";

export function normalizeState(input: unknown): MouseState | null {
  if (!input || typeof input !== "object") return null;
  const source = input as Partial<MouseState>;
  if (!Array.isArray(source.profiles)) return null;
  const defaults = createDefaultState();
  const sourceProfiles = source.profiles.filter(
    (profile) => !!profile && typeof profile === "object",
  ) as Array<Partial<MouseProfile>>;
  const used = new Set<number>();
  const ids = defaults.profiles.map((profile) => profile.id);
  const slots: Array<MouseProfile | null> = [null, null, null];
  const remappedActiveIds = new Map<string, string>();

  ids.forEach((id, slotIndex) => {
    const sourceIndex = sourceProfiles.findIndex(
      (profile, index) =>
        !used.has(index) && String(profile.id) === id,
    );
    if (sourceIndex < 0) return;
    used.add(sourceIndex);
    slots[slotIndex] = sanitizeProfile(
      sourceProfiles[sourceIndex],
      defaults.profiles[slotIndex],
    );
    if (typeof sourceProfiles[sourceIndex].id === "string") {
      remappedActiveIds.set(sourceProfiles[sourceIndex].id!, id);
    }
  });

  sourceProfiles.forEach((profile, sourceIndex) => {
    if (used.has(sourceIndex)) return;
    const slotIndex = slots.findIndex((slot) => slot === null);
    if (slotIndex < 0) return;
    used.add(sourceIndex);
    slots[slotIndex] = sanitizeProfile(
      profile,
      defaults.profiles[slotIndex],
    );
    if (typeof profile.id === "string") {
      remappedActiveIds.set(profile.id, ids[slotIndex]);
    }
  });

  const profiles = slots.map((profile, index) =>
    profile ?? structuredClone(defaults.profiles[index])
  );
  const activeProfileId =
    (typeof source.activeProfileId === "string"
      ? remappedActiveIds.get(source.activeProfileId)
      : null) ??
    (profiles.some((profile) => profile.id === source.activeProfileId)
      ? source.activeProfileId!
      : profiles[0].id);
  return {
    version: 1,
    activeProfileId,
    profiles,
    legacyImported: source.legacyImported === true,
  };
}

export function profileCount(input: unknown): number {
  if (!input || typeof input !== "object") return 0;
  const profiles = (input as { profiles?: unknown }).profiles;
  return Array.isArray(profiles) ? profiles.length : 0;
}

