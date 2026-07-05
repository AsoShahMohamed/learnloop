import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { CourseProgressModel } from './models/course-progress.model';
import { ProgressService } from './progress.service';

/**
 * GraphQL surface for progress. No @Public() here — the global JwtAuthGuard
 * requires a Bearer token on every one of these operations, exactly like the
 * REST controller.
 */
@Resolver(() => CourseProgressModel)
export class ProgressResolver {
  constructor(private readonly progressService: ProgressService) {}

  @Query(() => CourseProgressModel, {
    name: 'myCourseProgress',
    description: 'My progress in one course',
  })
  myCourseProgress(
    @CurrentUser() user: AuthUser,
    @Args('courseId', { type: () => ID }) courseId: string,
  ) {
    return this.progressService.getCourseProgress(user.userId, courseId);
  }

  @Query(() => [CourseProgressModel], {
    name: 'myProgress',
    description: 'My progress across every course',
  })
  myProgress(@CurrentUser() user: AuthUser) {
    return this.progressService.getOverview(user.userId);
  }

  @Mutation(() => CourseProgressModel, {
    description: 'Mark a lesson complete; returns updated progress for its course',
  })
  completeLesson(
    @CurrentUser() user: AuthUser,
    @Args('lessonId', { type: () => ID }) lessonId: string,
  ) {
    return this.progressService.completeLesson(user.userId, lessonId);
  }
}
