import { Args, ID, Int, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { Public } from '../common/decorators/public.decorator';
import { CourseWithLessons, CoursesService } from './courses.service';
import { CourseModel } from './models/course.model';

/**
 * GraphQL read path for the catalog. Delegates to the SAME CoursesService the
 * REST controller uses, so both APIs share one Redis cache and one
 * invalidation path.
 */
@Resolver(() => CourseModel)
export class CoursesResolver {
  constructor(private readonly coursesService: CoursesService) {}

  @Public()
  @Query(() => [CourseModel], { name: 'courses', description: 'All courses with lessons' })
  courses() {
    return this.coursesService.findAll();
  }

  @Public()
  @Query(() => CourseModel, { name: 'course', description: 'One course by id' })
  course(@Args('id', { type: () => ID }) id: string) {
    return this.coursesService.findOne(id);
  }

  @ResolveField(() => Int, { description: 'Number of lessons in this course' })
  lessonCount(@Parent() course: CourseWithLessons) {
    return course.lessons.length;
  }

  @ResolveField(() => Int, { description: 'Total estimated minutes across all lessons' })
  totalMinutes(@Parent() course: CourseWithLessons) {
    return course.lessons.reduce((sum, lesson) => sum + lesson.estimatedMinutes, 0);
  }
}
