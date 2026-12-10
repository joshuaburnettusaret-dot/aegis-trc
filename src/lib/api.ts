import { getSupabase, IS_PREVIEW } from '@/lib/supabase';
import { previewApi } from '@/lib/previewClient';

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

/** Calls the AEGIS-TRC API service (same origin, /api) with the signed-in user's token. */
export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  if (IS_PREVIEW) return previewApi(path, body) as Promise<T>;
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError(401, 'Please sign in again');
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error ?? `Request failed (${res.status})`, json.details);
  return json as T;
}

/** GET from the AEGIS-TRC API service. The offline preview has no live connectors, so it returns empty lists. */
export async function apiGet<T>(path: string): Promise<T> {
  if (IS_PREVIEW) return [] as unknown as T;
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError(401, 'Please sign in again');
  const res = await fetch(`/api${path}`, { headers: { authorization: `Bearer ${token}` } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error ?? `Request failed (${res.status})`, json.details);
  return json as T;
}

/** DELETE on the AEGIS-TRC API service. */
export async function apiDelete(path: string): Promise<void> {
  if (IS_PREVIEW) return;
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError(401, 'Please sign in again');
  const res = await fetch(`/api${path}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new ApiError(res.status, json.error ?? `Request failed (${res.status})`);
  }
}

/** Downloads a file from the API service (export). Returns false in the offline preview. */
export async function apiDownload(path: string, fallbackName: string): Promise<boolean> {
  if (IS_PREVIEW) return false;
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError(401, 'Please sign in again');
  const res = await fetch(`/api${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new ApiError(res.status, json.error ?? `Request failed (${res.status})`);
  }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
