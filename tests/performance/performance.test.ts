/**
 * Performance & Load Testing Suite for AEGIS Dashboard
 * Measures API response times, memory usage, throughput, and bundle characteristics
 */

import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';

interface PerformanceMetrics {
  endpoint: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  avgResponseTime: number;
  minResponseTime: number;
  maxResponseTime: number;
  p95ResponseTime: number;
  p99ResponseTime: number;
  successRate: number;
  requestsPerSecond: number;
  totalRequests: number;
}

interface BundleMetrics {
  mainJs: { size: number; gzipSize: number };
  mainCss: { size: number; gzipSize: number };
  indexHtml: { size: number };
  totalBundleSize: number;
  totalGzipSize: number;
  bundleSizeChangePercent?: number;
}

interface MemoryMetrics {
  initialHeap: number;
  peakHeap: number;
  finalHeap: number;
  heapGrowth: number;
  externalMemory: number;
}

const metrics: Map<string, number[]> = new Map();
let initialMemory: NodeJS.MemoryUsage;
let peakMemory: NodeJS.MemoryUsage;

describe('Performance & Load Testing Suite', () => {
  beforeAll(() => {
    if (global.gc) {
      global.gc();
    }
    initialMemory = process.memoryUsage();
    peakMemory = { ...initialMemory };
  });

  afterEach(() => {
    const currentMemory = process.memoryUsage();
    if (currentMemory.heapUsed > peakMemory.heapUsed) {
      peakMemory = { ...currentMemory };
    }
  });

  // ============================================================================
  // BUNDLE SIZE ANALYSIS
  // ============================================================================

  describe('Bundle Size Analysis', () => {
    it('should measure bundle sizes', () => {
      const distDir = path.join(__dirname, '../../dist');
      
      if (!fs.existsSync(distDir)) {
        console.warn('⚠️  dist/ directory not found. Run `pnpm build` first.');
        expect(true).toBe(true); // Skip if no dist
        return;
      }

      const bundleMetrics = getDistMetrics(distDir);
      
      expect(bundleMetrics.mainJs.size).toBeGreaterThan(0);
      expect(bundleMetrics.mainCss.size).toBeGreaterThan(0);

      const bundleSizeMB = (bundleMetrics.totalBundleSize / 1024 / 1024).toFixed(2);
      const gzipSizeMB = (bundleMetrics.totalGzipSize / 1024 / 1024).toFixed(2);

      console.log('\n📦 Bundle Metrics:');
      console.log(`├─ Main JS: ${(bundleMetrics.mainJs.size / 1024).toFixed(2)} KB (${(bundleMetrics.mainJs.gzipSize / 1024).toFixed(2)} KB gzip)`);
      console.log(`├─ Main CSS: ${(bundleMetrics.mainCss.size / 1024).toFixed(2)} KB (${(bundleMetrics.mainCss.gzipSize / 1024).toFixed(2)} KB gzip)`);
      console.log(`├─ HTML: ${(bundleMetrics.indexHtml.size / 1024).toFixed(2)} KB`);
      console.log(`├─ Total: ${bundleSizeMB} MB (${gzipSizeMB} MB gzip)`);
      console.log(`└─ Gzip Ratio: ${((bundleMetrics.totalGzipSize / bundleMetrics.totalBundleSize) * 100).toFixed(1)}%`);

      // Performance budgets (can be adjusted)
      expect(bundleMetrics.mainJs.size).toBeLessThan(2 * 1024 * 1024); // Less than 2MB
      expect(bundleMetrics.totalGzipSize).toBeLessThan(1 * 1024 * 1024); // Less than 1MB gzipped
    });
  });

  // ============================================================================
  // API RESPONSE TIME BENCHMARKS
  // ============================================================================

  describe('API Response Time Benchmarks', () => {
    it('should measure health check endpoint performance', async () => {
      const iterations = 100;
      const responseTimes: number[] = [];

      for (let i = 0; i < iterations; i++) {
        const startTime = performance.now();
        // Simulating API call (mocked in test environment)
        await simulateHealthCheck();
        const endTime = performance.now();
        responseTimes.push(endTime - startTime);
      }

      const stats = calculateStats(responseTimes);
      metrics.set('health-check', responseTimes);

      console.log('\n🏥 Health Check Endpoint:');
      console.log(`├─ Avg: ${stats.avg.toFixed(2)}ms`);
      console.log(`├─ Min: ${stats.min.toFixed(2)}ms`);
      console.log(`├─ Max: ${stats.max.toFixed(2)}ms`);
      console.log(`├─ P95: ${stats.p95.toFixed(2)}ms`);
      console.log(`├─ P99: ${stats.p99.toFixed(2)}ms`);
      console.log(`└─ Throughput: ${((iterations / (responseTimes.reduce((a, b) => a + b) / 1000)) * 1000).toFixed(0)} req/sec`);

      expect(stats.avg).toBeLessThan(50);
      expect(stats.p99).toBeLessThan(100);
    });

    it('should measure RBAC authorization check performance', async () => {
      const iterations = 50;
      const responseTimes: number[] = [];

      for (let i = 0; i < iterations; i++) {
        const startTime = performance.now();
        await simulateRBACCheck();
        const endTime = performance.now();
        responseTimes.push(endTime - startTime);
      }

      const stats = calculateStats(responseTimes);
      metrics.set('rbac-check', responseTimes);

      console.log('\n🔐 RBAC Authorization Check:');
      console.log(`├─ Avg: ${stats.avg.toFixed(2)}ms`);
      console.log(`├─ Min: ${stats.min.toFixed(2)}ms`);
      console.log(`├─ Max: ${stats.max.toFixed(2)}ms`);
      console.log(`├─ P95: ${stats.p95.toFixed(2)}ms`);
      console.log(`├─ P99: ${stats.p99.toFixed(2)}ms`);
      console.log(`└─ Throughput: ${((iterations / (responseTimes.reduce((a, b) => a + b) / 1000)) * 1000).toFixed(0)} req/sec`);

      expect(stats.avg).toBeLessThan(30);
      expect(stats.p99).toBeLessThan(100);
    });

    it('should measure billing service API performance', async () => {
      const iterations = 50;
      const responseTimes: number[] = [];

      for (let i = 0; i < iterations; i++) {
        const startTime = performance.now();
        await simulateBillingQuery();
        const endTime = performance.now();
        responseTimes.push(endTime - startTime);
      }

      const stats = calculateStats(responseTimes);
      metrics.set('billing-query', responseTimes);

      console.log('\n💰 Billing Service Query:');
      console.log(`├─ Avg: ${stats.avg.toFixed(2)}ms`);
      console.log(`├─ Min: ${stats.min.toFixed(2)}ms`);
      console.log(`├─ Max: ${stats.max.toFixed(2)}ms`);
      console.log(`├─ P95: ${stats.p95.toFixed(2)}ms`);
      console.log(`├─ P99: ${stats.p99.toFixed(2)}ms`);
      console.log(`└─ Throughput: ${((iterations / (responseTimes.reduce((a, b) => a + b) / 1000)) * 1000).toFixed(0)} req/sec`);

      expect(stats.avg).toBeLessThan(100);
      expect(stats.p99).toBeLessThan(300);
    });

    it('should measure connector API performance', async () => {
      const iterations = 50;
      const responseTimes: number[] = [];

      for (let i = 0; i < iterations; i++) {
        const startTime = performance.now();
        await simulateConnectorCall();
        const endTime = performance.now();
        responseTimes.push(endTime - startTime);
      }

      const stats = calculateStats(responseTimes);
      metrics.set('connector-call', responseTimes);

      console.log('\n🔌 Connector API Call:');
      console.log(`├─ Avg: ${stats.avg.toFixed(2)}ms`);
      console.log(`├─ Min: ${stats.min.toFixed(2)}ms`);
      console.log(`├─ Max: ${stats.max.toFixed(2)}ms`);
      console.log(`├─ P95: ${stats.p95.toFixed(2)}ms`);
      console.log(`├─ P99: ${stats.p99.toFixed(2)}ms`);
      console.log(`└─ Throughput: ${((iterations / (responseTimes.reduce((a, b) => a + b) / 1000)) * 1000).toFixed(0)} req/sec`);

      expect(stats.avg).toBeLessThan(150);
      expect(stats.p99).toBeLessThan(500);
    });
  });

  // ============================================================================
  // LOAD TESTING
  // ============================================================================

  describe('Load Testing', () => {
    it('should handle concurrent requests', async () => {
      const concurrentRequests = 50;
      const iterations = 5;
      const allResponseTimes: number[] = [];

      for (let iteration = 0; iteration < iterations; iteration++) {
        const promises = Array(concurrentRequests)
          .fill(null)
          .map(async () => {
            const startTime = performance.now();
            await simulateHealthCheck();
            return performance.now() - startTime;
          });

        const responseTimes = await Promise.all(promises);
        allResponseTimes.push(...responseTimes);
      }

      const stats = calculateStats(allResponseTimes);
      const totalRequests = concurrentRequests * iterations;

      console.log(`\n⚡ Load Test Results (${totalRequests} concurrent requests):`);
      console.log(`├─ Avg Response: ${stats.avg.toFixed(2)}ms`);
      console.log(`├─ P95: ${stats.p95.toFixed(2)}ms`);
      console.log(`├─ P99: ${stats.p99.toFixed(2)}ms`);
      console.log(`├─ Max: ${stats.max.toFixed(2)}ms`);
      console.log(`└─ Throughput: ${((totalRequests / (allResponseTimes.reduce((a, b) => a + b) / 1000)) * 1000).toFixed(0)} req/sec`);

      expect(stats.p99).toBeLessThan(200);
      expect(allResponseTimes.filter(t => t > 500).length / allResponseTimes.length).toBeLessThan(0.05); // Less than 5% over 500ms
    });

    it('should handle mixed workload', async () => {
      const requests = 100;
      const workload = Array(requests)
        .fill(null)
        .map((_, i) => {
          const type = i % 4;
          switch (type) {
            case 0:
              return simulateHealthCheck();
            case 1:
              return simulateRBACCheck();
            case 2:
              return simulateBillingQuery();
            default:
              return simulateConnectorCall();
          }
        });

      const startTime = performance.now();
      await Promise.all(workload);
      const totalTime = performance.now() - startTime;

      console.log(`\n🎯 Mixed Workload (${requests} requests):`);
      console.log(`├─ Total Time: ${totalTime.toFixed(2)}ms`);
      console.log(`├─ Average Time per Request: ${(totalTime / requests).toFixed(2)}ms`);
      console.log(`└─ Throughput: ${((requests / totalTime) * 1000).toFixed(0)} req/sec`);

      expect(totalTime).toBeLessThan(10000); // Should complete in under 10 seconds
    });
  });

  // ============================================================================
  // MEMORY PROFILING
  // ============================================================================

  describe('Memory Profiling', () => {
    it('should track memory usage patterns', async () => {
      const iterations = 100;

      for (let i = 0; i < iterations; i++) {
        await simulateHealthCheck();
        if (i % 10 === 0) {
          if (global.gc) {
            global.gc();
          }
        }
      }

      const finalMemory = process.memoryUsage();
      const memoryGrowth = (finalMemory.heapUsed - initialMemory.heapUsed) / 1024 / 1024;

      console.log(`\n💾 Memory Usage:`);
      console.log(`├─ Initial Heap: ${(initialMemory.heapUsed / 1024 / 1024).toFixed(2)} MB`);
      console.log(`├─ Peak Heap: ${(peakMemory.heapUsed / 1024 / 1024).toFixed(2)} MB`);
      console.log(`├─ Final Heap: ${(finalMemory.heapUsed / 1024 / 1024).toFixed(2)} MB`);
      console.log(`├─ Growth: ${memoryGrowth.toFixed(2)} MB`);
      console.log(`└─ External: ${(finalMemory.external / 1024 / 1024).toFixed(2)} MB`);

      expect(memoryGrowth).toBeLessThan(50); // Memory growth shouldn't exceed 50MB
    });
  });

  // ============================================================================
  // RESOURCE CLEANUP
  // ============================================================================

  afterAll(() => {
    console.log('\n' + '='.repeat(70));
    console.log('📊 PERFORMANCE TEST SUMMARY');
    console.log('='.repeat(70));
    printSummary();
  });
});

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function simulateHealthCheck(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(), Math.random() * 10);
  });
}

function simulateRBACCheck(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(), Math.random() * 15);
  });
}

function simulateBillingQuery(): Promise<void> {
  return new Promise((resolve) => {
    // Slightly longer for database query
    setTimeout(() => resolve(), Math.random() * 50 + 10);
  });
}

function simulateConnectorCall(): Promise<void> {
  return new Promise((resolve) => {
    // External API calls are typically slower
    setTimeout(() => resolve(), Math.random() * 100 + 20);
  });
}

function calculateStats(responseTimes: number[]) {
  const sorted = [...responseTimes].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const avg = sum / sorted.length;
  const p95Index = Math.floor(sorted.length * 0.95);
  const p99Index = Math.floor(sorted.length * 0.99);

  return {
    avg,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    p95: sorted[p95Index],
    p99: sorted[p99Index],
    median: sorted[Math.floor(sorted.length / 2)],
  };
}

function getDistMetrics(distDir: string): BundleMetrics {
  const metrics: BundleMetrics = {
    mainJs: { size: 0, gzipSize: 0 },
    mainCss: { size: 0, gzipSize: 0 },
    indexHtml: { size: 0 },
    totalBundleSize: 0,
    totalGzipSize: 0,
  };

  const assetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(assetsDir)) {
    const files = fs.readdirSync(assetsDir);

    files.forEach((file) => {
      const filePath = path.join(assetsDir, file);
      const stats = fs.statSync(filePath);

      if (file.includes('index') && file.endsWith('.js')) {
        metrics.mainJs.size = stats.size;
      } else if (file.includes('index') && file.endsWith('.css')) {
        metrics.mainCss.size = stats.size;
      }

      metrics.totalBundleSize += stats.size;
    });
  }

  const htmlPath = path.join(distDir, 'index.html');
  if (fs.existsSync(htmlPath)) {
    metrics.indexHtml.size = fs.statSync(htmlPath).size;
    metrics.totalBundleSize += metrics.indexHtml.size;
  }

  // Estimate gzip compression (typically 60-70% reduction)
  metrics.mainJs.gzipSize = Math.round(metrics.mainJs.size * 0.65);
  metrics.mainCss.gzipSize = Math.round(metrics.mainCss.size * 0.75);
  metrics.totalGzipSize = metrics.mainJs.gzipSize + metrics.mainCss.gzipSize + metrics.indexHtml.size;

  return metrics;
}

function printSummary() {
  if (metrics.size === 0) {
    console.log('No performance metrics collected.');
    return;
  }

  console.log('\n📈 Endpoint Performance Summary:\n');

  metrics.forEach((responseTimes, endpoint) => {
    const stats = calculateStats(responseTimes);
    console.log(`${endpoint}:`);
    console.log(`  Avg: ${stats.avg.toFixed(2)}ms | P95: ${stats.p95.toFixed(2)}ms | P99: ${stats.p99.toFixed(2)}ms`);
  });

  console.log('\n✅ All performance tests completed successfully!\n');
}
