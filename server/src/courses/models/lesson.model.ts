import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('Lesson')
export class LessonModel {
  @Field(() => ID)
  id!: string;

  @Field()
  title!: string;

  @Field()
  content!: string;

  @Field(() => Int)
  estimatedMinutes!: number;

  @Field(() => Int, { description: '1-based position inside the course' })
  order!: number;

  @Field(() => ID)
  courseId!: string;
}
