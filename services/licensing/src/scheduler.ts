import * as cron from 'node-cron';
import { LicensingService } from './index';
import pino from 'pino';

const logger = pino({ level: 'info' });

export class UsageReportScheduler {
  private licensing: LicensingService;
  private monthlyReportTask?: cron.ScheduledTask;

  constructor(licensing: LicensingService) {
    this.licensing = licensing;
  }

  start(): void {
    // Schedule monthly usage report generation at UTC 00:05 on 1st of each month
    this.monthlyReportTask = cron.schedule('5 0 1 * *', async () => {
      try {
        const now = new Date();
        const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const year = lastMonth.getFullYear();
        const month = lastMonth.getMonth() + 1;

        logger.info('Starting scheduled monthly usage report generation', { year, month });
        
        await this.licensing.generateMonthlyUsageReport(year, month);
        
        logger.info('Monthly usage report generation completed', { year, month });
      } catch (error: any) {
        logger.error('Error in scheduled monthly usage report', { error: error.message });
      }
    }, {
      timezone: 'UTC',
    });

    logger.info('Usage report scheduler started');
  }

  stop(): void {
    if (this.monthlyReportTask) {
      this.monthlyReportTask.stop();
      this.monthlyReportTask = undefined;
      logger.info('Usage report scheduler stopped');
    }
  }

  // Manual trigger for testing
  async generateReportNow(year?: number, month?: number): Promise<void> {
    const now = new Date();
    const targetYear = year || now.getFullYear();
    const targetMonth = month || now.getMonth() + 1;

    logger.info('Manually triggering usage report generation', { 
      year: targetYear, 
      month: targetMonth 
    });

    await this.licensing.generateMonthlyUsageReport(targetYear, targetMonth);
    
    logger.info('Manual usage report generation completed', { 
      year: targetYear, 
      month: targetMonth 
    });
  }
}

export default UsageReportScheduler;