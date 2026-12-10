import { DatabaseService } from '../src/services/database/DatabaseService';
import { LicensingService } from '../src/services/licensing/LicensingService';
import { getDatabaseConfig } from '../src/config/database';

async function seedDatabase() {
  console.log('Starting database seeding...');
  
  const config = getDatabaseConfig();
  const db = DatabaseService.getInstance(config);
  const licensingService = new LicensingService(db);

  try {
    await licensingService.initialize();

    // Create sample customers and subscriptions
    const sampleCustomers = [
      {
        customerId: '550e8400-e29b-41d4-a716-446655440001',
        companyName: 'TechCorp Inc.',
        planTier: 'Enterprise' as const,
        billingCycle: 'annual' as const
      },
      {
        customerId: '550e8400-e29b-41d4-a716-446655440002',
        companyName: 'SecureBank Ltd.',
        planTier: 'Professional' as const,
        billingCycle: 'monthly' as const
      },
      {
        customerId: '550e8400-e29b-41d4-a716-446655440003',
        companyName: 'HealthSystem Pro',
        planTier: 'Essential' as const,
        billingCycle: 'monthly' as const
      },
      {
        customerId: '550e8400-e29b-41d4-a716-446655440004',
        companyName: 'ManufacturingCo',
        planTier: 'Enterprise+ (Managed)' as const,
        billingCycle: 'annual' as const
      }
    ];

    // Plan configurations
    const planConfigs = {
      'Essential': {
        monthlyPrice: 499.00,
        annualPrice: 3050.00,
        features: {
          risk_assessment: true,
          compliance_monitoring: true,
          basic_reporting: true
        },
        limits: {
          api_calls_per_month: 10000,
          storage_gb: 50,
          users: 10,
          assessments_per_month: 100
        }
      },
      'Professional': {
        monthlyPrice: 1499.00,
        annualPrice: 12750.00,
        features: {
          risk_assessment: true,
          compliance_monitoring: true,
          threat_intelligence: true,
          advanced_reporting: true
        },
        limits: {
          api_calls_per_month: 50000,
          storage_gb: 200,
          users: 50,
          assessments_per_month: 500
        }
      },
      'Enterprise': {
        monthlyPrice: 3500.00,
        annualPrice: 35700.00,
        features: {
          risk_assessment: true,
          compliance_monitoring: true,
          threat_intelligence: true,
          incident_response: true,
          vulnerability_scanning: true,
          custom_integrations: true
        },
        limits: {
          api_calls_per_month: 200000,
          storage_gb: 1000,
          users: 200,
          assessments_per_month: 2000
        }
      },
      'Enterprise+ (Managed)': {
        monthlyPrice: 7000.00,
        annualPrice: 71400.00,
        features: {
          risk_assessment: true,
          compliance_monitoring: true,
          threat_intelligence: true,
          incident_response: true,
          vulnerability_scanning: true,
          penetration_testing: true,
          managed_services: true,
          dedicated_support: true
        },
        limits: {
          api_calls_per_month: 1000000,
          storage_gb: 5000,
          users: 1000,
          assessments_per_month: 10000
        }
      }
    };

    // Create subscriptions
    for (const customer of sampleCustomers) {
      const config = planConfigs[customer.planTier];
      
      console.log(`Creating subscription for ${customer.companyName}...`);
      
      const subscription = await licensingService.createSubscription({
        customerId: customer.customerId,
        planTier: customer.planTier,
        status: 'active',
        billingCycle: customer.billingCycle,
        monthlyPrice: config.monthlyPrice,
        annualPrice: config.annualPrice,
        features: config.features,
        limits: config.limits,
        startDate: new Date(2024, 0, 1), // January 1, 2024
      });

      console.log(`Created subscription ${subscription.id} for ${customer.companyName}`);

      // Generate sample usage data for the last 3 months
      const now = new Date();
      for (let monthOffset = 2; monthOffset >= 0; monthOffset--) {
        const month = new Date(now.getFullYear(), now.getMonth() - monthOffset, 1);
        
        // Generate random usage within limits
        const apiCalls = Math.floor(Math.random() * config.limits.api_calls_per_month * 0.8);
        const assessments = Math.floor(Math.random() * config.limits.assessments_per_month * 0.6);
        const storageUsage = Math.floor(Math.random() * config.limits.storage_gb * 0.7);

        // Record usage metrics throughout the month
        for (let day = 1; day <= 28; day++) {
          const date = new Date(month.getFullYear(), month.getMonth(), day);
          
          // Daily API calls (distributed throughout month)
          const dailyApiCalls = Math.floor(apiCalls / 28 + Math.random() * 100);
          if (dailyApiCalls > 0) {
            await licensingService.recordUsage(
              customer.customerId,
              'api_calls_per_month',
              dailyApiCalls,
              { date: date.toISOString().split('T')[0] }
            );
          }

          // Assessments (fewer, more sporadic)
          if (Math.random() < 0.3) {
            const dailyAssessments = Math.floor(Math.random() * 5) + 1;
            await licensingService.recordUsage(
              customer.customerId,
              'assessments_per_month',
              dailyAssessments,
              { date: date.toISOString().split('T')[0] }
            );
          }

          // Storage (gradual increase)
          if (day % 7 === 0) { // Weekly storage updates
            const storageIncrement = Math.floor(storageUsage / 4);
            if (storageIncrement > 0) {
              await licensingService.recordUsage(
                customer.customerId,
                'storage_gb',
                storageIncrement,
                { date: date.toISOString().split('T')[0] }
              );
            }
          }
        }

        console.log(`Generated usage data for ${customer.companyName} - ${month.toISOString().split('T')[0]}`);
      }
    }

    console.log('Database seeding completed successfully');
  } catch (error) {
    console.error('Seeding failed:', error);
    process.exit(1);
  } finally {
    await licensingService.shutdown();
  }
}

// Run seeding if this script is executed directly
if (require.main === module) {
  seedDatabase().catch(console.error);
}

export { seedDatabase };