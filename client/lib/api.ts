/**
 * Tiny typed API client for the LearnLoop REST API.
 *
 * - Unwraps the server's { success: true, data } envelope.
 * - Attaches the access token from localStorage.
 * - On a 401, transparently tries ONE refresh-token rotation and retries the
 *   original request; if that fails the session is cleared.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'LEARNER';
}

export interface Lesson {
  id: string;
  title: string;
  content: string;
  estimatedMinutes: number;
  order: number;
  courseId: string;
}

export interface Course {
  id: string;
  title: string;
  description: string;
  published: boolean;
  lessons: Lesson[];
}

export interface CourseProgress {
  courseId: string;
  totalLessons: number;
  completedLessons: number;
  percentage: number;
  completedLessonIds: string[];
}

const ACCESS_KEY = 'learnloop.accessToken';
const REFRESH_KEY = 'learnloop.refreshToken';
const USER_KEY = 'learnloop.user';

export function getStoredUser(): User | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(USER_KEY);
  return raw ? (JSON.parse(raw) as User) : null;
}

export function isLoggedIn(): boolean {
  return typeof window !== 'undefined' && !!localStorage.getItem(ACCESS_KEY);
}

function storeSession(tokens: { accessToken: string; refreshToken: string }, user?: User) {
  localStorage.setItem(ACCESS_KEY, tokens.accessToken);
  localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

async function rawRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem(ACCESS_KEY) : null;
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const body = await res.json().catch(() => null);

  if (!res.ok) {
    const message = Array.isArray(body?.error?.message)
      ? body.error.message.join(', ')
      : (body?.error?.message ?? `Request failed (${res.status})`);
    const error = new Error(message) as Error & { status: number };
    error.status = res.status;
    throw error;
  }

  return body.data as T;
}

async function tryRefresh(): Promise<boolean> {
  const refreshToken =
    typeof window !== 'undefined' ? localStorage.getItem(REFRESH_KEY) : null;
  if (!refreshToken) return false;

  try {
    const tokens = await rawRequest<{ accessToken: string; refreshToken: string }>(
      '/auth/refresh',
      { method: 'POST', body: JSON.stringify({ refreshToken }) },
    );
    storeSession(tokens);
    return true;
  } catch {
    clearSession();
    return false;
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  try {
    return await rawRequest<T>(path, options);
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401 && (await tryRefresh())) {
      return rawRequest<T>(path, options); // retry once with the new token
    }
    throw error;
  }
}

// ---------------------------------------------------------------- auth

export async function login(email: string, password: string): Promise<User> {
  const result = await rawRequest<{
    user: User;
    tokens: { accessToken: string; refreshToken: string };
  }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  storeSession(result.tokens, result.user);
  return result.user;
}

export async function register(name: string, email: string, password: string): Promise<User> {
  const result = await rawRequest<{
    user: User;
    tokens: { accessToken: string; refreshToken: string };
  }>('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) });
  storeSession(result.tokens, result.user);
  return result.user;
}

export async function logout(): Promise<void> {
  try {
    await api('/auth/logout', { method: 'POST' });
  } finally {
    clearSession();
  }
}

// ------------------------------------------------------------- catalog

export const fetchCourses = () => api<Course[]>('/courses');
export const fetchCourse = (id: string) => api<Course>(`/courses/${id}`);

// ------------------------------------------------------------ progress

export const fetchCourseProgress = (courseId: string) =>
  api<CourseProgress>(`/progress/courses/${courseId}`);

export const fetchProgressOverview = () => api<CourseProgress[]>('/progress/overview');

export const completeLesson = (lessonId: string) =>
  api<CourseProgress>(`/progress/lessons/${lessonId}/complete`, { method: 'POST' });

export const uncompleteLesson = (lessonId: string) =>
  api<CourseProgress>(`/progress/lessons/${lessonId}/complete`, { method: 'DELETE' });
