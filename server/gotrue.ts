/** Minimal GoTrue admin client (service role). Used for invitations and SAML SSO providers. */
export class GoTrueError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export interface SsoProvider {
  id: string;
  saml?: { entity_id?: string; metadata_url?: string };
  domains?: Array<{ domain: string }>;
  created_at?: string;
  disabled?: boolean;
}

export class GoTrueAdmin {
  constructor(private baseUrl: string, private serviceKey: string) {}

  private async call<T>(path: string, method: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.serviceKey}`,
        apikey: this.serviceKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try { json = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
    if (!res.ok) {
      const code = String(json.error_code ?? json.code ?? res.status);
      const msg = String(json.msg ?? json.message ?? json.error_description ?? json.error ?? (text.slice(0, 200) || res.statusText));
      throw new GoTrueError(res.status, code, msg);
    }
    return json as T;
  }

  /** Emails an invitation (needs SMTP configured on the auth service). Creates the user. */
  invite(email: string, redirectTo: string) {
    return this.call<{ id: string }>(`/invite?redirect_to=${encodeURIComponent(redirectTo)}`, 'POST', { email });
  }

  /** Creates the user and returns the invitation link without sending mail. */
  async inviteLink(email: string, redirectTo: string) {
    const r = await this.call<{ action_link?: string; properties?: { action_link?: string }; id?: string }>(
      '/admin/generate_link', 'POST', { type: 'invite', email, redirect_to: redirectTo });
    const link = r.action_link ?? r.properties?.action_link;
    if (!link) throw new GoTrueError(502, 'no_link', 'the auth service returned no invitation link');
    return link;
  }

  /**
   * Deletes an account. Soft delete: GoTrue removes the identities and sessions and replaces the
   * email and phone with one-way hashes, so audit records that name the user id stay consistent.
   */
  deleteUser(id: string) {
    return this.call<unknown>(`/admin/users/${encodeURIComponent(id)}`, 'DELETE', { should_soft_delete: true });
  }

  listSsoProviders() {
    return this.call<{ items: SsoProvider[] }>('/admin/sso/providers', 'GET').then((r) => r.items ?? []);
  }

  createSamlProvider(input: { metadata_url?: string; metadata_xml?: string; domains: string[] }) {
    return this.call<SsoProvider>('/admin/sso/providers', 'POST', {
      type: 'saml',
      ...input,
      // Entra ID and Okta both send the address in one of these.
      attribute_mapping: {
        keys: {
          email: {
            names: [
              'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
              'email',
              'mail',
              'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name',
            ],
          },
          name: { names: ['http://schemas.microsoft.com/identity/claims/displayname', 'displayName', 'name'] },
        },
      },
    });
  }

  deleteSsoProvider(id: string) {
    return this.call<unknown>(`/admin/sso/providers/${encodeURIComponent(id)}`, 'DELETE');
  }
}

/** True when GoTrue refused because the address already has an account. */
export const alreadyRegistered = (e: unknown) =>
  e instanceof GoTrueError && (e.code === 'email_exists' || /already been registered|already registered|exists/i.test(e.message));
