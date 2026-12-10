import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { createSecretsManager } from '../config/secrets';

class SecureSupabaseClient {
  private static instance: SecureSupabaseClient;
  private client: SupabaseClient | null = null;
  private secretsManager = createSecretsManager();

  private constructor() {}

  static getInstance(): SecureSupabaseClient {
    if (!SecureSupabaseClient.instance) {
      SecureSupabaseClient.instance = new SecureSupabaseClient();
    }
    return SecureSupabaseClient.instance;
  }

  async getClient(): Promise<SupabaseClient> {
    if (!this.client) {
      await this.initializeClient();
    }
    return this.client!;
  }

  private async initializeClient(): Promise<void> {
    try {
      const supabaseUrl = await this.secretsManager.getSecret('SUPABASE_URL');
      const supabaseAnonKey = await this.secretsManager.getSecret('SUPABASE_ANON_KEY');

      if (!supabaseUrl || !supabaseAnonKey) {
        throw new Error('Missing Supabase configuration. Please ensure SUPABASE_URL and SUPABASE_ANON_KEY are set in your secrets manager.');
      }

      this.client = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      });
    } catch (error) {
      console.error('Failed to initialize Supabase client:', error);
      throw error;
    }
  }

  async getServiceRoleClient(): Promise<SupabaseClient> {
    try {
      const supabaseUrl = await this.secretsManager.getSecret('SUPABASE_URL');
      const serviceRoleKey = await this.secretsManager.getSecret('SUPABASE_SERVICE_ROLE_KEY');

      if (!supabaseUrl || !serviceRoleKey) {
        throw new Error('Missing Supabase service role configuration. Please ensure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set in your secrets manager.');
      }

      return createClient(supabaseUrl, serviceRoleKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
    } catch (error) {
      console.error('Failed to initialize Supabase service role client:', error);
      throw error;
    }
  }

  async rotateKeys(): Promise<void> {
    try {
      // This would typically be called by an automated rotation process
      // The new keys would be obtained from Supabase dashboard/API
      console.log('Key rotation initiated. New keys should be updated in the secrets manager.');
      
      // Clear the current client to force re-initialization with new keys
      this.client = null;
      
      // Clear secrets cache to fetch new keys
      this.secretsManager.clearCache();
    } catch (error) {
      console.error('Failed to rotate Supabase keys:', error);
      throw error;
    }
  }
}

// Export singleton instance
export const secureSupabase = SecureSupabaseClient.getInstance();

// Convenience function for getting the client
export async function getSupabaseClient(): Promise<SupabaseClient> {
  return secureSupabase.getClient();
}

// Convenience function for getting service role client
export async function getSupabaseServiceClient(): Promise<SupabaseClient> {
  return secureSupabase.getServiceRoleClient();
}