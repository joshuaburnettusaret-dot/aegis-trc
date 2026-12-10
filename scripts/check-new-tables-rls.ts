#!/usr/bin/env ts-node
/**
 * Check New Tables for RLS Policies
 * 
 * This script checks if any new tables with tenant_id column are missing RLS policies.
 * Used in PR checks to ensure all new tenant-aware tables have proper RLS configuration.
 */

import { Pool } from 'pg';
import * as fs from 'fs';
import * as path from 'path';

interface TableInfo {
  tableName: string;
  hasRLS: boolean;
  hasPolicies: boolean;
  hasTenantId: boolean;
}

interface ValidationResult {
  success: boolean;
  tablesChecked: number;
  tablesWithoutRLS: TableInfo[];
  tablesWithoutPolicies: TableInfo[];
  message: string;
}

class RLSTableValidator {
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async validateAllTables(): Promise<ValidationResult> {
    const client = await this.pool.connect();
    
    try {
      // Get all tables with tenant_id column
      const tenantAwareTables = await this.getTenantAwareTables(client);
      
      // Check RLS enablement and policies for each table
      const validationResults: TableInfo[] = [];
      
      for (const tableName of tenantAwareTables) {
        const hasRLS = await this.checkRLSEnabled(client, tableName);
        const hasPolicies = await this.checkRLSPolicies(client, tableName);
        
        validationResults.push({
          tableName,
          hasRLS,
          hasPolicies,
          hasTenantId: true
        });
      }
      
      // Find tables without RLS or policies
      const tablesWithoutRLS = validationResults.filter(t => !t.hasRLS);
      const tablesWithoutPolicies = validationResults.filter(t => t.hasRLS && !t.hasPolicies);
      
      const success = tablesWithoutRLS.length === 0 && tablesWithoutPolicies.length === 0;
      
      let message = '';
      if (success) {
        message = `✅ All ${validationResults.length} tenant-aware tables have proper RLS configuration`;
      } else {
        message = '❌ RLS validation failed:\n';
        
        if (tablesWithoutRLS.length > 0) {
          message += `\n${tablesWithoutRLS.length} tables without RLS enabled:\n`;
          tablesWithoutRLS.forEach(t => {
            message += `  - ${t.tableName}\n`;
          });
        }
        
        if (tablesWithoutPolicies.length > 0) {
          message += `\n${tablesWithoutPolicies.length} tables without RLS policies:\n`;
          tablesWithoutPolicies.forEach(t => {
            message += `  - ${t.tableName}\n`;
          });
        }
        
        message += '\n⚠️  All tables with tenant_id column MUST have:\n';
        message += '  1. RLS enabled: ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;\n';
        message += '  2. RLS policies defined for SELECT, INSERT, UPDATE, DELETE operations\n';
      }
      
      return {
        success,
        tablesChecked: validationResults.length,
        tablesWithoutRLS,
        tablesWithoutPolicies,
        message
      };
      
    } finally {
      client.release();
    }
  }

  private async getTenantAwareTables(client: any): Promise<string[]> {
    const result = await client.query(`
      SELECT DISTINCT table_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
      AND column_name = 'tenant_id'
      AND table_name NOT LIKE 'pg_%'
      ORDER BY table_name
    `);
    
    return result.rows.map((row: any) => row.table_name);
  }

  private async checkRLSEnabled(client: any, tableName: string): Promise<boolean> {
    const result = await client.query(`
      SELECT rowsecurity 
      FROM pg_tables 
      WHERE schemaname = 'public' 
      AND tablename = $1
    `, [tableName]);
    
    return result.rows.length > 0 && result.rows[0].rowsecurity;
  }

  private async checkRLSPolicies(client: any, tableName: string): Promise<boolean> {
    const result = await client.query(`
      SELECT COUNT(*) as policy_count
      FROM pg_policies 
      WHERE schemaname = 'public' 
      AND tablename = $1
    `, [tableName]);
    
    return result.rows.length > 0 && parseInt(result.rows[0].policy_count) > 0;
  }

  async checkMigrationFiles(): Promise<{ hasIssues: boolean; message: string }> {
    const migrationsDir = path.join(process.cwd(), 'migrations');
    
    if (!fs.existsSync(migrationsDir)) {
      return {
        hasIssues: false,
        message: 'No migrations directory found'
      };
    }
    
    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();
    
    const issues: string[] = [];
    
    for (const file of migrationFiles) {
      const filePath = path.join(migrationsDir, file);
      const content = fs.readFileSync(filePath, 'utf-8').toLowerCase();
      
      // Check if migration creates tables with tenant_id
      const hasCreateTable = content.includes('create table');
      const hasTenantId = content.includes('tenant_id');
      const hasEnableRLS = content.includes('enable row level security');
      const hasCreatePolicy = content.includes('create policy');
      
      if (hasCreateTable && hasTenantId) {
        if (!hasEnableRLS) {
          issues.push(`${file}: Creates table with tenant_id but doesn't enable RLS`);
        }
        if (!hasCreatePolicy) {
          issues.push(`${file}: Creates table with tenant_id but doesn't create RLS policies`);
        }
      }
    }
    
    if (issues.length > 0) {
      return {
        hasIssues: true,
        message: '⚠️  Migration file issues found:\n' + issues.map(i => `  - ${i}`).join('\n')
      };
    }
    
    return {
      hasIssues: false,
      message: '✅ All migration files properly configure RLS'
    };
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

// CLI execution
async function main() {
  const databaseUrl = process.env.DATABASE_URL || 'postgresql://localhost:5432/aegis_test';
  
  console.log('🔍 Checking RLS configuration for all tenant-aware tables...');
  console.log('=============================================================\n');
  
  const validator = new RLSTableValidator(databaseUrl);
  
  try {
    // Check database tables
    const dbResult = await validator.validateAllTables();
    console.log(dbResult.message);
    console.log('');
    
    // Check migration files
    const migrationResult = await validator.checkMigrationFiles();
    console.log(migrationResult.message);
    console.log('');
    
    // Exit with appropriate code
    if (!dbResult.success || migrationResult.hasIssues) {
      console.log('❌ RLS validation failed!');
      console.log('');
      console.log('To fix these issues:');
      console.log('1. Enable RLS on all tables with tenant_id:');
      console.log('   ALTER TABLE <table_name> ENABLE ROW LEVEL SECURITY;');
      console.log('');
      console.log('2. Create RLS policies for each operation:');
      console.log('   CREATE POLICY <policy_name> ON <table_name>');
      console.log('     FOR <SELECT|INSERT|UPDATE|DELETE>');
      console.log('     USING (tenant_id = current_setting(\'app.current_tenant_id\')::uuid);');
      console.log('');
      process.exit(1);
    } else {
      console.log('✅ All RLS checks passed!');
      process.exit(0);
    }
    
  } catch (error) {
    console.error('❌ Error during RLS validation:', error);
    process.exit(1);
  } finally {
    await validator.close();
  }
}

if (require.main === module) {
  main();
}

export { RLSTableValidator, ValidationResult, TableInfo };