import { Body, Controller, Delete, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { CoursesService } from './courses.service';
import { UpdateLessonDto } from './dto/update-lesson.dto';

/** Lesson mutations addressed by lesson id (creation is nested under the course). */
@ApiTags('lessons')
@Controller('lessons')
export class LessonsController {
  constructor(private readonly coursesService: CoursesService) {}

  @Patch(':id')
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[admin] Update a lesson (invalidates course caches)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLessonDto) {
    return this.coursesService.updateLesson(id, dto);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[admin] Delete a lesson (invalidates course caches)' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.coursesService.removeLesson(id);
  }
}
