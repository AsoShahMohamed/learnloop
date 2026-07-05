/**
 * Seed script — idempotent: if the admin user already exists we assume the
 * database is seeded and exit, so it is safe to run on every container boot.
 *
 * Creates: 3 users (1 admin + 2 learners), 5 courses × 5 lessons = 25 lessons,
 * and a few completions for the demo learner so progress bars aren't empty.
 */
import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const COURSES: {
  title: string;
  description: string;
  lessons: { title: string; content: string; estimatedMinutes: number }[];
}[] = [
  {
    title: 'TypeScript Fundamentals',
    description:
      'Learn the type system that powers modern JavaScript development: primitives, interfaces, generics, and narrowing.',
    lessons: [
      { title: 'Why Types Matter', estimatedMinutes: 4 },
      { title: 'Primitives and Type Annotations', estimatedMinutes: 6 },
      { title: 'Interfaces vs Type Aliases', estimatedMinutes: 7 },
      { title: 'Generics in Practice', estimatedMinutes: 8 },
      { title: 'Narrowing and Type Guards', estimatedMinutes: 6 },
    ].map((l) => ({ ...l, content: lessonBody(l.title) })),
  },
  {
    title: 'NestJS Architecture',
    description:
      'Modules, providers, and dependency injection — how NestJS structures a scalable backend.',
    lessons: [
      { title: 'Modules and the Application Graph', estimatedMinutes: 5 },
      { title: 'Providers and Dependency Injection', estimatedMinutes: 8 },
      { title: 'Controllers and Routing', estimatedMinutes: 6 },
      { title: 'Guards, Pipes, and Interceptors', estimatedMinutes: 9 },
      { title: 'Configuration and Environments', estimatedMinutes: 5 },
    ].map((l) => ({ ...l, content: lessonBody(l.title) })),
  },
  {
    title: 'PostgreSQL for Developers',
    description:
      'Practical relational modeling: schemas, indexes, transactions, and query performance.',
    lessons: [
      { title: 'Relational Modeling Basics', estimatedMinutes: 6 },
      { title: 'Joins Without Fear', estimatedMinutes: 7 },
      { title: 'Indexes and Query Plans', estimatedMinutes: 8 },
      { title: 'Transactions and Isolation Levels', estimatedMinutes: 8 },
      { title: 'Migrations and Schema Evolution', estimatedMinutes: 5 },
    ].map((l) => ({ ...l, content: lessonBody(l.title) })),
  },
  {
    title: 'Redis Caching Patterns',
    description:
      'Cache-aside, write-through, TTLs, and invalidation — keeping reads fast without serving stale data.',
    lessons: [
      { title: 'Why Cache at All?', estimatedMinutes: 4 },
      { title: 'The Cache-Aside Pattern', estimatedMinutes: 6 },
      { title: 'Choosing TTLs', estimatedMinutes: 5 },
      { title: 'Invalidation Strategies', estimatedMinutes: 8 },
      { title: 'Common Pitfalls: Stampedes and Stale Reads', estimatedMinutes: 7 },
    ].map((l) => ({ ...l, content: lessonBody(l.title) })),
  },
  {
    title: 'API Design: REST and GraphQL',
    description:
      'Designing APIs people enjoy using: resource modeling, status codes, schemas, and when GraphQL earns its keep.',
    lessons: [
      { title: 'Resources, Verbs, and Status Codes', estimatedMinutes: 6 },
      { title: 'Pagination, Filtering, and Errors', estimatedMinutes: 7 },
      { title: 'GraphQL Schemas and Resolvers', estimatedMinutes: 8 },
      { title: 'REST vs GraphQL: Picking the Right Tool', estimatedMinutes: 6 },
      { title: 'Versioning and Evolving an API', estimatedMinutes: 5 },
    ].map((l) => ({ ...l, content: lessonBody(l.title) })),
  },
];

function lessonBody(title: string): string {
  return [
    `# ${title}`,
    '',
    `This micro-lesson covers "${title}" in a focused, five-minute read.`,
    '',
    'Key takeaways:',
    '- Understand the core concept and the problem it solves.',
    '- See a realistic example you could apply at work today.',
    '- Know the most common mistake and how to avoid it.',
    '',
    'Take a moment after reading to explain the idea in your own words — retrieval is how micro-learning sticks.',
  ].join('\n');
}

async function main() {
  const existingAdmin = await prisma.user.findUnique({
    where: { email: 'admin@learnloop.dev' },
  });
  if (existingAdmin) {
    console.log('Database already seeded — skipping.');
    return;
  }

  const passwordHash = await bcrypt.hash('demo1234', 10);

  const [, learner] = await Promise.all([
    prisma.user.create({
      data: {
        email: 'admin@learnloop.dev',
        name: 'Ada Admin',
        role: Role.ADMIN,
        passwordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: 'learner@learnloop.dev',
        name: 'Lena Learner',
        role: Role.LEARNER,
        passwordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: 'sam@learnloop.dev',
        name: 'Sam Student',
        role: Role.LEARNER,
        passwordHash,
      },
    }),
  ]);

  const courses = [];
  for (const courseData of COURSES) {
    const course = await prisma.course.create({
      data: {
        title: courseData.title,
        description: courseData.description,
        lessons: {
          create: courseData.lessons.map((lesson, index) => ({
            ...lesson,
            order: index + 1,
          })),
        },
      },
      include: { lessons: { orderBy: { order: 'asc' } } },
    });
    courses.push(course);
  }

  // Give the demo learner some progress: first 3 lessons of the first course.
  await prisma.lessonCompletion.createMany({
    data: courses[0].lessons.slice(0, 3).map((lesson) => ({
      userId: learner.id,
      lessonId: lesson.id,
    })),
  });

  console.log(
    `Seeded ${courses.length} courses, ${courses.reduce((n, c) => n + c.lessons.length, 0)} lessons, 3 users.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
