import { OAuthService, OAuthConfig } from './OAuthService';

export interface SplunkConfig {
  instanceUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface SplunkSearchJob {
  sid: string;
  status: string;
  progress: number;
  results_preview_count: number;
  event_count: number;
}

export interface SplunkEvent {
  _time: string;
  _raw: string;
  source: string;
  sourcetype: string;
  host: string;
  index: string;
  [key: string]: any;
}

export class SplunkConnector {
  private config: SplunkConfig | null = null;
  private oauthService: OAuthService;
  private tokenStorage = new Map<string, any>();

  constructor(secretsManager: any) {
    this.oauthService = new OAuthService(secretsManager);
  }

  async initialize(instanceUrl: string): Promise<void> {
    await this.oauthService.initialize();
    
    this.config = {
      instanceUrl,
      clientId: await this.oauthService.secretsManager.getRequiredSecret('SPLUNK_CLIENT_ID'),
      clientSecret: await this.oauthService.secretsManager.getRequiredSecret('SPLUNK_CLIENT_SECRET'),
      redirectUri: `${process.env.APP_URL || 'http://localhost:3000'}/auth/splunk/callback`
    };
  }

  startAuthFlow(userId: string): { authUrl: string; state: string; codeVerifier: string } {
    if (!this.config) {
      throw new Error('Splunk connector not initialized');
    }

    const state = `splunk_${userId}_${Date.now()}`;
    const { codeVerifier, codeChallenge } = this.oauthService.generatePKCE();

    const oauthConfig: OAuthConfig = {
      clientId: this.config.clientId,
      clientSecret: this.config.clientSecret,
      redirectUri: this.config.redirectUri,
      authUrl: `${this.config.instanceUrl}/en-US/splunkd/__raw/services/oauth2/authorize`,
      tokenUrl: `${this.config.instanceUrl}/en-US/splunkd/__raw/services/oauth2/token`,
      scopes: ['search_read', 'indexes_read', 'apps_read'],
      provider: 'splunk'
    };

    const authUrl = this.oauthService.generateAuthUrl(oauthConfig, state, codeChallenge);

    return { authUrl, state, codeVerifier };
  }

  async completeAuthFlow(userId: string, code: string, state: string, codeVerifier: string): Promise<void> {
    if (!this.config) {
      throw new Error('Splunk connector not initialized');
    }

    // Validate state parameter
    if (!state.startsWith(`splunk_${userId}_`)) {
      throw new Error('Invalid state parameter');
    }

    const oauthConfig: OAuthConfig = {
      clientId: this.config.clientId,
      clientSecret: this.config.clientSecret,
      redirectUri: this.config.redirectUri,
      authUrl: `${this.config.instanceUrl}/en-US/splunkd/__raw/services/oauth2/authorize`,
      tokenUrl: `${this.config.instanceUrl}/en-US/splunkd/__raw/services/oauth2/token`,
      scopes: ['search_read', 'indexes_read', 'apps_read'],
      provider: 'splunk'
    };

    const token = await this.oauthService.exchangeCodeForTokens(oauthConfig, code, codeVerifier);

    // Validate required scopes
    const requiredScopes = ['search_read', 'indexes_read'];
    if (!this.oauthService.validateScopes(requiredScopes, token.scopes)) {
      throw new Error('Insufficient permissions granted');
    }

    // Encrypt and store token
    const { encryptedToken, iv } = this.oauthService.encryptToken(token);
    const tokenId = `splunk_${userId}`;
    
    this.tokenStorage.set(tokenId, {
      encryptedToken,
      iv,
      expiresAt: token.expiresAt,
      lastRefreshed: new Date()
    });
  }

  private async getValidToken(userId: string): Promise<string> {
    const tokenId = `splunk_${userId}`;
    const storedToken = this.tokenStorage.get(tokenId);
    
    if (!storedToken) {
      throw new Error('No Splunk token found for user');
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
        authUrl: `${this.config!.instanceUrl}/en-US/splunkd/__raw/services/oauth2/authorize`,
        tokenUrl: `${this.config!.instanceUrl}/en-US/splunkd/__raw/services/oauth2/token`,
        scopes: ['search_read', 'indexes_read', 'apps_read'],
        provider: 'splunk'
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

  // Create search job
  async createSearchJob(userId: string, searchQuery: string, options?: Record<string, any>): Promise<SplunkSearchJob> {
    const accessToken = await this.getValidToken(userId);
    
    const searchParams = {
      search: searchQuery,
      output_mode: 'json',
      ...options
    };

    const response = await fetch(`${this.config!.instanceUrl}/services/search/jobs`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(searchParams).toString(),
    });

    if (!response.ok) {
      throw new Error(`Splunk API error: ${response.status} - ${await response.text()}`);
    }

    const data = await response.json();
    
    return {
      sid: data.sid,
      status: 'QUEUED',
      progress: 0,
      results_preview_count: 0,
      event_count: 0
    };
  }

  // Get search job status
  async getSearchJobStatus(userId: string, sid: string): Promise<SplunkSearchJob> {
    const accessToken = await this.getValidToken(userId);
    
    const response = await fetch(`${this.config!.instanceUrl}/services/search/jobs/${sid}?output_mode=json`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      throw new Error(`Splunk API error: ${response.status} - ${await response.text()}`);
    }

    const data = await response.json();
    const entry = data.entry?.[0]?.content;
    if (!entry) {
      throw new Error('Invalid search job response format');
    }

    return {
      sid: sid,
      status: entry.dispatchState,
      progress: parseFloat(entry.doneProgress) * 100,
      results_preview_count: parseInt(entry.resultPreviewCount) || 0,
      event_count: parseInt(entry.eventCount) || 0
    };
  }

  // Get search results
  async getSearchResults(userId: string, sid: string, options?: {
    count?: number;
    offset?: number;
  }): Promise<SplunkEvent[]> {
    const params = new URLSearchParams({
      output_mode: 'json',
      count: (options?.count || 100).toString(),
      offset: (options?.offset || 0).toString()
    });

    const accessToken = await this.getValidToken(userId);
    const response = await fetch(`${this.config!.instanceUrl}/services/search/jobs/${sid}/results?${params.toString()}`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      throw new Error(`Splunk API error: ${response.status} - ${await response.text()}`);
    }

    const data = await response.json();
    return data.results || [];
  }

  // Execute search and wait for results
  async executeSearch(userId: string, searchQuery: string, options?: {
    earliest_time?: string;
    latest_time?: string;
    max_count?: number;
    timeout?: number;
  }): Promise<SplunkEvent[]> {
    const job = await this.createSearchJob(userId, searchQuery, options);
    const timeout = options?.timeout || 30000; // 30 seconds default
    const startTime = Date.now();

    // Poll for job completion
    while (Date.now() - startTime < timeout) {
      const status = await this.getSearchJobStatus(userId, job.sid);
      
      if (status.status === 'DONE') {
        return this.getSearchResults(userId, job.sid, { count: options?.max_count });
      } else if (status.status === 'FAILED') {
        throw new Error('Search job failed');
      }
      
      // Wait 1 second before next poll
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    throw new Error('Search job timed out');
  }

  // Get indexes
  async getIndexes(userId: string): Promise<string[]> {
    const accessToken = await this.getValidToken(userId);
    const response = await fetch(`${this.config!.instanceUrl}/services/data/indexes?output_mode=json`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      throw new Error(`Splunk API error: ${response.status} - ${await response.text()}`);
    }

    const data = await response.json();
    return data.entry?.map((entry: any) => entry.name) || [];
  }

  // Test connection
  async testConnection(userId: string): Promise<{ success: boolean; message: string }> {
    try {
      const indexes = await this.getIndexes(userId);
      return { 
        success: true, 
        message: `Connected successfully. Found ${indexes.length} indexes.` 
      };
    } catch (error) {
      return { 
        success: false, 
        message: `Connection failed: ${error}` 
      };
    }
  }

  // Disconnect user
  async disconnect(userId: string): Promise<void> {
    const tokenId = `splunk_${userId}`;
    const storedToken = this.tokenStorage.get(tokenId);
    
    if (storedToken) {
      try {
        const token = this.oauthService.decryptToken(storedToken.encryptedToken, storedToken.iv);
        
        const oauthConfig: OAuthConfig = {
          clientId: this.config!.clientId,
          clientSecret: this.config!.clientSecret,
          redirectUri: this.config!.redirectUri,
          authUrl: `${this.config!.instanceUrl}/en-US/splunkd/__raw/services/oauth2/authorize`,
          tokenUrl: `${this.config!.instanceUrl}/en-US/splunkd/__raw/services/oauth2/token`,
          scopes: ['search_read', 'indexes_read', 'apps_read'],
          provider: 'splunk'
        };
        
        await this.oauthService.revokeToken(oauthConfig, token.accessToken);
      } catch (error) {
        console.warn('Failed to revoke Splunk token:', error);
      }
      
      this.tokenStorage.delete(tokenId);
    }
  }

  // Get connection status
  getConnectionStatus(userId: string): { connected: boolean; expiresAt?: Date; lastRefreshed?: Date } {
    const tokenId = `splunk_${userId}`;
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