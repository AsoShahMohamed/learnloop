import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface CourseProgress {
  courseId: string;
  totalLessons: number;
  completedLessons: number;
  percentage: number;
  completedLessonIds: string[];
}

/**
 * Progress is DERIVED data: we only store LessonCompletion rows and compute
 * the percentage at read time (completed / total, rounded). No denormalized
 * counter to keep in sync, so it can never drift — e.g. when an admin adds a
 * lesson to a course, everyone's percentage simply reads lower on the next
 * request.
 *
 * Deliberately NOT cached in Redis: it is per-user data with a low hit rate
 * (each key would serve exactly one learner) and it changes on every
 * completion. Caching it would buy little and risk showing a learner a stale
 * checklist right after they clicked "complete".
 */
@Injectable()
export class ProgressService {
  constructor(private readonly prisma: PrismaService) {}

  /** Idempotent: completing an already-completed lesson is a no-op (upsert). */
  async completeLesson(userId: string, lessonId: string): Promise<CourseProgress> {
    const lesson = await this.prisma.lesson.findUnique({ where: { id: lessonId } });
    if (!lesson) {
      throw new NotFoundException(`Lesson ${lessonId} not found`);
    }

    await this.prisma.lessonCompletion.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      create: { userId, lessonId },
      update: {},
    });

    return this.getCourseProgress(userId, lesson.courseId);
  }

  /** Undo a completion (also idempotent — deleting nothing is fine). */
  async uncompleteLesson(userId: string, lessonId: string): Promise<CourseProgress> {
    const lesson = await this.prisma.lesson.findUnique({ where: { id: lessonId } });
    if (!lesson) {
      throw new NotFoundException(`Lesson ${lessonId} not found`);
    }

    await this.prisma.lessonCompletion.deleteMany({ where: { userId, lessonId } });
    return this.getCourseProgress(userId, lesson.courseId);
  }

  async getCourseProgress(userId: string, courseId: string): Promise<CourseProgress> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true },
    });
    if (!course) {
      throw new NotFoundException(`Course ${courseId} not found`);
    }

    const [totalLessons, completions] = await Promise.all([
      this.prisma.lesson.count({ where: { courseId } }),
      this.prisma.lessonCompletion.findMany({
        where: { userId, lesson: { courseId } },
        select: { lessonId: true },
      }),
    ]);

    return this.toProgress(
      courseId,
      totalLessons,
      completions.map((c) => c.lessonId),
    );
  }

  /** Progress for every course — powers the course-list progress bars. */
  async getOverview(userId: string): Promise<CourseProgress[]> {
    const [courses, completions] = await Promise.all([
      this.prisma.course.findMany({
        select: { id: true, lessons: { select: { id: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.lessonCompletion.findMany({
        where: { userId },
        select: { lessonId: true },
      }),
    ]);

    const completedIds = new Set(completions.map((c) => c.lessonId));
    return courses.map((course) =>
      this.toProgress(
        course.id,
        course.lessons.length,
        course.lessons.map((l) => l.id).filter((id) => completedIds.has(id)),
      ),
    );
  }

  private toProgress(
    courseId: string,
    totalLessons: number,
    completedLessonIds: string[],
  ): CourseProgress {
    return {
      courseId,
      totalLessons,
      completedLessons: completedLessonIds.length,
      // Guard the division: a course with no lessons is 0% complete, not NaN.
      percentage:
        totalLessons === 0 ? 0 : Math.round((completedLessonIds.length / totalLessons) * 100),
      completedLessonIds,
    };
  }
}
