export interface VlcOutgoingMessage {
  message: string;
  id?: number;
  floatValue?: number;
  longValue?: number;
  stringValue?: string;
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) {
    throw new Error("VLC remote URL is required.");
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error("VLC remote URL is invalid.");
  }

  if (!parsed.hostname) {
    throw new Error("VLC remote URL must include a host.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("VLC remote URL must use http or https.");
  }

  parsed.pathname = "";
  parsed.search = "";
  parsed.hash = "";

  return parsed.toString().replace(/\/+$/, "");
}

async function parseError(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim();
    if (text) {
      return text;
    }
  } catch {
    // Ignore parse errors and fall back to status text.
  }
  return `HTTP ${response.status}: ${response.statusText}`;
}

function buildUrl(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}${path}`;
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function requestVlcOtpChallenge(baseUrl: string): Promise<string> {
  const response = await fetch(buildUrl(baseUrl, "/code"), {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(),
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error(await parseError(response));
  }

  const challenge = (await response.text()).trim();
  if (!challenge) {
    throw new Error("VLC OTP challenge was empty.");
  }

  return challenge;
}

export async function requestVlcWebSocketTicket(baseUrl: string): Promise<string> {
  const response = await fetch(buildUrl(baseUrl, "/wsticket"), {
    method: "GET",
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error(await parseError(response));
  }

  const ticket = (await response.text()).trim();
  if (!ticket) {
    throw new Error("VLC websocket ticket was empty.");
  }

  return ticket;
}

export async function verifyVlcOtp(
  baseUrl: string,
  otpCode: string,
  challenge: string,
): Promise<void> {
  const trimmedCode = otpCode.trim();
  if (!/^\d{4}$/.test(trimmedCode)) {
    throw new Error("OTP code must be a 4-digit number.");
  }

  const trimmedChallenge = challenge.trim();
  if (!trimmedChallenge) {
    throw new Error("OTP challenge is missing. Request a new code.");
  }

  const saltedHash = await sha256Hex(`${trimmedCode}${trimmedChallenge}`);
  const response = await fetch(buildUrl(baseUrl, "/verify-code"), {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ code: saltedHash }),
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error(await parseError(response));
  }

  await requestVlcWebSocketTicket(baseUrl);
}

export class VlcRemoteControlSocket {
  private readonly baseUrl: string;
  private socket: WebSocket | null = null;
  private openPromise: Promise<WebSocket> | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
  }

  private wsUrl(): string {
    const parsed = new URL(this.baseUrl);
    parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
    parsed.pathname = "/echo";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  }

  private async ensureOpen(): Promise<WebSocket> {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      return this.socket;
    }

    if (this.openPromise) {
      return this.openPromise;
    }

    this.openPromise = new Promise<WebSocket>((resolve, reject) => {
      const socket = new WebSocket(this.wsUrl(), "player");
      const timeoutId = window.setTimeout(() => {
        socket.close();
        reject(new Error("Timed out connecting to VLC websocket."));
      }, 8000);

      socket.onopen = () => {
        window.clearTimeout(timeoutId);
        this.socket = socket;
        resolve(socket);
      };

      socket.onerror = () => {
        window.clearTimeout(timeoutId);
        reject(new Error("Failed to connect VLC websocket."));
      };

      socket.onclose = () => {
        this.socket = null;
      };
    })
      .finally(() => {
        this.openPromise = null;
      });

    return this.openPromise;
  }

  async send(message: VlcOutgoingMessage): Promise<void> {
    const ws = await this.ensureOpen();
    const authTicket = await requestVlcWebSocketTicket(this.baseUrl);

    const payload = {
      ...message,
      authTicket,
    };

    ws.send(JSON.stringify(payload));
  }

  close(): void {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
