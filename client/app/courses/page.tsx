'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import ProgressBar from '../../components/ProgressBar';
import {
  Course,
  CourseProgress,
  fetchCourses,
  fetchProgressOverview,
  isLoggedIn,
} from '../../lib/api';

export default function CoursesPage() {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [progress, setProgress] = useState<Map<string, CourseProgress>>(new Map());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        // Course list is public; progress needs a session.
        const [courseList, overview] = await Promise.all([
          fetchCourses(),
          isLoggedIn() ? fetchProgressOverview().catch(() => []) : Promise.resolve([]),
        ]);
        setCourses(courseList);
        setProgress(new Map(overview.map((p) => [p.courseId, p])));
      } catch (err) {
        setError((err as Error).message);
      }
    }
    load();
  }, []);

  if (error) {
    return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  }

  if (!courses) {
    return <p className="text-sm text-slate-400">Loading courses…</p>;
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Courses</h1>
      <p className="mt-1 text-sm text-slate-500">
        Bite-sized lessons. Pick a course and keep the loop going.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {courses.map((course) => {
          const courseProgress = progress.get(course.id);
          const totalMinutes = course.lessons.reduce((sum, l) => sum + l.estimatedMinutes, 0);
          return (
            <Link
              key={course.id}
              href={`/courses/${course.id}`}
              className="group rounded-2xl border border-slate-100 p-5 shadow-sm transition hover:border-indigo-200 hover:shadow-md"
            >
              <h2 className="font-semibold text-slate-900 group-hover:text-indigo-700">
                {course.title}
              </h2>
              <p className="mt-1 line-clamp-2 text-sm text-slate-500">{course.description}</p>
              <p className="mt-3 text-xs font-medium uppercase tracking-wide text-slate-400">
                {course.lessons.length} lessons · {totalMinutes} min
              </p>
              {courseProgress && (
                <div className="mt-3">
                  <ProgressBar percentage={courseProgress.percentage} />
                </div>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
