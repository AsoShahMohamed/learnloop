import { Module } from '@nestjs/common';
import { ProgressController } from './progress.controller';
import { ProgressResolver } from './progress.resolver';
import { ProgressService } from './progress.service';

@Module({
  controllers: [ProgressController],
  providers: [ProgressService, ProgressResolver],
})
export class ProgressModule {}
