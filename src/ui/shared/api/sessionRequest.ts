const csrfStorageKey = "pvlog.csrf-token";

/** Structured failure returned by an authenticated JSON request. */
export class SessionRequestError extends Error {
  readonly status: number;
  readonly detail: string | null;
  readonly requestId: string | null;

  /** @param status - HTTP response status. @param detail - Optional safe problem detail. @param requestId - Optional correlation identifier. */
  constructor(status: number, detail: string | null, requestId: string | null) {
    super(`request_failed:${String(status)}`);
    this.name = "SessionRequestError";
    this.status = status;
    this.detail = detail;
    this.requestId = requestId;
  }
}

async function requestError(response: Response): Promise<SessionRequestError> {
  let detail: string | null = null;
  let requestId: string | null = null;
  if (response.headers.get("content-type")?.includes("json")) {
    const problem: unknown = await response.json().catch(() => null);
    if (problem && typeof problem === "object") {
      const record = problem as Record<string, unknown>;
      detail = typeof record.detail === "string" ? record.detail : null;
      requestId =
        typeof record.requestId === "string" ? record.requestId : null;
    }
  }
  return new SessionRequestError(response.status, detail, requestId);
}

function csrfToken(): string | null {
  return typeof window === "undefined"
    ? null
    : window.sessionStorage.getItem(csrfStorageKey);
}

function rememberCsrfToken(response: Response): void {
  const token = response.headers.get("x-csrf-token");
  if (token && typeof window !== "undefined")
    window.sessionStorage.setItem(csrfStorageKey, token);
}

/** Sends a same-origin JSON request, attaching the session CSRF token to state-changing requests. @param path - Relative API path. @param init - Request options. @returns The parsed JSON body, or null for an empty response. */
export async function sessionJsonRequest(
  path: string,
  init?: RequestInit,
): Promise<unknown> {
  const headers = new Headers(init?.headers);
  headers.set("content-type", "application/json");
  const stateChanging = !["GET", "HEAD", "OPTIONS"].includes(
    init?.method ?? "GET",
  );
  if (stateChanging) {
    const token = csrfToken();
    if (token) headers.set("x-csrf-token", token);
  }
  let response = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers,
  });
  if (
    stateChanging &&
    response.status === 401 &&
    (init?.body == null || typeof init.body === "string")
  ) {
    const problem: unknown = await response
      .clone()
      .json()
      .catch(() => null);
    // This rejection comes from authentication middleware, before the
    // requested mutation has run. A changed CSRF proof makes one retry safe.
    if (
      problem &&
      typeof problem === "object" &&
      "title" in problem &&
      problem.title === "authentication_failed"
    ) {
      const session = await fetch("/api/v1/session", {
        credentials: "same-origin",
        cache: "no-store",
        signal: init?.signal ?? null,
      }).catch(() => null);
      const refreshed = session?.ok
        ? session.headers.get("x-csrf-token")
        : null;
      if (
        session?.ok &&
        refreshed &&
        refreshed !== headers.get("x-csrf-token")
      ) {
        rememberCsrfToken(session);
        headers.set("x-csrf-token", refreshed);
        response = await fetch(path, {
          credentials: "same-origin",
          ...init,
          headers,
        });
      }
    }
  }
  if (!response.ok) throw await requestError(response);
  rememberCsrfToken(response);
  return response.status === 204 ? null : response.json();
}
