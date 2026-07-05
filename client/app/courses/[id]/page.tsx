'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import ProgressBar from '../../../components/ProgressBar';
import {
  completeLesson,
  Course,
  CourseProgress,
  fetchCourse,
  fetchCourseProgress,
  isLoggedIn,
  Lesson,
  uncompleteLesson,
} from '../../../lib/api';

export default function CourseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [course, setCourse] = useState<Course | null>(null);
  const [progress, setProgress] = useState<CourseProgress | null>(null);
  const [openLessonId, setOpenLessonId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loggedIn = isLoggedIn();

  useEffect(() => {
    async function load() {
      try {
        const [courseData, progressData] = await Promise.all([
          fetchCourse(id),
          isLoggedIn() ? fetchCourseProgress(id).catch(() => null) : Promise.resolve(null),
        ]);
        setCourse(courseData);
        setProgress(progressData);
      } catch (err) {
        setError((err as Error).message);
      }
    }
    load();
  }, [id]);

  async function toggleLesson(lesson: Lesson, completed: boolean) {
    // Optimistic UI would be nicer; keeping it simple and correct — the API
    // returns the fresh progress with every toggle.
    const updated = completed
      ? await uncompleteLesson(lesson.id)
      : await completeLesson(lesson.id);
    setProgress(updated);
  }

  if (error) {
    return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  }

  if (!course) {
    return <p className="text-sm text-slate-400">Loading course…</p>;
  }

  const completedIds = new Set(progress?.completedLessonIds ?? []);

  return (
    <div>
      <Link href="/courses" className="text-sm font-medium text-indigo-600 hover:underline">
        ← All courses
      </Link>

      <h1 className="mt-4 text-2xl font-semibold tracking-tight">{course.title}</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-500">{course.description}</p>

      {progress ? (
        <div className="mt-6 max-w-md">
          <ProgressBar percentage={progress.percentage} />
          <p className="mt-1 text-xs text-slate-400">
            {progress.completedLessons} of {progress.totalLessons} lessons complete
          </p>
        </div>
      ) : (
        !loggedIn && (
          <p className="mt-6 rounded-lg bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
            <Link href="/login" className="font-medium underline">
              Sign in
            </Link>{' '}
            to track your progress in this course.
          </p>
        )
      )}

      <ul className="mt-8 space-y-3">
        {course.lessons.map((lesson) => {
          const completed = completedIds.has(lesson.id);
          const open = openLessonId === lesson.id;
          return (
            <li
              key={lesson.id}
              className={`rounded-2xl border p-4 transition ${
                completed ? 'border-indigo-200 bg-indigo-50/40' : 'border-slate-100 bg-white'
              }`}
            >
              <div className="flex items-center gap-3">
                {loggedIn ? (
                  <input
                    type="checkbox"
                    checked={completed}
                    onChange={() => toggleLesson(lesson, completed)}
                    className="h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 accent-indigo-600"
                    aria-label={`Mark "${lesson.title}" ${completed ? 'incomplete' : 'complete'}`}
                  />
                ) : (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-medium text-slate-500">
                    {lesson.order}
                  </span>
                )}

                <button
                  onClick={() => setOpenLessonId(open ? null : lesson.id)}
                  className="flex flex-1 items-center justify-between gap-2 text-left"
                >
                  <span
                    className={`text-sm font-medium ${
                      completed ? 'text-slate-400 line-through' : 'text-slate-800'
                    }`}
                  >
                    {lesson.title}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">
                    {lesson.estimatedMinutes} min {open ? '▴' : '▾'}
                  </span>
                </button>
              </div>

              {open && (
                <div className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-3 text-sm leading-relaxed text-slate-600">
                  {lesson.content}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
