import { OAuthService, OAuthConfig } from '../../../src/services/connectors/OAuthService';
import { SecretsManager } from '../../../src/services/secrets/SecretsManager';
import crypto from 'crypto';

// Mock fetch
global.fetch = jest.fn();

const VALID_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'; // 64 hex chars = 32 bytes

describe('OAuthService', () => {
  let oauthService: OAuthService;
  let mockSecretsManager: jest.Mocked<SecretsManager>;

  const mockConfig: OAuthConfig = {
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    redirectUri: 'http://localhost:3000/callback',
    authUrl: 'https://example.com/oauth/authorize',
    tokenUrl: 'https://example.com/oauth/token',
    scopes: ['read', 'write'],
    provider: 'generic'
  };

  beforeEach(() => {
    mockSecretsManager = {
      getRequiredSecret: jest.fn().mockResolvedValue(VALID_ENCRYPTION_KEY),
      getSecret: jest.fn(),
      rotateSecret: jest.fn(),
      clearCache: jest.fn()
    } as any;

    oauthService = new OAuthService(mockSecretsManager);
    jest.clearAllMocks();
  });

  describe('initialization', () => {
    it('should initialize successfully with encryption key', async () => {
      await oauthService.initialize();
      expect(mockSecretsManager.getRequiredSecret).toHaveBeenCalledWith('OAUTH_ENCRYPTION_KEY');
    });
  });

  describe('generateAuthUrl', () => {
    it('should generate correct authorization URL', () => {
      const state = 'test-state';
      const url = oauthService.generateAuthUrl(mockConfig, state);

      expect(url).toContain('https://example.com/oauth/authorize');
      expect(url).toContain('client_id=test-client-id');
      expect(url).toContain('redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fcallback');
      expect(url).toMatch(/scope=read(?:%20|\+)write/);
      expect(url).toContain('state=test-state');
      expect(url).toContain('response_type=code');
    });

    it('should include PKCE parameters when provided', () => {
      const state = 'test-state';
      const codeChallenge = 'test-challenge';
      const url = oauthService.generateAuthUrl(mockConfig, state, codeChallenge);

      expect(url).toContain('code_challenge=test-challenge');
      expect(url).toContain('code_challenge_method=S256');
    });
  });

  describe('exchangeCodeForTokens', () => {
    it('should exchange authorization code for tokens successfully', async () => {
      const mockTokenResponse = {
        access_token: 'test-access-token',
        refresh_token: 'test-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'read write'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockTokenResponse)
      });

      const token = await oauthService.exchangeCodeForTokens(mockConfig, 'auth-code');

      expect(token.accessToken).toBe('test-access-token');
      expect(token.refreshToken).toBe('test-refresh-token');
      expect(token.tokenType).toBe('Bearer');
      expect(token.scopes).toEqual(['read', 'write']);
      expect(token.expiresAt).toBeInstanceOf(Date);
    });

    it('should handle token exchange errors', async () => {
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: jest.fn().mockResolvedValue('Invalid request')
      });

      await expect(
        oauthService.exchangeCodeForTokens(mockConfig, 'invalid-code')
      ).rejects.toThrow('Token exchange failed: 400 - Invalid request');
    });

    it('should handle OAuth error responses', async () => {
      const errorResponse = {
        error: 'invalid_grant',
        error_description: 'Authorization code is invalid'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(errorResponse)
      });

      await expect(
        oauthService.exchangeCodeForTokens(mockConfig, 'invalid-code')
      ).rejects.toThrow('OAuth error: invalid_grant - Authorization code is invalid');
    });
  });

  describe('refreshToken', () => {
    it('should refresh token successfully', async () => {
      const mockRefreshResponse = {
        access_token: 'new-access-token',
        refresh_token: 'new-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockRefreshResponse)
      });

      const token = await oauthService.refreshToken(mockConfig, 'old-refresh-token');

      expect(token.accessToken).toBe('new-access-token');
      expect(token.refreshToken).toBe('new-refresh-token');
      expect(fetch).toHaveBeenCalledWith(
        mockConfig.tokenUrl,
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/x-www-form-urlencoded'
          })
        })
      );
    });

    it('should keep old refresh token if new one not provided', async () => {
      const mockRefreshResponse = {
        access_token: 'new-access-token',
        token_type: 'Bearer',
        expires_in: 3600
        // No refresh_token in response
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockRefreshResponse)
      });

      const token = await oauthService.refreshToken(mockConfig, 'old-refresh-token');

      expect(token.accessToken).toBe('new-access-token');
      expect(token.refreshToken).toBe('old-refresh-token');
    });
  });

  describe('token encryption/decryption', () => {
    beforeEach(async () => {
      await oauthService.initialize();
    });

    it('should encrypt and decrypt tokens correctly', () => {
      const originalToken = {
        accessToken: 'test-access-token',
        refreshToken: 'test-refresh-token',
        tokenType: 'Bearer',
        expiresAt: new Date('2024-12-31T23:59:59Z'),
        scopes: ['read', 'write'],
        encryptedAt: new Date()
      };

      const { encryptedToken, iv } = oauthService.encryptToken(originalToken);
      expect(encryptedToken).toBeDefined();
      expect(iv).toBeDefined();

      const decryptedToken = oauthService.decryptToken(encryptedToken, iv);
      expect(decryptedToken.accessToken).toBe(originalToken.accessToken);
      expect(decryptedToken.refreshToken).toBe(originalToken.refreshToken);
      expect(decryptedToken.tokenType).toBe(originalToken.tokenType);
      expect(decryptedToken.scopes).toEqual(originalToken.scopes);
    });
  });

  describe('token expiration', () => {
    it('should correctly identify expired tokens', () => {
      const expiredToken = {
        accessToken: 'test-token',
        tokenType: 'Bearer',
        expiresAt: new Date(Date.now() - 10000), // 10 seconds ago
        scopes: ['read'],
        encryptedAt: new Date()
      };

      expect(oauthService.isTokenExpired(expiredToken)).toBe(true);
    });

    it('should correctly identify valid tokens', () => {
      const validToken = {
        accessToken: 'test-token',
        tokenType: 'Bearer',
        expiresAt: new Date(Date.now() + 3600000), // 1 hour from now
        scopes: ['read'],
        encryptedAt: new Date()
      };

      expect(oauthService.isTokenExpired(validToken)).toBe(false);
    });

    it('should consider tokens near expiry as expired (buffer)', () => {
      const nearExpiryToken = {
        accessToken: 'test-token',
        tokenType: 'Bearer',
        expiresAt: new Date(Date.now() + 2 * 60 * 1000), // 2 minutes from now (less than 5-minute buffer)
        scopes: ['read'],
        encryptedAt: new Date()
      };

      expect(oauthService.isTokenExpired(nearExpiryToken)).toBe(true);
    });
  });

  describe('PKCE generation', () => {
    it('should generate valid PKCE parameters', () => {
      const { codeVerifier, codeChallenge } = oauthService.generatePKCE();

      expect(codeVerifier).toBeDefined();
      expect(codeChallenge).toBeDefined();
      expect(codeVerifier.length).toBeGreaterThan(0);
      expect(codeChallenge.length).toBeGreaterThan(0);

      // Verify challenge is correct SHA256 hash of verifier
      const expectedChallenge = crypto
        .createHash('sha256')
        .update(codeVerifier)
        .digest('base64url');
      
      expect(codeChallenge).toBe(expectedChallenge);
    });
  });

  describe('scope validation', () => {
    it('should validate scopes correctly', () => {
      const requiredScopes = ['read', 'write'];
      const tokenScopes = ['read', 'write', 'admin'];

      expect(oauthService.validateScopes(requiredScopes, tokenScopes)).toBe(true);
    });

    it('should fail validation for insufficient scopes', () => {
      const requiredScopes = ['read', 'write', 'admin'];
      const tokenScopes = ['read', 'write'];

      expect(oauthService.validateScopes(requiredScopes, tokenScopes)).toBe(false);
    });
  });

  describe('token revocation', () => {
    it('should attempt to revoke token', async () => {
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true
      });

      await expect(
        oauthService.revokeToken(mockConfig, 'token-to-revoke')
      ).resolves.not.toThrow();

      expect(fetch).toHaveBeenCalledWith(
        'https://example.com/oauth/revoke',
        expect.objectContaining({
          method: 'POST'
        })
      );
    });

    it('should not throw error if revocation fails', async () => {
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 400
      });

      await expect(
        oauthService.revokeToken(mockConfig, 'token-to-revoke')
      ).resolves.not.toThrow();
    });
  });
});