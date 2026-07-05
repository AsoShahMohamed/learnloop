import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/**
 * Small JSON-oriented facade over ioredis.
 *
 * Design decision: the cache is an OPTIMIZATION, never a dependency. Every
 * method catches Redis errors, logs them, and degrades to a cache miss so the
 * API keeps serving (straight from Postgres) even if Redis is down.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  constructor(configService: ConfigService) {
    this.client = new Redis({
      host: configService.get<string>('REDIS_HOST', 'localhost'),
      port: configService.get<number>('REDIS_PORT', 6379),
      lazyConnect: false,
      maxRetriesPerRequest: 2,
    });
    this.client.on('error', (error) => this.logger.warn(`Redis error: ${error.message}`));
  }

  /** Read a cached JSON value; null on miss, expiry, or Redis failure. */
  async getJson<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.client.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  /** Cache a JSON value with a TTL (seconds). Failures are logged, not thrown. */
  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      this.logger.warn(`Failed to cache ${key}: ${(error as Error).message}`);
    }
  }

  /** Delete one or more keys (cache invalidation). */
  async del(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.client.del(...keys);
    } catch (error) {
      this.logger.warn(`Failed to invalidate ${keys.join(', ')}: ${(error as Error).message}`);
    }
  }

  onModuleDestroy() {
    this.client.disconnect();
  }
}
