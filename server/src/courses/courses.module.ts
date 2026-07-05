import { Module } from '@nestjs/common';
import { CoursesController } from './courses.controller';
import { CoursesResolver } from './courses.resolver';
import { CoursesService } from './courses.service';
import { LessonsController } from './lessons.controller';

@Module({
  controllers: [CoursesController, LessonsController],
  providers: [CoursesService, CoursesResolver],
  exports: [CoursesService],
})
export class CoursesModule {}
