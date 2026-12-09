export interface Connection {
  host: string;
  getSessionId: () => Promise<string | null>;
}

export class SalesforceError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "SalesforceError";
    this.status = status;
  }
}

const LOG_IN_AGAIN = "Your Salesforce session has expired. Log in to Salesforce, then try again.";

export async function request(
  connection: Connection,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const sessionId = await connection.getSessionId();
  if (!sessionId) throw new SalesforceError(LOG_IN_AGAIN, 401);

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${sessionId}`);
  const response = await fetch(`https://${connection.host}${path}`, {
    ...init,
    headers,
    credentials: "omit",
  });
  if (response.ok) return response;
  if (response.status === 401) throw new SalesforceError(LOG_IN_AGAIN, 401);
  throw new SalesforceError(await errorMessage(response), response.status);
}

/** Salesforce REST errors are a JSON list of {errorCode, message}. */
async function errorMessage(response: Response): Promise<string> {
  const body = await response.text();
  try {
    const [first] = JSON.parse(body);
    if (first.errorCode) return `${first.errorCode}: ${first.message}`;
  } catch {
    // Not the usual error shape: fall through to the raw body.
  }
  return `HTTP ${response.status}: ${body || response.statusText}`;
}
