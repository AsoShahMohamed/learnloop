import { Global, Module } from '@nestjs/common';
import { RedisService } from './redis.service';

/** @Global — one Redis connection shared by every module that caches. */
@Global()
@Module({
  providers: [RedisService],
  exports: [RedisService],
})
export class RedisModule {}
