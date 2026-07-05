import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-app';

/**
 * Complete-lesson flow, end to end and self-contained:
 * an admin creates a course with 2 lessons (REST), a learner completes lesson
 * 1 via REST (→ 50%) and lesson 2 via the GraphQL mutation (→ 100%).
 * Also proves role enforcement (learner cannot create courses) and cache
 * invalidation (course list reflects the new course immediately).
 */
describe('Complete-lesson flow (e2e)', () => {
  let app: INestApplication;
  let http: any;

  const stamp = Date.now();
  const adminEmail = `e2e-admin-${stamp}@learnloop.dev`;
  const learnerEmail = `e2e-learner-${stamp}@learnloop.dev`;
  const password = 'sup3r-secure-pw';

  let adminToken: string;
  let learnerToken: string;
  let courseId: string;
  let lessonIds: string[];

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();

    // Register both users, then promote one to ADMIN directly in the DB
    // (there is intentionally no public "make me admin" endpoint).
    await request(http)
      .post('/auth/register')
      .send({ email: adminEmail, name: 'E2E Admin', password })
      .expect(201);
    await request(http)
      .post('/auth/register')
      .send({ email: learnerEmail, name: 'E2E Learner', password })
      .expect(201);

    const prisma = app.get(PrismaService);
    await prisma.user.update({ where: { email: adminEmail }, data: { role: 'ADMIN' } });

    // Re-login so the admin's JWT carries the ADMIN role claim.
    const adminLogin = await request(http)
      .post('/auth/login')
      .send({ email: adminEmail, password })
      .expect(200);
    adminToken = adminLogin.body.data.tokens.accessToken;

    const learnerLogin = await request(http)
      .post('/auth/login')
      .send({ email: learnerEmail, password })
      .expect(200);
    learnerToken = learnerLogin.body.data.tokens.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('forbids a learner from creating a course (role guard)', async () => {
    await request(http)
      .post('/courses')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ title: 'Nope', description: 'Learners cannot create courses.' })
      .expect(403);
  });

  it('lets the admin create a course with two lessons', async () => {
    const courseRes = await request(http)
      .post('/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: `E2E Course ${stamp}`, description: 'Created by the e2e suite.' })
      .expect(201);
    courseId = courseRes.body.data.id;

    lessonIds = [];
    for (const title of ['Lesson One', 'Lesson Two']) {
      const lessonRes = await request(http)
        .post(`/courses/${courseId}/lessons`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title, content: `Content for ${title}.`, estimatedMinutes: 5 })
        .expect(201);
      lessonIds.push(lessonRes.body.data.id);
    }

    // Cache invalidation check: the public course list (a cached endpoint)
    // must already contain the course created a moment ago.
    const list = await request(http).get('/courses').expect(200);
    const found = list.body.data.find((c: { id: string }) => c.id === courseId);
    expect(found).toBeDefined();
    expect(found.lessons).toHaveLength(2);
  });

  it('starts the learner at 0%', async () => {
    const res = await request(http)
      .get(`/progress/courses/${courseId}`)
      .set('Authorization', `Bearer ${learnerToken}`)
      .expect(200);

    expect(res.body.data).toMatchObject({
      courseId,
      totalLessons: 2,
      completedLessons: 0,
      percentage: 0,
    });
  });

  it('rejects completing a lesson without a token', async () => {
    await request(http).post(`/progress/lessons/${lessonIds[0]}/complete`).expect(401);
  });

  it('REST: completing lesson 1 yields 50%', async () => {
    const res = await request(http)
      .post(`/progress/lessons/${lessonIds[0]}/complete`)
      .set('Authorization', `Bearer ${learnerToken}`)
      .expect(200);

    expect(res.body.data).toMatchObject({
      totalLessons: 2,
      completedLessons: 1,
      percentage: 50,
      completedLessonIds: [lessonIds[0]],
    });
  });

  it('completing the same lesson twice is idempotent (still 50%)', async () => {
    const res = await request(http)
      .post(`/progress/lessons/${lessonIds[0]}/complete`)
      .set('Authorization', `Bearer ${learnerToken}`)
      .expect(200);

    expect(res.body.data.percentage).toBe(50);
  });

  it('GraphQL: the completeLesson mutation takes the course to 100%', async () => {
    const res = await request(http)
      .post('/graphql')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({
        query: `mutation Complete($lessonId: ID!) {
          completeLesson(lessonId: $lessonId) {
            courseId
            totalLessons
            completedLessons
            percentage
          }
        }`,
        variables: { lessonId: lessonIds[1] },
      })
      .expect(200);

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.completeLesson).toEqual({
      courseId,
      totalLessons: 2,
      completedLessons: 2,
      percentage: 100,
    });
  });

  it('GraphQL: completeLesson without a token is rejected', async () => {
    const res = await request(http)
      .post('/graphql')
      .send({
        query: `mutation { completeLesson(lessonId: "${lessonIds[0]}") { percentage } }`,
      })
      .expect(200); // GraphQL transports errors in the body, not the status

    expect(res.body.errors).toBeDefined();
    expect(res.body.data ?? null).toBeNull();
  });

  it('GraphQL: myCourseProgress agrees with REST', async () => {
    const res = await request(http)
      .post('/graphql')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({
        query: `query P($courseId: ID!) {
          myCourseProgress(courseId: $courseId) { percentage completedLessons }
        }`,
        variables: { courseId },
      })
      .expect(200);

    expect(res.body.data.myCourseProgress).toEqual({ percentage: 100, completedLessons: 2 });
  });
});
