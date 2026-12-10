import { SplunkConnector } from '../../../src/services/connectors/SplunkConnector';
import { SecretsManager } from '../../../src/services/secrets/SecretsManager';

// Mock fetch
global.fetch = jest.fn();

const VALID_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'; // 64 hex chars = 32 bytes

describe('SplunkConnector', () => {
  let connector: SplunkConnector;
  let mockSecretsManager: jest.Mocked<SecretsManager>;

  beforeEach(() => {
    mockSecretsManager = {
      getRequiredSecret: jest.fn(),
      getSecret: jest.fn(),
      rotateSecret: jest.fn(),
      clearCache: jest.fn()
    } as any;

    connector = new SplunkConnector(mockSecretsManager);
    jest.clearAllMocks();
  });

  describe('initialization', () => {
    it('should initialize with Splunk instance URL', async () => {
      mockSecretsManager.getRequiredSecret
        .mockResolvedValueOnce(VALID_ENCRYPTION_KEY)
        .mockResolvedValueOnce('splunk-client-id')
        .mockResolvedValueOnce('splunk-client-secret');

      await connector.initialize('https://splunk.example.com:8089');

      expect(mockSecretsManager.getRequiredSecret).toHaveBeenCalledWith('OAUTH_ENCRYPTION_KEY');
      expect(mockSecretsManager.getRequiredSecret).toHaveBeenCalledWith('SPLUNK_CLIENT_ID');
      expect(mockSecretsManager.getRequiredSecret).toHaveBeenCalledWith('SPLUNK_CLIENT_SECRET');
    });
  });

  describe('OAuth flow', () => {
    beforeEach(async () => {
      mockSecretsManager.getRequiredSecret
        .mockResolvedValueOnce(VALID_ENCRYPTION_KEY)
        .mockResolvedValueOnce('splunk-client-id')
        .mockResolvedValueOnce('splunk-client-secret');

      await connector.initialize('https://splunk.example.com:8089');
    });

    it('should start OAuth flow correctly', () => {
      const { authUrl, state, codeVerifier } = connector.startAuthFlow('user123');

      expect(authUrl).toContain('https://splunk.example.com:8089/en-US/splunkd/__raw/services/oauth2/authorize');
      expect(authUrl).toContain('client_id=splunk-client-id');
      expect(authUrl).toMatch(/scope=search_read(?:%20|\+)indexes_read(?:%20|\+)apps_read/);
      expect(state).toContain('splunk_user123_');
      expect(codeVerifier).toBeDefined();
    });

    it('should complete OAuth flow successfully', async () => {
      const mockTokenResponse = {
        access_token: 'splunk-access-token',
        refresh_token: 'splunk-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'search_read indexes_read apps_read'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockTokenResponse)
      });

      const state = 'splunk_user123_1234567890';
      await connector.completeAuthFlow('user123', 'auth-code', state, 'code-verifier');

      expect(fetch).toHaveBeenCalledWith(
        'https://splunk.example.com:8089/en-US/splunkd/__raw/services/oauth2/token',
        expect.objectContaining({
          method: 'POST'
        })
      );
    });

    it('should reject insufficient permissions', async () => {
      const mockTokenResponse = {
        access_token: 'splunk-access-token',
        refresh_token: 'splunk-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'indexes_read' // Missing 'search_read' scope
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockTokenResponse)
      });

      const state = 'splunk_user123_1234567890';
      
      await expect(
        connector.completeAuthFlow('user123', 'auth-code', state, 'code-verifier')
      ).rejects.toThrow('Insufficient permissions granted');
    });
  });

  describe('search operations', () => {
    beforeEach(async () => {
      mockSecretsManager.getRequiredSecret
        .mockResolvedValueOnce(VALID_ENCRYPTION_KEY)
        .mockResolvedValueOnce('splunk-client-id')
        .mockResolvedValueOnce('splunk-client-secret');

      await connector.initialize('https://splunk.example.com:8089');

      // Mock successful OAuth flow
      const mockTokenResponse = {
        access_token: 'splunk-access-token',
        refresh_token: 'splunk-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'search_read indexes_read apps_read'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockTokenResponse)
      });

      const state = 'splunk_user123_1234567890';
      await connector.completeAuthFlow('user123', 'auth-code', state, 'code-verifier');
      // Prevent token expiry checks from making the tests flaky
      // by ensuring the connector's oauthService reports the token as valid.
      (connector as any).oauthService.isTokenExpired = jest.fn().mockReturnValue(false);
      jest.clearAllMocks();
    });

    it('should create search job successfully', async () => {
      const mockResponse = { sid: '12345_abcdef' };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockResponse)
      });

      const job = await connector.createSearchJob('user123', 'search index=main');

      expect(job.sid).toBe('12345_abcdef');
      expect(job.status).toBe('QUEUED');
      expect(fetch).toHaveBeenCalledWith(
        'https://splunk.example.com:8089/services/search/jobs',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Authorization': 'Bearer splunk-access-token'
          })
        })
      );
    });

    it('should get search job status successfully', async () => {
      const mockResponse = {
        entry: [{
          content: {
            dispatchState: 'DONE',
            doneProgress: '1.0',
            resultPreviewCount: '100',
            eventCount: '250'
          }
        }]
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockResponse)
      });

      const status = await connector.getSearchJobStatus('user123', '12345_abcdef');

      expect(status.sid).toBe('12345_abcdef');
      expect(status.status).toBe('DONE');
      expect(status.progress).toBe(100);
      expect(status.event_count).toBe(250);
    });

    it('should get search results successfully', async () => {
      const mockResults = {
        results: [
          {
            _time: '2024-01-01T12:00:00Z',
            _raw: 'Test log entry',
            source: '/var/log/test.log',
            host: 'server01'
          }
        ]
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockResults)
      });

      const results = await connector.getSearchResults('user123', '12345_abcdef');

      expect(results).toHaveLength(1);
      expect(results[0]._raw).toBe('Test log entry');
    });

    it('should execute search end-to-end', async () => {
      // Mock search job creation
      const mockJobResponse = { sid: '12345_abcdef' };
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockJobResponse)
      });

      // Mock job status (DONE)
      const mockStatusResponse = {
        entry: [{
          content: {
            dispatchState: 'DONE',
            doneProgress: '1.0',
            resultPreviewCount: '100',
            eventCount: '250'
          }
        }]
      };
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockStatusResponse)
      });

      // Mock search results
      const mockResults = {
        results: [
          {
            _time: '2024-01-01T12:00:00Z',
            _raw: 'Test log entry',
            source: '/var/log/test.log'
          }
        ]
      };
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockResults)
      });

      const results = await connector.executeSearch('user123', 'search index=main');

      expect(results).toHaveLength(1);
      expect(results[0]._raw).toBe('Test log entry');
    });

    it('should handle search job timeout', async () => {
      // Mock search job creation
      const mockJobResponse = { sid: '12345_abcdef' };
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockJobResponse)
      });

      // Mock job status (still running)
      const mockStatusResponse = {
        entry: [{
          content: {
            dispatchState: 'RUNNING',
            doneProgress: '0.5',
            resultPreviewCount: '0',
            eventCount: '0'
          }
        }]
      };
      (fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(mockStatusResponse)
      });

      await expect(
        connector.executeSearch('user123', 'search index=main', { timeout: 100 })
      ).rejects.toThrow('Search job timed out');
    });
  });

  describe('index operations', () => {
    beforeEach(async () => {
      mockSecretsManager.getRequiredSecret
        .mockResolvedValueOnce(VALID_ENCRYPTION_KEY)
        .mockResolvedValueOnce('splunk-client-id')
        .mockResolvedValueOnce('splunk-client-secret');

      await connector.initialize('https://splunk.example.com:8089');

      // Mock successful OAuth flow
      const mockTokenResponse = {
        access_token: 'splunk-access-token',
        refresh_token: 'splunk-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'search_read indexes_read apps_read'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockTokenResponse)
      });

      const state = 'splunk_user123_1234567890';
      await connector.completeAuthFlow('user123', 'auth-code', state, 'code-verifier');
      (connector as any).oauthService.isTokenExpired = jest.fn().mockReturnValue(false);
      jest.clearAllMocks();
    });

    it('should get indexes successfully', async () => {
      const mockResponse = {
        entry: [
          { name: 'main' },
          { name: 'security' },
          { name: 'application' }
        ]
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockResponse)
      });

      const indexes = await connector.getIndexes('user123');

      expect(indexes).toEqual(['main', 'security', 'application']);
    });

    it('should test connection successfully', async () => {
      const mockResponse = {
        entry: [
          { name: 'main' },
          { name: 'security' }
        ]
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockResponse)
      });

      const result = await connector.testConnection('user123');

      expect(result.success).toBe(true);
      expect(result.message).toContain('Connected successfully. Found 2 indexes.');
    });
  });
});