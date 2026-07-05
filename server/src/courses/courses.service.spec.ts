import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CoursesService } from './courses.service';

describe('CoursesService', () => {
  let service: CoursesService;

  const prismaMock = {
    course: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    lesson: {
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };

  const redisMock = {
    getJson: jest.fn(),
    setJson: jest.fn(),
    del: jest.fn(),
  };

  const course = {
    id: 'course-1',
    title: 'TS',
    description: 'desc',
    published: true,
    lessons: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef = await Test.createTestingModule({
      providers: [
        CoursesService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: RedisService, useValue: redisMock },
      ],
    }).compile();

    service = moduleRef.get(CoursesService);
  });

  describe('findAll (cache-aside)', () => {
    it('returns the cached list WITHOUT touching the database on a cache hit', async () => {
      redisMock.getJson.mockResolvedValue([course]);

      const result = await service.findAll();

      expect(result).toEqual([course]);
      expect(prismaMock.course.findMany).not.toHaveBeenCalled();
    });

    it('queries Postgres and populates the cache on a miss', async () => {
      redisMock.getJson.mockResolvedValue(null);
      prismaMock.course.findMany.mockResolvedValue([course]);

      const result = await service.findAll();

      expect(result).toEqual([course]);
      expect(redisMock.setJson).toHaveBeenCalledWith('courses:list', [course], 60);
    });
  });

  describe('findOne', () => {
    it('serves the detail from cache when present', async () => {
      redisMock.getJson.mockResolvedValue(course);

      await service.findOne('course-1');

      expect(prismaMock.course.findUnique).not.toHaveBeenCalled();
    });

    it('throws 404 for a missing course (and does not cache the miss)', async () => {
      redisMock.getJson.mockResolvedValue(null);
      prismaMock.course.findUnique.mockResolvedValue(null);

      await expect(service.findOne('nope')).rejects.toThrow(NotFoundException);
      expect(redisMock.setJson).not.toHaveBeenCalled();
    });
  });

  describe('write-path invalidation', () => {
    it('create() invalidates the list and detail keys', async () => {
      prismaMock.course.create.mockResolvedValue(course);

      await service.create({ title: 'TS', description: 'A course about TS.' });

      expect(redisMock.del).toHaveBeenCalledWith('courses:list', 'courses:course-1');
    });

    it('update() invalidates the list and detail keys', async () => {
      prismaMock.course.update.mockResolvedValue(course);

      await service.update('course-1', { title: 'New title' });

      expect(redisMock.del).toHaveBeenCalledWith('courses:list', 'courses:course-1');
    });

    it('remove() invalidates the list and detail keys', async () => {
      prismaMock.course.delete.mockResolvedValue(course);

      await service.remove('course-1');

      expect(redisMock.del).toHaveBeenCalledWith('courses:list', 'courses:course-1');
    });

    it('lesson writes invalidate the PARENT course caches', async () => {
      prismaMock.lesson.update.mockResolvedValue({ id: 'lesson-1', courseId: 'course-1' });

      await service.updateLesson('lesson-1', { title: 'Renamed lesson' });

      expect(redisMock.del).toHaveBeenCalledWith('courses:list', 'courses:course-1');
    });
  });

  describe('createLesson', () => {
    it('appends at the end when no order is given', async () => {
      prismaMock.course.findUnique.mockResolvedValue({
        ...course,
        lessons: [{ order: 1 }, { order: 2 }],
      });
      prismaMock.lesson.create.mockResolvedValue({ id: 'lesson-3', courseId: 'course-1' });

      await service.createLesson('course-1', {
        title: 'Third lesson',
        content: 'Some lesson content here.',
        estimatedMinutes: 5,
      });

      expect(prismaMock.lesson.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ order: 3, courseId: 'course-1' }),
      });
    });

    it('throws 404 when the course does not exist', async () => {
      prismaMock.course.findUnique.mockResolvedValue(null);

      await expect(
        service.createLesson('nope', {
          title: 'Lesson',
          content: 'Some lesson content here.',
          estimatedMinutes: 5,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
