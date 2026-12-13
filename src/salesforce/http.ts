import { xmlFields } from "./xml";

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
  // Bulk API 1.0 reports a rejected session this way, not as a 401.
  InvalidSessionId: "Log in to Salesforce, then try again.",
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
  // Bulk API 1.0 takes the session in a header of its own.
  if (url.includes("/services/async/")) headers.set("X-SFDC-Session", sessionId);
  else headers.set("Authorization", `Bearer ${sessionId}`);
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

/** REST errors are a JSON list of {errorCode, message}; Bulk API 1.0 names one exception. */
async function errorMessage(response: Response): Promise<string> {
  const body = await response.text();
  const known = readError(body);
  if (!known) return `HTTP ${response.status}: ${body || response.statusText}`;
  const [code, message] = known;
  return [`${code}: ${message}`, HINTS[code]].filter(Boolean).join(" ");
}

function readError(body: string): [code: string, message: string] | undefined {
  try {
    const parsed = JSON.parse(body);
    const { errorCode, message, exceptionCode, exceptionMessage } = Array.isArray(parsed)
      ? parsed[0]
      : parsed;
    if (errorCode) return [errorCode, message];
    if (exceptionCode) return [exceptionCode, exceptionMessage];
  } catch {
    // Not JSON: a 1.0 error may be XML.
    const { exceptionCode, exceptionMessage = "" } = xmlFields(body);
    if (exceptionCode) return [exceptionCode, exceptionMessage];
  }
}
