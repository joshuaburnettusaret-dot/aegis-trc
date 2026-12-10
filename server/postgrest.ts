/** Minimal PostgREST client. User calls carry the user's JWT so row-level security applies. */
export class PostgrestError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export class Postgrest {
  constructor(private baseUrl: string, private serviceKey: string) {}

  /** GET with the total row count (PostgREST `count=exact`), for reading large tables in parallel pages. */
  async requestCounted<T>(path: string): Promise<{ rows: T; total: number | null }> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: { Authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey, Accept: 'application/json', Prefer: 'count=exact' },
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text;
      try { message = JSON.parse(text).message ?? text; } catch { /* keep text */ }
      throw new PostgrestError(res.status, message);
    }
    const total = Number((res.headers.get('content-range') ?? '').split('/')[1]);
    return { rows: (text ? JSON.parse(text) : null) as T, total: Number.isFinite(total) ? total : null };
  }

  async request<T>(path: string, opts: { token?: string; method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
    const token = opts.token ?? this.serviceKey;
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(opts.prefer ? { Prefer: opts.prefer } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text;
      try { message = JSON.parse(text).message ?? text; } catch { /* keep text */ }
      throw new PostgrestError(res.status, message);
    }
    return (text ? JSON.parse(text) : null) as T;
  }
}
