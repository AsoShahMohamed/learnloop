import { Field, ID, ObjectType } from '@nestjs/graphql';
import { LessonModel } from './lesson.model';

@ObjectType('Course')
export class CourseModel {
  @Field(() => ID)
  id!: string;

  @Field()
  title!: string;

  @Field()
  description!: string;

  @Field()
  published!: boolean;

  @Field(() => [LessonModel])
  lessons!: LessonModel[];

  // lessonCount and totalMinutes are @ResolveField()s on CoursesResolver —
  // computed from `lessons`, so they never go stale in the cache.
}
