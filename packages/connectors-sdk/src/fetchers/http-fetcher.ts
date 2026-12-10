import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { Fetcher, FetchOptions, AuthProvider, ObservabilityHooks } from '../interfaces';
import { RetryHandler, RateLimiter, ConnectorCircuitBreaker } from '../utils/retry';
import { ConnectorLogger } from '../utils/logger';

export class HttpFetcher implements Fetcher {
  private client: AxiosInstance;
  private authProvider: AuthProvider;
  private retryHandler: RetryHandler;
  private rateLimiter?: RateLimiter;
  private circuitBreaker: ConnectorCircuitBreaker;
  private logger: ConnectorLogger;
  private hooks?: ObservabilityHooks;

  constructor(
    baseURL: string,
    authProvider: AuthProvider,
    options: {
      rateLimiter?: RateLimiter;
      retryOptions?: any;
      circuitBreakerOptions?: any;
      logger?: ConnectorLogger;
      hooks?: ObservabilityHooks;
    } = {}
  ) {
    this.authProvider = authProvider;
    this.retryHandler = new RetryHandler(options.retryOptions);
    this.rateLimiter = options.rateLimiter;
    this.circuitBreaker = new ConnectorCircuitBreaker(options.circuitBreakerOptions);
    this.logger = options.logger || new ConnectorLogger();
    this.hooks = options.hooks;

    this.client = axios.create({
      baseURL,
      timeout: 30000,
      headers: {
        'User-Agent': 'Aegis-Connector-SDK/1.0.0',
        'Accept': 'application/json',
        'Content-Type': 'application/json',
      },
    });

    this.setupInterceptors();
  }

  private setupInterceptors(): void {
    // Request interceptor for auth
    this.client.interceptors.request.use(async (config) => {
      const credentials = await this.authProvider.authenticate();
      
      switch (credentials.type) {
        case 'token':
          config.headers.Authorization = `Bearer ${credentials.token}`;
          break;
        case 'api_key':
          if (credentials.apiSecret) {
            config.headers.Authorization = `Basic ${Buffer.from(`${credentials.apiKey}:${credentials.apiSecret}`).toString('base64')}`;
          } else {
            config.headers['X-API-Key'] = credentials.apiKey;
          }
          break;
        case 'oauth':
          config.headers.Authorization = `Bearer ${credentials.accessToken}`;
          break;
        case 'basic':
          config.headers.Authorization = `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`).toString('base64')}`;
          break;
      }

      return config;
    });

    // Response interceptor for error handling
    this.client.interceptors.response.use(
      (response) => response,
      async (error) => {
        if (error.response?.status === 401) {
          // Try to refresh auth if possible
          if (this.authProvider.refreshAuth) {
            try {
              await this.authProvider.refreshAuth();
              // Retry the original request
              return this.client.request(error.config);
            } catch (refreshError) {
              this.logger.error('Auth refresh failed', { error: refreshError });
            }
          }
        }
        return Promise.reject(error);
      }
    );
  }

  async fetch<T = any>(url: string, options: FetchOptions = {}): Promise<T> {
    const startTime = Date.now();
    
    if (this.hooks?.onRequest) {
      this.hooks.onRequest(url, options);
    }

    if (this.rateLimiter) {
      await this.rateLimiter.acquire();
    }

    const axiosConfig: AxiosRequestConfig = {
      method: options.method || 'GET',
      url,
      headers: options.headers,
      data: options.body,
      timeout: options.timeout || 30000,
    };

    try {
      const response = await this.circuitBreaker.execute(async () => {
        return this.retryHandler.execute(async () => {
          return this.client.request<T>(axiosConfig);
        });
      });

      const duration = Date.now() - startTime;
      
      if (this.hooks?.onResponse) {
        this.hooks.onResponse(url, duration, response.status);
      }

      this.logger.debug('HTTP request successful', {
        url,
        method: options.method || 'GET',
        status: response.status,
        duration,
      });

      return response.data;
    } catch (error: any) {
      const duration = Date.now() - startTime;
      
      if (this.hooks?.onError) {
        this.hooks.onError(url, error);
      }

      this.logger.error('HTTP request failed', {
        url,
        method: options.method || 'GET',
        error: error.message,
        status: error.response?.status,
        duration,
      });

      throw error;
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.fetch('/health', { timeout: 5000 });
      return true;
    } catch (error) {
      this.logger.warn('Health check failed', { error });
      return false;
    }
  }
}