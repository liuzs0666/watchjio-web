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

export function extractSessionRefFromQrPayload(payload: string): {
  sessionId?: number;
  seedPhrase?: string;
  videoDurationMs?: number;
} | null {
  const trimmed = payload.trim();
  if (!trimmed) {
    return null;
  }

  let sessionIdRaw: string | null = null;
  let seedPhrase: string | null = null;
  let videoDurationMsRaw: string | null = null;

  try {
    const url = new URL(trimmed);
    sessionIdRaw = url.searchParams.get("session_id");
    seedPhrase = url.searchParams.get("seed_phrase");
    videoDurationMsRaw =
      url.searchParams.get("video_duration_ms") ?? url.searchParams.get("videoDurationMs");
  } catch {
    const sessionMatch = trimmed.match(/session_id=([^&\s]+)/i);
    const seedMatch = trimmed.match(/seed_phrase=([^&\s]+)/i);
    const durationMatch =
      trimmed.match(/video_duration_ms=([^&\s]+)/i) ??
      trimmed.match(/videoDurationMs=([^&\s]+)/i);
    sessionIdRaw = sessionMatch ? decodeURIComponent(sessionMatch[1]) : null;
    seedPhrase = seedMatch ? decodeURIComponent(seedMatch[1]) : null;
    videoDurationMsRaw = durationMatch ? decodeURIComponent(durationMatch[1]) : null;
  }

  const parseUint32 = (raw: string | null): number | null => {
    if (!raw) {
      return null;
    }
    const value = raw.trim();
    if (!/^\d+$/.test(value)) {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 0xffffffff) {
      return null;
    }
    return parsed;
  };

  const parseNonNegativeSafeInteger = (raw: string | null): number | null => {
    if (!raw) {
      return null;
    }
    const value = raw.trim();
    if (!/^\d+$/.test(value)) {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      return null;
    }
    return parsed;
  };

  const sessionId = parseUint32(sessionIdRaw);
  const videoDurationMs = parseNonNegativeSafeInteger(videoDurationMsRaw);

  if (sessionId === null && !seedPhrase) {
    const parsedRaw = parseUint32(trimmed);
    if (parsedRaw !== null) {
      return { sessionId: parsedRaw };
    }
    return null;
  }

  return {
    sessionId: sessionId ?? undefined,
    seedPhrase: seedPhrase ?? undefined,
    videoDurationMs: videoDurationMs ?? undefined,
  };
}
