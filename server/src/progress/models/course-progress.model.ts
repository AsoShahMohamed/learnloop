import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('CourseProgress')
export class CourseProgressModel {
  @Field(() => ID)
  courseId!: string;

  @Field(() => Int)
  totalLessons!: number;

  @Field(() => Int)
  completedLessons!: number;

  @Field(() => Int, { description: 'completedLessons / totalLessons, rounded, 0–100' })
  percentage!: number;

  @Field(() => [ID])
  completedLessonIds!: string[];
}
