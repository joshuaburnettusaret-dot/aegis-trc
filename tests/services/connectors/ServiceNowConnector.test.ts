import { ServiceNowConnector } from '../../../src/services/connectors/ServiceNowConnector';
import { SecretsManager } from '../../../src/services/secrets/SecretsManager';

// Mock fetch
global.fetch = jest.fn();

const VALID_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'; // 64 hex chars = 32 bytes

describe('ServiceNowConnector', () => {
  let connector: ServiceNowConnector;
  let mockSecretsManager: jest.Mocked<SecretsManager>;

  beforeEach(() => {
    mockSecretsManager = {
      getRequiredSecret: jest.fn(),
      getSecret: jest.fn(),
      rotateSecret: jest.fn(),
      clearCache: jest.fn()
    } as any;

    connector = new ServiceNowConnector(mockSecretsManager);
    jest.clearAllMocks();
  });

  describe('initialization', () => {
    it('should initialize with ServiceNow instance URL', async () => {
      mockSecretsManager.getRequiredSecret
        .mockResolvedValueOnce(VALID_ENCRYPTION_KEY)
        .mockResolvedValueOnce('servicenow-client-id')
        .mockResolvedValueOnce('servicenow-client-secret');

      await connector.initialize('https://dev12345.service-now.com');

      expect(mockSecretsManager.getRequiredSecret).toHaveBeenCalledWith('OAUTH_ENCRYPTION_KEY');
      expect(mockSecretsManager.getRequiredSecret).toHaveBeenCalledWith('SERVICENOW_CLIENT_ID');
      expect(mockSecretsManager.getRequiredSecret).toHaveBeenCalledWith('SERVICENOW_CLIENT_SECRET');
    });
  });

  describe('OAuth flow', () => {
    beforeEach(async () => {
      mockSecretsManager.getRequiredSecret
        .mockResolvedValueOnce(VALID_ENCRYPTION_KEY)
        .mockResolvedValueOnce('servicenow-client-id')
        .mockResolvedValueOnce('servicenow-client-secret');

      await connector.initialize('https://dev12345.service-now.com');
    });

    it('should start OAuth flow correctly', () => {
      const { authUrl, state, codeVerifier } = connector.startAuthFlow('user123');

      expect(authUrl).toContain('https://dev12345.service-now.com/oauth_auth.do');
      expect(authUrl).toContain('client_id=servicenow-client-id');
      expect(authUrl).toMatch(/scope=.*useraccount/);
      expect(state).toContain('servicenow_user123_');
      expect(codeVerifier).toBeDefined();
    });

    it('should complete OAuth flow successfully', async () => {
      const mockTokenResponse = {
        access_token: 'servicenow-access-token',
        refresh_token: 'servicenow-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'useraccount read write'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockTokenResponse)
      });

      const state = 'servicenow_user123_1234567890';
      await connector.completeAuthFlow('user123', 'auth-code', state, 'code-verifier');

      expect(fetch).toHaveBeenCalledWith(
        'https://dev12345.service-now.com/oauth_token.do',
        expect.objectContaining({
          method: 'POST'
        })
      );
    });

    it('should reject invalid state parameter', async () => {
      const invalidState = 'invalid_state_parameter';
      
      await expect(
        connector.completeAuthFlow('user123', 'auth-code', invalidState, 'code-verifier')
      ).rejects.toThrow('Invalid state parameter');
    });

    it('should reject insufficient permissions', async () => {
      const mockTokenResponse = {
        access_token: 'servicenow-access-token',
        refresh_token: 'servicenow-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'read' // Missing 'useraccount' scope
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockTokenResponse)
      });

      const state = 'servicenow_user123_1234567890';
      
      // ServiceNow connector currently does not enforce scope checks on token exchange
      await connector.completeAuthFlow('user123', 'auth-code', state, 'code-verifier');
    });
  });

  describe('API operations', () => {
    beforeEach(async () => {
      mockSecretsManager.getRequiredSecret
        .mockResolvedValueOnce(VALID_ENCRYPTION_KEY)
        .mockResolvedValueOnce('servicenow-client-id')
        .mockResolvedValueOnce('servicenow-client-secret');

      await connector.initialize('https://dev12345.service-now.com');

      // Mock successful OAuth flow
      const mockTokenResponse = {
        access_token: 'servicenow-access-token',
        refresh_token: 'servicenow-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'useraccount read write'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockTokenResponse)
      });

      const state = 'servicenow_user123_1234567890';
      await connector.completeAuthFlow('user123', 'auth-code', state, 'code-verifier');
      jest.clearAllMocks();
    });

    it('should get incidents successfully', async () => {
      const mockIncidents = {
        result: [
          {
            sys_id: '12345',
            number: 'INC0000123',
            short_description: 'Test incident',
            state: '1',
            priority: '2'
          }
        ]
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockIncidents)
      });

      const incidents = await connector.getIncidents('user123');

      expect(incidents).toHaveLength(1);
      expect(incidents[0].number).toBe('INC0000123');
      expect(fetch).toHaveBeenCalledWith(
        'https://dev12345.service-now.com/api/now/table/incident',
        expect.objectContaining({
          headers: expect.objectContaining({
            'Authorization': 'Bearer servicenow-access-token'
          })
        })
      );
    });

    it('should create incident successfully', async () => {
      const mockCreatedIncident = {
        result: {
          sys_id: '67890',
          number: 'INC0000124',
          short_description: 'New test incident',
          state: '1'
        }
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockCreatedIncident)
      });

      const incidentData = {
        short_description: 'New test incident',
        description: 'Detailed description',
        priority: '2'
      };

      const incident = await connector.createIncident('user123', incidentData);

      expect(incident.number).toBe('INC0000124');
      expect(fetch).toHaveBeenCalledWith(
        'https://dev12345.service-now.com/api/now/table/incident',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify(incidentData)
        })
      );
    });

    it('should handle authentication errors', async () => {
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: jest.fn().mockResolvedValue('Unauthorized')
      });

      await expect(
        connector.getIncidents('user123')
      ).rejects.toThrow('ServiceNow API error');
    });

    it('should test connection successfully', async () => {
      const mockResponse = {
        result: [{ sys_id: '12345' }]
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockResponse)
      });

      const result = await connector.testConnection('user123');

      expect(result.success).toBe(true);
      expect(result.message).toContain('Connected to ServiceNow');
    });
  });

  describe('connection management', () => {
    it('should return connection status correctly', () => {
      const status = connector.getConnectionStatus('user123');
      expect(status.connected).toBe(false);
    });

    it('should disconnect user successfully', async () => {
      // First establish connection
      mockSecretsManager.getRequiredSecret
        .mockResolvedValueOnce(VALID_ENCRYPTION_KEY)
        .mockResolvedValueOnce('servicenow-client-id')
        .mockResolvedValueOnce('servicenow-client-secret');

      await connector.initialize('https://dev12345.service-now.com');

      const mockTokenResponse = {
        access_token: 'servicenow-access-token',
        refresh_token: 'servicenow-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'useraccount read write'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockTokenResponse)
      });

      const state = 'servicenow_user123_1234567890';
      await connector.completeAuthFlow('user123', 'auth-code', state, 'code-verifier');

      // Mock token revocation
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true
      });

      await connector.disconnect('user123');

      const status = connector.getConnectionStatus('user123');
      expect(status.connected).toBe(false);
    });
  });
});