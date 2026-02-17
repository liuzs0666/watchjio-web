type EnvRecord = Record<string, string | undefined>;

function getEnv(): EnvRecord {
  return (import.meta as ImportMeta & { env?: EnvRecord }).env ?? {};
}

function resolveApiBaseUrl(): string {
  const env = getEnv();
  const configured =
    env.VITE_WATCHJIO_API_BASE_URL?.trim() ?? env.VITE_WATCHJIO_RPC_BASE_URL?.trim() ?? "";

  if (configured) {
    return configured;
  }

  if (typeof window !== "undefined") {
    return window.location.origin;
  }

  return "http://127.0.0.1:8080";
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

const API_BASE_URL = normalizeBaseUrl(resolveApiBaseUrl());

interface ErrorPayload {
  error?: string;
}

export class HttpError extends Error {
  readonly status: number;
  readonly statusText: string;

  constructor(status: number, statusText: string, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.statusText = statusText;
  }
}

interface RequestOptions {
  memberToken?: string;
}

function buildHeaders(options?: RequestOptions, hasBody?: boolean): Headers {
  const headers = new Headers({
    accept: "application/json",
  });

  if (hasBody) {
    headers.set("content-type", "application/json");
  }

  if (options?.memberToken?.trim()) {
    headers.set("authorization", `Bearer ${options.memberToken.trim()}`);
  }

  return headers;
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `HTTP ${response.status}: ${response.statusText}`;

    try {
      const payload = (await response.json()) as ErrorPayload;
      if (payload.error?.trim()) {
        message = payload.error;
      }
    } catch {
      // Keep fallback message.
    }

    throw new HttpError(response.status, response.statusText, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function httpGet<T>(path: string, options?: RequestOptions): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "GET",
    headers: buildHeaders(options, false),
  });

  return parseResponse<T>(response);
}

export async function httpPost<T>(
  path: string,
  body?: unknown,
  options?: RequestOptions,
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: buildHeaders(options, body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  return parseResponse<T>(response);
}

export interface EventStreamOptions<T> {
  onMessage: (payload: T) => void;
  onError?: (error: Error) => void;
}

export interface EventStreamSubscription {
  close(): void;
}

export function openEventStream<T>(
  path: string,
  options: EventStreamOptions<T>,
): EventStreamSubscription {
  const eventSource = new EventSource(`${API_BASE_URL}${path}`);

  const handlePayload = (rawData: string) => {
    try {
      const payload = JSON.parse(rawData) as T;
      options.onMessage(payload);
    } catch {
      options.onError?.(new Error("Failed to parse event stream payload"));
    }
  };

  eventSource.onmessage = (event) => {
    handlePayload(event.data);
  };

  eventSource.addEventListener("downlink", (event) => {
    const messageEvent = event as MessageEvent<string>;
    handlePayload(messageEvent.data);
  });

  eventSource.onerror = () => {
    options.onError?.(new Error("Event stream disconnected"));
  };

  return {
    close() {
      eventSource.close();
    },
  };
}
