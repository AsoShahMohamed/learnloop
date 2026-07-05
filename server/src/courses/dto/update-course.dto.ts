import { PartialType } from '@nestjs/swagger';
import { CreateCourseDto } from './create-course.dto';

/** All CreateCourseDto fields, each optional — validation rules carry over. */
export class UpdateCourseDto extends PartialType(CreateCourseDto) {}
