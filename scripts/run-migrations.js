#!/usr/bin/env node

/**
 * Database Migration Runner
 * Runs all database migrations in the correct order for RLS testing
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://localhost:5432/aegis_test';

console.log('🗄️  Running database migrations...');
console.log(`Database URL: ${DATABASE_URL.replace(/:[^:@]*@/, ':***@')}`);

const migrations = [
  // Core schema migrations
  'db/migrations/security.sql',
  'db/migrations/compliance.sql', 
  'db/migrations/licensing.sql',
  
  // Numbered migrations in order
  'migrations/001_create_subscriptions_and_usage_tables.sql',
  'migrations/003_create_rbac_tables.sql',
  'migrations/004_create_validation_tables.sql',
  
  // RLS policies must be applied last
  'migrations/005_granular_rls_policies.sql'
];

let successCount = 0;
let errorCount = 0;

for (const migration of migrations) {
  const migrationPath = path.join(process.cwd(), migration);
  
  if (!fs.existsSync(migrationPath)) {
    console.log(`⚠️  Skipping ${migration} (file not found)`);
    continue;
  }
  
  try {
    console.log(`📄 Applying ${migration}...`);
    execSync(`psql "${DATABASE_URL}" -f "${migrationPath}"`, { 
      stdio: 'pipe',
      encoding: 'utf8'
    });
    console.log(`✅ ${migration} applied successfully`);
    successCount++;
  } catch (error) {
    console.error(`❌ Failed to apply ${migration}:`);
    console.error(error.stdout || error.message);
    errorCount++;
  }
}

console.log('\n📊 Migration Summary:');
console.log(`✅ Successful: ${successCount}`);
console.log(`❌ Failed: ${errorCount}`);

if (errorCount > 0) {
  console.log('\n⚠️  Some migrations failed. Please check the errors above.');
  process.exit(1);
} else {
  console.log('\n🎉 All migrations applied successfully!');
  console.log('Database is ready for RLS testing.');
}