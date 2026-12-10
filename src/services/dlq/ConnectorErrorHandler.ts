import { DLQService } from './DLQService';
import { DatabaseService } from '../database/DatabaseService';

export class ConnectorErrorHandler {
  private dlqService: DLQService;

  constructor() {
    this.dlqService = new DLQService(DatabaseService.getInstance());
  }

  /**
   * Handle connector errors by adding them to the DLQ
   */
  async handleConnectorError(
    tenantId: string,
    connectorType: string,
    eventData: any,
    error: Error,
    options: {
      connectorId?: string;
      originalEventId?: string;
      maxRetries?: number;
    } = {}
  ): Promise<string> {
    try {
      const dlqId = await this.dlqService.addToDLQ(
        tenantId,
        connectorType,
        eventData,
        error.message,
        {
          connectorId: options.connectorId,
          originalEventId: options.originalEventId,
          errorCode: (error as any).code || 'UNKNOWN_ERROR',
          stackTrace: error.stack,
          maxRetries: options.maxRetries || 3
        }
      );

      console.log(`Added connector error to DLQ: ${dlqId}`, {
        tenantId,
        connectorType,
        errorMessage: error.message
      });

      return dlqId;
    } catch (dlqError) {
      console.error('Failed to add error to DLQ:', dlqError);
      throw dlqError;
    }
  }

  /**
   * Wrapper for connector operations with automatic error handling
   */
  async executeWithErrorHandling<T>(
    tenantId: string,
    connectorType: string,
    eventData: any,
    operation: () => Promise<T>,
    options: {
      connectorId?: string;
      originalEventId?: string;
      maxRetries?: number;
    } = {}
  ): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      // Add to DLQ for retry
      await this.handleConnectorError(
        tenantId,
        connectorType,
        eventData,
        error as Error,
        options
      );
      
      // Re-throw the error so the caller can handle it appropriately
      throw error;
    }
  }

  /**
   * Check if an error should be retried based on error type
   */
  shouldRetry(error: Error): boolean {
    const retryableErrors = [
      'RATE_LIMITED',
      'TIMEOUT',
      'CONNECTION_ERROR',
      'TEMPORARY_FAILURE',
      'SERVICE_UNAVAILABLE'
    ];

    const errorCode = (error as any).code;
    return retryableErrors.includes(errorCode) || 
           error.message.includes('rate limit') ||
           error.message.includes('timeout') ||
           error.message.includes('connection');
  }

  /**
   * Determine max retries based on error type
   */
  getMaxRetries(error: Error): number {
    const errorCode = (error as any).code;
    
    switch (errorCode) {
      case 'RATE_LIMITED':
        return 5; // More retries for rate limits
      case 'TIMEOUT':
      case 'CONNECTION_ERROR':
        return 3; // Standard retries for network issues
      case 'AUTHENTICATION_ERROR':
      case 'AUTHORIZATION_ERROR':
        return 1; // Minimal retries for auth issues
      default:
        return 3; // Default retry count
    }
  }
}

// Singleton instance for the application
let errorHandler: ConnectorErrorHandler | null = null;

export function getConnectorErrorHandler(): ConnectorErrorHandler {
  if (!errorHandler) {
    errorHandler = new ConnectorErrorHandler();
  }
  return errorHandler;
}