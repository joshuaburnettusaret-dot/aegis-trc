import { OAuthService, OAuthConfig } from './OAuthService';

export interface ServiceNowConfig {
  instanceUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface ServiceNowIncident {
  sys_id: string;
  number: string;
  short_description: string;
  description: string;
  state: string;
  priority: string;
  severity: string;
  assigned_to: string;
  created_on: string;
  updated_on: string;
}

export class ServiceNowConnector {
  private config: ServiceNowConfig | null = null;
  private oauthService: OAuthService;
  private tokenStorage = new Map<string, any>();

  constructor(secretsManager: any) {
    this.oauthService = new OAuthService(secretsManager);
  }

  async initialize(instanceUrl: string): Promise<void> {
    await this.oauthService.initialize();
    
    this.config = {
      instanceUrl,
      clientId: await this.oauthService.secretsManager.getRequiredSecret('SERVICENOW_CLIENT_ID'),
      clientSecret: await this.oauthService.secretsManager.getRequiredSecret('SERVICENOW_CLIENT_SECRET'),
      redirectUri: `${process.env.APP_URL || 'http://localhost:3000'}/auth/servicenow/callback`
    };
  }

  startAuthFlow(userId: string): { authUrl: string; state: string; codeVerifier: string } {
    if (!this.config) {
      throw new Error('ServiceNow connector not initialized');
    }

    const state = `servicenow_${userId}_${Date.now()}`;
    const { codeVerifier, codeChallenge } = this.oauthService.generatePKCE();

    const oauthConfig: OAuthConfig = {
      clientId: this.config.clientId,
      clientSecret: this.config.clientSecret,
      redirectUri: this.config.redirectUri,
      authUrl: `${this.config.instanceUrl}/oauth_auth.do`,
      tokenUrl: `${this.config.instanceUrl}/oauth_token.do`,
      scopes: ['useraccount'],
      provider: 'servicenow'
    };

    const authUrl = this.oauthService.generateAuthUrl(oauthConfig, state, codeChallenge);

    return { authUrl, state, codeVerifier };
  }

  async completeAuthFlow(userId: string, code: string, state: string, codeVerifier: string): Promise<void> {
    if (!this.config) {
      throw new Error('ServiceNow connector not initialized');
    }

    // Validate state parameter
    if (!state.startsWith(`servicenow_${userId}_`)) {
      throw new Error('Invalid state parameter');
    }

    const oauthConfig: OAuthConfig = {
      clientId: this.config.clientId,
      clientSecret: this.config.clientSecret,
      redirectUri: this.config.redirectUri,
      authUrl: `${this.config.instanceUrl}/oauth_auth.do`,
      tokenUrl: `${this.config.instanceUrl}/oauth_token.do`,
      scopes: ['useraccount'],
      provider: 'servicenow'
    };

    const token = await this.oauthService.exchangeCodeForTokens(oauthConfig, code, codeVerifier);

    // Encrypt and store token
    const { encryptedToken, iv } = this.oauthService.encryptToken(token);
    const tokenId = `servicenow_${userId}`;
    
    this.tokenStorage.set(tokenId, {
      encryptedToken,
      iv,
      expiresAt: token.expiresAt,
      lastRefreshed: new Date()
    });
  }

  private async getValidToken(userId: string): Promise<string> {
    const tokenId = `servicenow_${userId}`;
    const storedToken = this.tokenStorage.get(tokenId);
    
    if (!storedToken) {
      throw new Error('No ServiceNow token found for user');
    }

    let token = this.oauthService.decryptToken(storedToken.encryptedToken, storedToken.iv);

    // Refresh if needed
    if (this.oauthService.isTokenExpired(token)) {
      if (!token.refreshToken) {
        throw new Error('Token expired and no refresh token available');
      }

      const oauthConfig: OAuthConfig = {
        clientId: this.config!.clientId,
        clientSecret: this.config!.clientSecret,
        redirectUri: this.config!.redirectUri,
        authUrl: `${this.config!.instanceUrl}/oauth_auth.do`,
        tokenUrl: `${this.config!.instanceUrl}/oauth_token.do`,
        scopes: ['useraccount'],
        provider: 'servicenow'
      };

      token = await this.oauthService.refreshToken(oauthConfig, token.refreshToken);

      // Update stored token
      const { encryptedToken, iv } = this.oauthService.encryptToken(token);
      this.tokenStorage.set(tokenId, {
        encryptedToken,
        iv,
        expiresAt: token.expiresAt,
        lastRefreshed: new Date()
      });
    }

    return token.accessToken;
  }

  // API methods
  async getIncidents(userId: string, filters?: Record<string, any>): Promise<ServiceNowIncident[]> {
    const accessToken = await this.getValidToken(userId);
    
    let url = `${this.config!.instanceUrl}/api/now/table/incident`;
    
    if (filters) {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([key, value]) => {
        params.append(key, value.toString());
      });
      url += `?${params.toString()}`;
    }

    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/json',
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`ServiceNow API error: ${response.status} - ${await response.text()}`);
    }

    const data = await response.json();
    return data.result;
  }

  async createIncident(userId: string, incident: Partial<ServiceNowIncident>): Promise<ServiceNowIncident> {
    const accessToken = await this.getValidToken(userId);
    
    const response = await fetch(`${this.config!.instanceUrl}/api/now/table/incident`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(incident),
    });

    if (!response.ok) {
      throw new Error(`ServiceNow API error: ${response.status} - ${await response.text()}`);
    }

    const data = await response.json();
    return data.result;
  }

  // Test connection
  async testConnection(userId: string): Promise<{ success: boolean; message: string }> {
    try {
      const accessToken = await this.getValidToken(userId);
      
      const response = await fetch(`${this.config!.instanceUrl}/api/now/table/sys_user?sysparm_limit=1`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Accept': 'application/json',
        },
      });

      if (response.ok) {
        return { success: true, message: 'Connected to ServiceNow successfully' };
      } else {
        return { success: false, message: `Connection failed: ${response.status}` };
      }
    } catch (error) {
      return { success: false, message: `Connection failed: ${error}` };
    }
  }

  // Disconnect user
  async disconnect(userId: string): Promise<void> {
    const tokenId = `servicenow_${userId}`;
    const storedToken = this.tokenStorage.get(tokenId);
    
    if (storedToken) {
      try {
        const token = this.oauthService.decryptToken(storedToken.encryptedToken, storedToken.iv);
        
        const oauthConfig: OAuthConfig = {
          clientId: this.config!.clientId,
          clientSecret: this.config!.clientSecret,
          redirectUri: this.config!.redirectUri,
          authUrl: `${this.config!.instanceUrl}/oauth_auth.do`,
          tokenUrl: `${this.config!.instanceUrl}/oauth_token.do`,
          scopes: ['useraccount'],
          provider: 'servicenow'
        };
        
        await this.oauthService.revokeToken(oauthConfig, token.accessToken);
      } catch (error) {
        console.warn('Failed to revoke ServiceNow token:', error);
      }
      
      this.tokenStorage.delete(tokenId);
    }
  }

  // Get connection status
  getConnectionStatus(userId: string): { connected: boolean; expiresAt?: Date; lastRefreshed?: Date } {
    const tokenId = `servicenow_${userId}`;
    const storedToken = this.tokenStorage.get(tokenId);
    
    if (!storedToken) {
      return { connected: false };
    }

    return {
      connected: true,
      expiresAt: storedToken.expiresAt,
      lastRefreshed: storedToken.lastRefreshed
    };
  }
}