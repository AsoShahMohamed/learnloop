import { Injectable, NotFoundException } from '@nestjs/common';
import { Course, Lesson, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CreateCourseDto } from './dto/create-course.dto';
import { CreateLessonDto } from './dto/create-lesson.dto';
import { UpdateCourseDto } from './dto/update-course.dto';
import { UpdateLessonDto } from './dto/update-lesson.dto';

export type CourseWithLessons = Course & { lessons: Lesson[] };

/**
 * CACHING STRATEGY (cache-aside, a.k.a. lazy loading)
 * ===================================================
 * The course catalog is read constantly (every visitor) but written rarely
 * (only by admins), which makes it the textbook candidate for caching.
 *
 * READS  — findAll() and findOne():
 *   1. Try Redis first  (key `courses:list` or `courses:<id>`).
 *   2. On a miss, query Postgres via Prisma, then store the result in Redis
 *      with a 60-second TTL before returning it.
 *   The TTL is a SAFETY NET, not the primary consistency mechanism: even if
 *   an invalidation is ever missed (e.g. someone edits the DB by hand),
 *   stale data self-heals within a minute.
 *
 * WRITES — every admin mutation (create/update/delete of a course OR one of
 * its lessons) calls invalidate(courseId), which deletes BOTH the list key
 * and that course's detail key. The next read repopulates the cache from
 * Postgres, so readers never see a modified course as stale.
 *
 * We delete rather than update cache entries on writes ("invalidate, don't
 * repopulate") — it is simpler, race-safe enough for this workload, and the
 * next reader pays the single rebuild query.
 *
 * Both the REST controller and the GraphQL resolver call these same methods,
 * so the two APIs share one cache and one invalidation path. RedisService
 * degrades to a no-op cache when Redis is unreachable, so the API never
 * fails because of the cache.
 */
const COURSE_LIST_KEY = 'courses:list';
const courseKey = (id: string) => `courses:${id}`;
const CACHE_TTL_SECONDS = 60;

@Injectable()
export class CoursesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  // ---------------------------------------------------------------- reads

  async findAll(): Promise<CourseWithLessons[]> {
    const cached = await this.redis.getJson<CourseWithLessons[]>(COURSE_LIST_KEY);
    if (cached) {
      return cached;
    }

    const courses = await this.prisma.course.findMany({
      include: { lessons: { orderBy: { order: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    });

    await this.redis.setJson(COURSE_LIST_KEY, courses, CACHE_TTL_SECONDS);
    return courses;
  }

  async findOne(id: string): Promise<CourseWithLessons> {
    const cached = await this.redis.getJson<CourseWithLessons>(courseKey(id));
    if (cached) {
      return cached;
    }

    const course = await this.prisma.course.findUnique({
      where: { id },
      include: { lessons: { orderBy: { order: 'asc' } } },
    });
    if (!course) {
      throw new NotFoundException(`Course ${id} not found`);
    }

    await this.redis.setJson(courseKey(id), course, CACHE_TTL_SECONDS);
    return course;
  }

  // --------------------------------------------------- admin course writes

  async create(dto: CreateCourseDto): Promise<CourseWithLessons> {
    const course = await this.prisma.course.create({
      data: dto,
      include: { lessons: true },
    });
    await this.invalidate(course.id);
    return course;
  }

  async update(id: string, dto: UpdateCourseDto): Promise<CourseWithLessons> {
    try {
      const course = await this.prisma.course.update({
        where: { id },
        data: dto,
        include: { lessons: { orderBy: { order: 'asc' } } },
      });
      await this.invalidate(id);
      return course;
    } catch (error) {
      this.rethrowNotFound(error, `Course ${id} not found`);
    }
  }

  async remove(id: string): Promise<{ deleted: true }> {
    try {
      await this.prisma.course.delete({ where: { id } });
    } catch (error) {
      this.rethrowNotFound(error, `Course ${id} not found`);
    }
    await this.invalidate(id);
    return { deleted: true };
  }

  // --------------------------------------------------- admin lesson writes

  async createLesson(courseId: string, dto: CreateLessonDto): Promise<Lesson> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: { lessons: { select: { order: true } } },
    });
    if (!course) {
      throw new NotFoundException(`Course ${courseId} not found`);
    }

    const nextOrder = course.lessons.reduce((max, l) => Math.max(max, l.order), 0) + 1;
    const lesson = await this.prisma.lesson.create({
      data: { ...dto, order: dto.order ?? nextOrder, courseId },
    });

    // A new lesson changes the parent course's lesson list → invalidate it.
    await this.invalidate(courseId);
    return lesson;
  }

  async updateLesson(lessonId: string, dto: UpdateLessonDto): Promise<Lesson> {
    try {
      const lesson = await this.prisma.lesson.update({
        where: { id: lessonId },
        data: dto,
      });
      await this.invalidate(lesson.courseId);
      return lesson;
    } catch (error) {
      this.rethrowNotFound(error, `Lesson ${lessonId} not found`);
    }
  }

  async removeLesson(lessonId: string): Promise<{ deleted: true }> {
    try {
      const lesson = await this.prisma.lesson.delete({ where: { id: lessonId } });
      await this.invalidate(lesson.courseId);
      return { deleted: true };
    } catch (error) {
      this.rethrowNotFound(error, `Lesson ${lessonId} not found`);
    }
  }

  // ------------------------------------------------------------- internals

  /** Drop every cache entry that could contain this course. */
  private async invalidate(courseId: string): Promise<void> {
    await this.redis.del(COURSE_LIST_KEY, courseKey(courseId));
  }

  /** Prisma throws P2025 when update/delete targets a missing row. */
  private rethrowNotFound(error: unknown, message: string): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw new NotFoundException(message);
    }
    throw error;
  }
}
