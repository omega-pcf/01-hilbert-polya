/**
 * The one HTTP seam of the deposit module (SPEC-006 §7).
 *
 * Every Figshare call goes through an `HttpTransport`, so the tests in
 * `scripts/tests/deposit.test.ts` can drive the whole deposit — create,
 * part upload, publish, DOI read-back — with a scripted fake and ZERO
 * network, which is what `pnpm run validate` (and the CI job) requires.
 *
 * Secrets doctrine (SPEC-006 §7, §11.3): the token rides in request
 * headers only. Nothing in this file ever logs a request or response
 * header, and the error path below reports status + body — never the
 * headers that carried `Authorization`.
 */

export interface HttpRequest {
  method: string;
  url: string;
  /** Lower-case header names. The caller decides which requests carry the token. */
  headers?: Record<string, string>;
  body?: string | Uint8Array;
}

export interface HttpResponse {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  body: string;
}

export interface HttpTransport {
  request(request: HttpRequest): Promise<HttpResponse>;
}

/** `node:http`/`fetch` implementation used by the CLI and the GitHub Action. */
export function fetchTransport(): HttpTransport {
  return {
    async request({ method, url, headers, body }): Promise<HttpResponse> {
      const response = await fetch(url, { method, headers, body });
      const text = await response.text();
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, name) => {
        responseHeaders[name.toLowerCase()] = value;
      });
      return { status: response.status, ok: response.ok, headers: responseHeaders, body: text };
    }
  };
}

/**
 * A failed deposit call, carrying only what an operator may read aloud:
 * the operation, the HTTP status and the (truncated) response body.
 * Deliberately NOT the request headers — those hold the token.
 *
 * One base class, one name per target: an error raised against Figshare says
 * `FigshareHttpError`, one raised against a Dataverse instance says
 * `DataverseHttpError`, and both keep the same message contract the tests
 * and the CLI's error path rely on.
 */
export class HttpError extends Error {
  constructor(
    readonly operation: string,
    readonly status: number,
    body: string
  ) {
    super(`${operation} failed: HTTP ${status}${body ? ` — ${body.slice(0, 500)}` : ''}`);
    this.name = new.target.name;
  }
}

export class FigshareHttpError extends HttpError {}

export class DataverseHttpError extends HttpError {}
