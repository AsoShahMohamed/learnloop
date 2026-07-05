import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ProgressService } from './progress.service';

/** All progress endpoints require auth (no @Public) and act on the caller. */
@ApiTags('progress')
@ApiBearerAuth()
@Controller('progress')
export class ProgressController {
  constructor(private readonly progressService: ProgressService) {}

  @Post('lessons/:lessonId/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark a lesson complete; returns updated course progress' })
  complete(@CurrentUser() user: AuthUser, @Param('lessonId', ParseUUIDPipe) lessonId: string) {
    return this.progressService.completeLesson(user.userId, lessonId);
  }

  @Delete('lessons/:lessonId/complete')
  @ApiOperation({ summary: 'Un-mark a lesson; returns updated course progress' })
  uncomplete(@CurrentUser() user: AuthUser, @Param('lessonId', ParseUUIDPipe) lessonId: string) {
    return this.progressService.uncompleteLesson(user.userId, lessonId);
  }

  @Get('courses/:courseId')
  @ApiOperation({ summary: 'My progress in one course (percentage + completed lesson ids)' })
  courseProgress(
    @CurrentUser() user: AuthUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.progressService.getCourseProgress(user.userId, courseId);
  }

  @Get('overview')
  @ApiOperation({ summary: 'My progress across every course' })
  overview(@CurrentUser() user: AuthUser) {
    return this.progressService.getOverview(user.userId);
  }
}
