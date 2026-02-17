type EnvRecord = Record<string, string | undefined>;

function getEnv(): EnvRecord {
  return (import.meta as ImportMeta & { env?: EnvRecord }).env ?? {};
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const trimmed = value?.trim();
  if (!trimmed) {
    return fallback;
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
}

const env = getEnv();

export const CONTROL_STATE_POLL_INTERVAL_MS = parsePositiveInt(
  env.VITE_WATCHJIO_CONTROL_STATE_POLL_INTERVAL_MS,
  8000,
);

export const PLAYBACK_POSITION_TICK_INTERVAL_MS = 1000;
