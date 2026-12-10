import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'crypto';

export interface OAuthToken {
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  expiresAt: Date;
  scopes: string[];
  encryptedAt: Date;
}

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  authUrl: string;
  tokenUrl: string;
  scopes: string[];
  provider: string;
}

export interface EncryptedTokenData {
  encryptedToken: string;
  iv: string;
}

export class OAuthService {
  private encryptionKey: Buffer | null = null;
  private algorithm = 'aes-256-cbc';
  public secretsManager: any;

  constructor(secretsManager: any) {
    this.secretsManager = secretsManager;
  }

  async initialize(): Promise<void> {
    const key = await this.secretsManager.getRequiredSecret('OAUTH_ENCRYPTION_KEY');
    this.encryptionKey = Buffer.from(key, 'hex');
  }

  // Generate OAuth authorization URL with PKCE
  generateAuthUrl(config: OAuthConfig, state: string, codeChallenge?: string): string {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      scope: config.scopes.join(' '),
      state: state,
    });

    // Add PKCE for enhanced security
    if (codeChallenge) {
      params.append('code_challenge', codeChallenge);
      params.append('code_challenge_method', 'S256');
    }

    return `${config.authUrl}?${params.toString()}`;
  }

  // Exchange authorization code for tokens
  async exchangeCodeForTokens(
    config: OAuthConfig,
    code: string,
    codeVerifier?: string
  ): Promise<OAuthToken> {
    const tokenData: Record<string, string> = {
      grant_type: 'authorization_code',
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code: code,
      redirect_uri: config.redirectUri,
    };

    if (codeVerifier) {
      tokenData.code_verifier = codeVerifier;
    }

    const response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      },
      body: new URLSearchParams(tokenData).toString(),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Token exchange failed: ${response.status} - ${error}`);
    }

    const tokens = await response.json();
    
    // Check for OAuth error in response
    if (tokens.error) {
      throw new Error(`OAuth error: ${tokens.error} - ${tokens.error_description || 'Unknown error'}`);
    }
    
    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      tokenType: tokens.token_type || 'Bearer',
      expiresAt: new Date(Date.now() + (tokens.expires_in * 1000)),
      scopes: tokens.scope ? tokens.scope.split(' ') : config.scopes,
      encryptedAt: new Date()
    };
  }

  // Refresh access token
  async refreshToken(config: OAuthConfig, refreshToken: string): Promise<OAuthToken> {
    const tokenData = {
      grant_type: 'refresh_token',
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
    };

    const response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      },
      body: new URLSearchParams(tokenData).toString(),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Token refresh failed: ${response.status} - ${error}`);
    }

    const tokens = await response.json();
    
    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || refreshToken, // Keep old refresh token if new one not provided
      tokenType: tokens.token_type || 'Bearer',
      expiresAt: new Date(Date.now() + (tokens.expires_in * 1000)),
      scopes: tokens.scope ? tokens.scope.split(' ') : [],
      encryptedAt: new Date()
    };
  }

  // Check if token is expired (with 5-minute buffer)
  isTokenExpired(token: OAuthToken): boolean {
    const bufferTime = 5 * 60 * 1000; // 5 minutes in milliseconds
    return Date.now() >= (token.expiresAt.getTime() - bufferTime);
  }

  // Encrypt token for storage
  encryptToken(token: OAuthToken): EncryptedTokenData {
    if (!this.encryptionKey) {
      throw new Error('Encryption key not initialized');
    }

    const iv = randomBytes(16);
    const cipher = createCipheriv(this.algorithm, this.encryptionKey, iv);
    
    let encrypted = cipher.update(JSON.stringify(token), 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    return {
      encryptedToken: encrypted,
      iv: iv.toString('hex')
    };
  }

  // Decrypt token from storage
  decryptToken(encryptedToken: string, iv: string): OAuthToken {
    if (!this.encryptionKey) {
      throw new Error('Encryption key not initialized');
    }

    const decipher = createDecipheriv(this.algorithm, this.encryptionKey, Buffer.from(iv, 'hex'));
    
    let decrypted = decipher.update(encryptedToken, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    
    const tokenData = JSON.parse(decrypted);
    
    // Convert date strings back to Date objects
    return {
      ...tokenData,
      expiresAt: new Date(tokenData.expiresAt),
      encryptedAt: new Date(tokenData.encryptedAt)
    };
  }

  // Generate PKCE parameters
  generatePKCE(): { codeVerifier: string; codeChallenge: string } {
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    
    return { codeVerifier, codeChallenge };
  }

  // Validate scopes
  validateScopes(requiredScopes: string[], tokenScopes: string[]): boolean {
    return requiredScopes.every(scope => tokenScopes.includes(scope));
  }

  // Revoke token
  async revokeToken(config: OAuthConfig, token: string): Promise<void> {
    const revokeUrl = config.tokenUrl.replace('/token', '/revoke');
    
    try {
      await fetch(revokeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Authorization': `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`,
        },
        body: new URLSearchParams({
          token: token,
          token_type_hint: 'access_token',
        }).toString(),
      });
    } catch (error) {
      // Don't throw on revocation errors - token might already be expired
      console.warn(`Failed to revoke token: ${error}`);
    }
  }
}