import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressService } from './progress.service';

describe('ProgressService', () => {
  let service: ProgressService;

  const prismaMock = {
    lesson: {
      findUnique: jest.fn(),
      count: jest.fn(),
    },
    course: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    lessonCompletion: {
      upsert: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef = await Test.createTestingModule({
      providers: [ProgressService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();

    service = moduleRef.get(ProgressService);
  });

  describe('getCourseProgress', () => {
    it('computes the rounded percentage from completions / total lessons', async () => {
      prismaMock.course.findUnique.mockResolvedValue({ id: 'course-1' });
      prismaMock.lesson.count.mockResolvedValue(3);
      prismaMock.lessonCompletion.findMany.mockResolvedValue([
        { lessonId: 'l1' },
        { lessonId: 'l2' },
      ]);

      const progress = await service.getCourseProgress('user-1', 'course-1');

      expect(progress).toEqual({
        courseId: 'course-1',
        totalLessons: 3,
        completedLessons: 2,
        percentage: 67, // 2/3 → 66.67 → rounds to 67
        completedLessonIds: ['l1', 'l2'],
      });
    });

    it('returns 0% (not NaN) for a course with no lessons', async () => {
      prismaMock.course.findUnique.mockResolvedValue({ id: 'course-1' });
      prismaMock.lesson.count.mockResolvedValue(0);
      prismaMock.lessonCompletion.findMany.mockResolvedValue([]);

      const progress = await service.getCourseProgress('user-1', 'course-1');

      expect(progress.percentage).toBe(0);
    });

    it('throws 404 for an unknown course', async () => {
      prismaMock.course.findUnique.mockResolvedValue(null);

      await expect(service.getCourseProgress('user-1', 'nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('completeLesson', () => {
    it('upserts the completion (idempotent) and returns fresh progress', async () => {
      prismaMock.lesson.findUnique.mockResolvedValue({ id: 'l1', courseId: 'course-1' });
      prismaMock.course.findUnique.mockResolvedValue({ id: 'course-1' });
      prismaMock.lesson.count.mockResolvedValue(5);
      prismaMock.lessonCompletion.findMany.mockResolvedValue([{ lessonId: 'l1' }]);

      const progress = await service.completeLesson('user-1', 'l1');

      expect(prismaMock.lessonCompletion.upsert).toHaveBeenCalledWith({
        where: { userId_lessonId: { userId: 'user-1', lessonId: 'l1' } },
        create: { userId: 'user-1', lessonId: 'l1' },
        update: {},
      });
      expect(progress.percentage).toBe(20); // 1 of 5
    });

    it('throws 404 for an unknown lesson', async () => {
      prismaMock.lesson.findUnique.mockResolvedValue(null);

      await expect(service.completeLesson('user-1', 'nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('getOverview', () => {
    it('reports per-course progress, only counting completions in each course', async () => {
      prismaMock.course.findMany.mockResolvedValue([
        { id: 'c1', lessons: [{ id: 'l1' }, { id: 'l2' }] },
        { id: 'c2', lessons: [{ id: 'l3' }, { id: 'l4' }] },
      ]);
      prismaMock.lessonCompletion.findMany.mockResolvedValue([
        { lessonId: 'l1' },
        { lessonId: 'l2' },
        { lessonId: 'l3' },
      ]);

      const overview = await service.getOverview('user-1');

      expect(overview).toEqual([
        expect.objectContaining({ courseId: 'c1', percentage: 100 }),
        expect.objectContaining({ courseId: 'c2', percentage: 50 }),
      ]);
    });
  });
});
