import { UsageQuota, SubscriptionUsage } from '../models/Subscription';

export interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttl: number;
}

export class UsageCache {
  private cache = new Map<string, CacheEntry<any>>();
  private readonly defaultTTL = 5 * 60 * 1000; // 5 minutes
  private readonly quotaTTL = 1 * 60 * 1000; // 1 minute for quota checks
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    // Clean up expired entries every 5 minutes
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 5 * 60 * 1000);
  }

  // Usage quota caching (short TTL for real-time limits)
  setUsageQuota(subscriptionId: string, metricType: string, quota: UsageQuota): void {
    const key = `quota:${subscriptionId}:${metricType}`;
    this.cache.set(key, {
      data: quota,
      timestamp: Date.now(),
      ttl: this.quotaTTL
    });
  }

  getUsageQuota(subscriptionId: string, metricType: string): UsageQuota | null {
    const key = `quota:${subscriptionId}:${metricType}`;
    const entry = this.cache.get(key);
    
    if (!entry || this.isExpired(entry)) {
      this.cache.delete(key);
      return null;
    }
    
    return entry.data;
  }

  // Subscription usage caching (longer TTL for dashboard data)
  setSubscriptionUsage(subscriptionId: string, usage: SubscriptionUsage): void {
    const key = `usage:${subscriptionId}`;
    this.cache.set(key, {
      data: usage,
      timestamp: Date.now(),
      ttl: this.defaultTTL
    });
  }

  getSubscriptionUsage(subscriptionId: string): SubscriptionUsage | null {
    const key = `usage:${subscriptionId}`;
    const entry = this.cache.get(key);
    
    if (!entry || this.isExpired(entry)) {
      this.cache.delete(key);
      return null;
    }
    
    return entry.data;
  }

  // Current usage caching (very short TTL for rate limiting)
  setCurrentUsage(subscriptionId: string, metricType: string, usage: number): void {
    const key = `current:${subscriptionId}:${metricType}`;
    this.cache.set(key, {
      data: usage,
      timestamp: Date.now(),
      ttl: 30 * 1000 // 30 seconds
    });
  }

  getCurrentUsage(subscriptionId: string, metricType: string): number | null {
    const key = `current:${subscriptionId}:${metricType}`;
    const entry = this.cache.get(key);
    
    if (!entry || this.isExpired(entry)) {
      this.cache.delete(key);
      return null;
    }
    
    return entry.data;
  }

  // Increment current usage (for atomic operations)
  incrementCurrentUsage(subscriptionId: string, metricType: string, increment: number = 1): number {
    const key = `current:${subscriptionId}:${metricType}`;
    const entry = this.cache.get(key);
    
    let newValue = increment;
    if (entry && !this.isExpired(entry)) {
      newValue = entry.data + increment;
    }
    
    this.cache.set(key, {
      data: newValue,
      timestamp: Date.now(),
      ttl: 30 * 1000
    });
    
    return newValue;
  }

  // Invalidation methods
  invalidateSubscription(subscriptionId: string): void {
    const keysToDelete: string[] = [];
    
    for (const [key] of this.cache) {
      if (key.includes(subscriptionId)) {
        keysToDelete.push(key);
      }
    }
    
    keysToDelete.forEach(key => this.cache.delete(key));
  }

  invalidateUsageQuota(subscriptionId: string, metricType?: string): void {
    if (metricType) {
      const key = `quota:${subscriptionId}:${metricType}`;
      this.cache.delete(key);
    } else {
      const keysToDelete: string[] = [];
      const prefix = `quota:${subscriptionId}:`;
      
      for (const [key] of this.cache) {
        if (key.startsWith(prefix)) {
          keysToDelete.push(key);
        }
      }
      
      keysToDelete.forEach(key => this.cache.delete(key));
    }
  }

  invalidateCurrentUsage(subscriptionId: string, metricType?: string): void {
    if (metricType) {
      const key = `current:${subscriptionId}:${metricType}`;
      this.cache.delete(key);
    } else {
      const keysToDelete: string[] = [];
      const prefix = `current:${subscriptionId}:`;
      
      for (const [key] of this.cache) {
        if (key.startsWith(prefix)) {
          keysToDelete.push(key);
        }
      }
      
      keysToDelete.forEach(key => this.cache.delete(key));
    }
  }

  // Cache management
  clear(): void {
    this.cache.clear();
  }

  getStats(): { size: number; expired: number } {
    let expired = 0;
    
    for (const [, entry] of this.cache) {
      if (this.isExpired(entry)) {
        expired++;
      }
    }
    
    return {
      size: this.cache.size,
      expired
    };
  }

  private isExpired(entry: CacheEntry<any>): boolean {
    return Date.now() - entry.timestamp > entry.ttl;
  }

  private cleanup(): void {
    const keysToDelete: string[] = [];
    
    for (const [key, entry] of this.cache) {
      if (this.isExpired(entry)) {
        keysToDelete.push(key);
      }
    }
    
    keysToDelete.forEach(key => this.cache.delete(key));
    
    if (keysToDelete.length > 0) {
      console.log(`Cache cleanup: removed ${keysToDelete.length} expired entries`);
    }
  }

  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
    this.clear();
  }
}