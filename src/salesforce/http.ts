export interface Connection {
  host: string;
  getSessionId: () => Promise<string | null>;
}

export class SalesforceError extends Error {
  /** HTTP status, or 0 when Salesforce could not be reached. */
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "SalesforceError";
    this.status = status;
  }
}

const RETRY_DELAYS_MS = [500, 1000, 2000];

const NO_SESSION = "You are not logged in to this org. Log in to Salesforce, then try again.";
// An org with API Access Control rejects the browser session too, with no distinct error to detect.
const REJECTED_SESSION =
  "Salesforce rejected your session. Log in to Salesforce, then try again. " +
  "If you are already logged in, your org may block this kind of API access (API Access Control).";

const HINTS: Record<string, string> = {
  API_CURRENTLY_DISABLED: "Ask your admin for the 'API Enabled' permission.",
  API_DISABLED_FOR_ORG: "This org has no API access. Ask your admin.",
};

export async function request(
  connection: Connection,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const url = `https://${connection.host}${path}`;
  const sessionId = await connection.getSessionId();
  if (!sessionId) throw new SalesforceError(NO_SESSION, 401);

  let response = await send(url, init, sessionId);
  if (response.status === 401) {
    // The user may have logged in again meanwhile. A rejected call changed
    // nothing, so repeating it is safe even for writes.
    const fresh = await connection.getSessionId();
    if (fresh && fresh !== sessionId) response = await send(url, init, fresh);
  }
  if (response.ok) return response;
  if (response.status === 401) throw new SalesforceError(REJECTED_SESSION, 401);
  throw new SalesforceError(await errorMessage(response), response.status);
}

/**
 * Reads are repeated after network and server errors. Writes are sent once:
 * repeating one could duplicate records.
 */
async function send(url: string, init: RequestInit, sessionId: string): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${sessionId}`);
  const delays = (init.method ?? "GET") === "GET" ? RETRY_DELAYS_MS : [];

  for (let attempt = 0; ; attempt++) {
    const delay = delays[attempt];
    try {
      const response = await fetch(url, { ...init, headers, credentials: "omit" });
      if (response.status < 500 || delay === undefined) return response;
    } catch {
      if (delay === undefined) {
        throw new SalesforceError(
          "Could not reach Salesforce. Check your connection, then try again.",
          0,
        );
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

/** Salesforce REST errors are a JSON list of {errorCode, message}. */
async function errorMessage(response: Response): Promise<string> {
  const body = await response.text();
  try {
    const [{ errorCode, message }] = JSON.parse(body);
    if (errorCode) return [`${errorCode}: ${message}`, HINTS[errorCode]].filter(Boolean).join(" ");
  } catch {
    // Not the usual error shape: fall through to the raw body.
  }
  return `HTTP ${response.status}: ${body || response.statusText}`;
}
