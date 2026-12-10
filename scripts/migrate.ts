import { readFileSync } from 'fs';
import { join } from 'path';
import { DatabaseService } from '../src/services/database/DatabaseService';
import { getDatabaseConfig } from '../src/config/database';

async function runMigrations() {
  console.log('Starting database migrations...');
  
  const config = getDatabaseConfig();
  const db = DatabaseService.getInstance(config);

  try {
    // Test connection
    const isHealthy = await db.healthCheck();
    if (!isHealthy) {
      throw new Error('Database connection failed');
    }

    console.log('Database connection established');

    // Create migrations table if it doesn't exist
    await db.query(`
      CREATE TABLE IF NOT EXISTS migrations (
        id SERIAL PRIMARY KEY,
        filename VARCHAR(255) NOT NULL UNIQUE,
        executed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // Read and execute migration file
    const migrationFile = '001_create_subscriptions_and_usage_tables.sql';
    const migrationPath = join(process.cwd(), 'migrations', migrationFile);
    
    try {
      const migrationSQL = readFileSync(migrationPath, 'utf8');
      
      // Check if migration already executed
      const existingMigration = await db.query(
        'SELECT id FROM migrations WHERE filename = $1',
        [migrationFile]
      );

      if (existingMigration.rows.length > 0) {
        console.log(`Migration ${migrationFile} already executed, skipping...`);
        return;
      }

      // Execute migration in transaction
      await db.transaction(async (client) => {
        console.log(`Executing migration: ${migrationFile}`);
        await client.query(migrationSQL);
        
        // Record migration
        await client.query(
          'INSERT INTO migrations (filename) VALUES ($1)',
          [migrationFile]
        );
      });

      console.log(`Migration ${migrationFile} executed successfully`);
    } catch (error) {
      console.error(`Failed to execute migration ${migrationFile}:`, error);
      throw error;
    }

    console.log('All migrations completed successfully');
  } catch (error) {
    console.error('Migration failed:', error);
    process.exit(1);
  } finally {
    await db.close();
  }
}

// Run migrations if this script is executed directly
if (require.main === module) {
  runMigrations().catch(console.error);
}

export { runMigrations };