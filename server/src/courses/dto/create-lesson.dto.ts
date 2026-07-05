import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateLessonDto {
  @ApiProperty({ example: 'Generics in Practice' })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  title!: string;

  @ApiProperty({ example: '# Generics\n\nA generic is a type parameter...' })
  @IsString()
  @MinLength(10)
  content!: string;

  @ApiProperty({ example: 5, description: 'Estimated reading time in minutes' })
  @IsInt()
  @Min(1)
  @Max(120)
  estimatedMinutes!: number;

  @ApiPropertyOptional({
    description: '1-based position in the course; defaults to the end',
    example: 3,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  order?: number;
}
