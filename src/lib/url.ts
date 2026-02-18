import type { JoinPartyRef } from "../types";

const PARTY_SCHEME_PREFIX = "watchjio://party/";

export function parsePartyIdFromShareUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith(PARTY_SCHEME_PREFIX)) {
    const value = trimmed.slice(PARTY_SCHEME_PREFIX.length).split(/[?#]/, 1)[0]?.trim();
    return value || null;
  }

  try {
    const url = new URL(trimmed);
    const partyIdFromPath = url.pathname.split("/").filter(Boolean).at(-1);
    if (partyIdFromPath) {
      return partyIdFromPath;
    }
    const partyIdFromQuery = url.searchParams.get("party_id");
    if (partyIdFromQuery) {
      return partyIdFromQuery;
    }
  } catch {
    // Not a standard URL. Continue trying as plain party id.
  }

  if (/^[A-Za-z0-9._-]{4,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function parseJoinPartyRefInput(rawInput: string): JoinPartyRef | null {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return null;
  }

  const parsedPartyId = parsePartyIdFromShareUrl(trimmed);
  if (trimmed.startsWith(PARTY_SCHEME_PREFIX) || trimmed.startsWith("http")) {
    return {
      partyId: parsedPartyId ?? undefined,
      partyUrl: trimmed,
    };
  }

  return {
    partyId: parsedPartyId ?? undefined,
  };
}
