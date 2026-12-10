import { AuthProvider, AuthCredentials } from '../interfaces';
import { ConnectorLogger } from '../utils/logger';

export class TokenAuthProvider implements AuthProvider {
  private token: string;
  private logger: ConnectorLogger;

  constructor(token: string, logger: ConnectorLogger) {
    this.token = token;
    this.logger = logger;
  }

  async authenticate(): Promise<AuthCredentials> {
    this.logger.debug('Authenticating with token');
    return {
      type: 'token',
      token: this.token,
    };
  }

  async isValid(): Promise<boolean> {
    return !!this.token;
  }
}

export class ApiKeyAuthProvider implements AuthProvider {
  private apiKey: string;
  private apiSecret?: string;
  private logger: ConnectorLogger;

  constructor(apiKey: string, apiSecret?: string, logger?: ConnectorLogger) {
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
    this.logger = logger || new ConnectorLogger();
  }

  async authenticate(): Promise<AuthCredentials> {
    this.logger.debug('Authenticating with API key');
    return {
      type: 'api_key',
      apiKey: this.apiKey,
      apiSecret: this.apiSecret,
    };
  }

  async isValid(): Promise<boolean> {
    return !!this.apiKey;
  }
}

export class OAuthProvider implements AuthProvider {
  private clientId: string;
  private clientSecret: string;
  private accessToken?: string;
  private refreshToken?: string;
  private expiresAt?: Date;
  private tokenEndpoint: string;
  private logger: ConnectorLogger;

  constructor(
    clientId: string,
    clientSecret: string,
    tokenEndpoint: string,
    logger?: ConnectorLogger
  ) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.tokenEndpoint = tokenEndpoint;
    this.logger = logger || new ConnectorLogger();
  }

  async authenticate(): Promise<AuthCredentials> {
    if (this.accessToken && this.isTokenValid()) {
      return {
        type: 'oauth',
        accessToken: this.accessToken,
        refreshToken: this.refreshToken,
        expiresAt: this.expiresAt,
      };
    }

    if (this.refreshToken) {
      return this.refreshAuth();
    }

    throw new Error('No valid credentials available for OAuth authentication');
  }

  async refreshAuth(): Promise<AuthCredentials> {
    if (!this.refreshToken) {
      throw new Error('No refresh token available');
    }

    this.logger.debug('Refreshing OAuth token');

    const response = await fetch(this.tokenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: this.refreshToken,
      }),
    });

    if (!response.ok) {
      throw new Error(`OAuth refresh failed: ${response.statusText}`);
    }

    const tokenData = await response.json();
    
    this.accessToken = tokenData.access_token;
    this.refreshToken = tokenData.refresh_token || this.refreshToken;
    this.expiresAt = new Date(Date.now() + (tokenData.expires_in * 1000));

    return {
      type: 'oauth',
      accessToken: this.accessToken,
      refreshToken: this.refreshToken,
      expiresAt: this.expiresAt,
    };
  }

  async isValid(): Promise<boolean> {
    return !!this.accessToken && this.isTokenValid();
  }

  private isTokenValid(): boolean {
    if (!this.expiresAt) return true;
    return new Date() < this.expiresAt;
  }

  setTokens(accessToken: string, refreshToken?: string, expiresIn?: number): void {
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    if (expiresIn) {
      this.expiresAt = new Date(Date.now() + (expiresIn * 1000));
    }
  }
}

