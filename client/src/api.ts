export interface User {
  id: number;
  name: string;
  email: string;
  auth_provider: 'password' | 'google';
  email_verified: boolean;
  university: string;
  course: string;
  semester: string;
  default_daily_minutes: number;
  created_at: string;
}

export interface AuthProviders {
  google_enabled: boolean;
  google_message: string;
  email_delivery_mode: 'smtp' | 'dev_log';
}

export interface MarkingSchemeEntry {
  question_type: string;
  marks_per_question: number;
  question_count: number;
}

export interface TopicItem {
  id: number;
  subject_id: number;
  unit_id: number | null;
  chapter_id: number | null;
  title: string;
  source_pages: number[];
}

export interface Chapter {
  id: number;
  subject_id: number;
  unit_id: number | null;
  title: string;
  syllabus_excerpt: string;
  estimated_minutes: number;
  remaining_minutes: number;
  difficulty: 1 | 2 | 3;
  status: 'todo' | 'in_progress' | 'completed';
  order_index: number;
  source_pages?: number[];
  topics?: TopicItem[];
}

export interface ChapterDetail extends Chapter {
  subject_name: string;
  exam_date: string;
  university: string;
  course: string;
  semester: string;
  marking_scheme: MarkingSchemeEntry[] | null;
}

export interface Unit {
  id: number;
  subject_id: number;
  number?: string;
  title: string;
  order_index: number;
  source_pages?: number[];
  chapters: Chapter[];
  topics?: TopicItem[];
}

export interface Subject {
  id: number;
  name: string;
  subject_code?: string;
  source_pages?: number[];
  university: string;
  course: string;
  semester: string;
  exam_date: string;
  daily_study_limit: number | null;
  syllabus_text: string;
  marking_scheme: MarkingSchemeEntry[] | null;
  marking_scheme_raw: string;
  units: Unit[];
  chapters: Chapter[];
}

export interface SyllabusTopicDraft {
  title: string;
  source_pages: number[];
  ambiguous?: boolean;
  ambiguity_reason?: string;
}

export interface SyllabusChapterDraft {
  title: string;
  syllabus_excerpt: string;
  estimated_minutes: number;
  difficulty: 1 | 2 | 3;
  source_pages?: number[];
  ambiguous?: boolean;
  ambiguity_reason?: string;
  topics?: SyllabusTopicDraft[];
}

export interface SyllabusUnitDraft {
  number?: string;
  title: string;
  source_pages?: number[];
  ambiguous?: boolean;
  ambiguity_reason?: string;
  chapters: SyllabusChapterDraft[];
  topics?: SyllabusTopicDraft[];
}

export interface ParsedSubjectDraft {
  name: string;
  subject_code: string;
  source_pages: number[];
  ambiguous?: boolean;
  ambiguity_reason?: string;
  exam_date: string;
  daily_study_limit?: number | null;
  raw_text: string;
  marking_scheme: MarkingSchemeEntry[];
  units: SyllabusUnitDraft[];
}

export interface Allocation {
  id: number;
  chapter_id: number;
  date: string;
  minutes: number;
  completed: boolean;
  chapter_title: string;
  subject_id: number;
  subject_name: string;
  exam_date: string;
  difficulty: 1 | 2 | 3;
  chapter_status: 'todo' | 'in_progress' | 'completed';
  remaining_minutes: number;
}

export interface DaySummary {
  date: string;
  capacity: number;
  allocated: number;
  remaining_capacity: number;
  is_past: boolean;
}

export interface BacklogItem {
  chapter_id: number;
  subject_id: number;
  chapter_title: string;
  subject_name: string;
  exam_date: string;
  difficulty: 1 | 2 | 3;
  unscheduled_minutes: number;
  reason: 'overdue' | 'insufficient_capacity';
  message: string;
}

export interface PlanResponse {
  today: string;
  default_daily_minutes: number;
  overrides: Array<{ date: string; minutes: number }>;
  allocations: Allocation[];
  days: DaySummary[];
  backlog: BacklogItem[];
}

export interface DiffChange {
  chapter_id: number;
  chapter_title: string;
  subject_name: string;
  date: string;
  before_minutes: number;
  after_minutes: number;
}

export interface PlanPreviewResponse {
  from_date: string;
  proposed_allocations: Array<{
    chapter_id: number;
    subject_id: number;
    chapter_title: string;
    subject_name: string;
    date: string;
    minutes: number;
    difficulty: 1 | 2 | 3;
    exam_date: string;
  }>;
  backlog: BacklogItem[];
  warnings: string[];
  days: DaySummary[];
  summary: {
    from_date: string;
    unchanged_past_allocations: number;
    added_allocations: DiffChange[];
    removed_allocations: DiffChange[];
    updated_allocations: DiffChange[];
    total_before_minutes: number;
    total_after_minutes: number;
    overdue_count: number;
    backlog_minutes: number;
  };
}

export interface StudySession {
  id: number;
  chapter_id: number;
  chapter_title: string;
  subject_name: string;
  started_at: string;
  ended_at: string;
  minutes: number;
}

export interface SubjectProgress {
  subject_id: number;
  subject_name: string;
  exam_date: string;
  days_until_exam: number;
  total_chapters: number;
  completed_chapters: number;
  estimated_minutes: number;
  remaining_minutes: number;
  logged_minutes: number;
  completion_percent: number;
}

export interface RevisionItem {
  id: number;
  chapter_id: number;
  chapter_title: string;
  subject_name: string;
  score: number;
  total_questions: number;
  completed_at: string;
}

export interface ProgressResponse {
  today: string;
  total_subjects: number;
  total_chapters: number;
  completed_chapters: number;
  total_estimated_minutes: number;
  total_remaining_minutes: number;
  total_logged_minutes: number;
  completion_percent: number;
  subjects: SubjectProgress[];
  backlog: BacklogItem[];
  recent_sessions: StudySession[];
  needs_revision: RevisionItem[];
}

export interface ChapterNotes {
  chapter_id: number;
  content_markdown: string;
  sections: Array<{ label: string; marks: number | null; markdown: string }>;
  is_ai_assisted: boolean;
  updated_at: string | null;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  source_passage: string;
  supported: boolean;
  created_at: string;
}

export interface QuizQuestion {
  id: number;
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
  topic: string;
}

export interface QuizAttempt {
  id: number;
  chapter_id: number;
  questions: QuizQuestion[];
  answers: number[] | null;
  score: number | null;
  total_questions: number;
  needs_revision: boolean;
  created_at: string;
  completed_at: string | null;
}

export interface QuizSubmitResult {
  id: number;
  score: number;
  total_questions: number;
  percent: number;
  needs_revision: boolean;
  weak_topics: string[];
  questions: QuizQuestion[];
  answers: number[];
  completed_at: string;
}

export interface OllamaStatus {
  available: boolean;
  server_reachable: boolean;
  base_url: string;
  configured_model: string;
  installed_models: string[];
  message: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    credentials: 'include',
    headers: isFormData
      ? init?.headers
      : {
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
    ...init,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof data.detail === 'string'
        ? data.detail
        : typeof data.error === 'string'
          ? data.error
          : `Request failed (${res.status})`;
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  // Auth
  getAuthProviders: () => request<AuthProviders>('/auth/providers'),
  me: () => request<{ user: User }>('/auth/me'),
  signup: (input: {
    name: string;
    email: string;
    password: string;
    university?: string;
    course?: string;
    semester?: string;
    load_sample?: boolean;
  }) =>
    request<{
      user: User;
      verification: { sent: boolean; mode: string; dev_preview_url: string };
    }>('/auth/signup', { method: 'POST', body: JSON.stringify(input) }),
  signin: (input: { email: string; password: string }) =>
    request<{ user: User }>('/auth/signin', { method: 'POST', body: JSON.stringify(input) }),
  signout: () => request<{ signed_out: boolean }>('/auth/signout', { method: 'POST' }),
  verifyEmail: (token: string) =>
    request<{ verified: boolean }>('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  resendVerification: () =>
    request<{ sent: boolean; already_verified?: boolean; mode?: string; dev_preview_url: string }>(
      '/auth/resend-verification',
      { method: 'POST' },
    ),
  forgotPassword: (email: string) =>
    request<{ message: string; mode: string; dev_preview_url: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, new_password: string) =>
    request<{ reset: boolean; message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, new_password }),
    }),
  updateProfile: (input: Partial<Pick<User, 'name' | 'university' | 'course' | 'semester' | 'default_daily_minutes'>>) =>
    request<{ user: User }>('/auth/me', { method: 'PATCH', body: JSON.stringify(input) }),

  // AI status
  getAiStatus: () => request<OllamaStatus>('/ai/status'),

  // Subjects & syllabus
  getSubjects: () => request<Subject[]>('/subjects'),
  createSubject: (input: {
    name: string;
    university?: string;
    course?: string;
    semester?: string;
    exam_date: string;
    daily_study_limit?: number | null;
  }) => request<Subject>('/subjects', { method: 'POST', body: JSON.stringify(input) }),
  updateSubject: (id: number, input: Partial<Subject>) =>
    request<Subject>(`/subjects/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deleteSubject: (id: number) =>
    request<{ deleted: boolean }>(`/subjects/${id}`, { method: 'DELETE' }),

  previewSyllabusText: (raw_text: string) =>
    request<{ raw_text: string; units: SyllabusUnitDraft[] }>('/syllabus/preview', {
      method: 'POST',
      body: JSON.stringify({ raw_text }),
    }),
  previewSyllabusTextStructured: (raw_text: string) =>
    request<{
      filename: string;
      page_count: number;
      raw_text: string;
      subjects: Array<{
        name: string;
        subject_code: string;
        source_pages: number[];
        ambiguous?: boolean;
        ambiguity_reason?: string;
        units: SyllabusUnitDraft[];
      }>;
      marking_scheme: MarkingSchemeEntry[];
      exam_pattern_notes: string;
      parser_mode?: 'ai' | 'local_fallback';
      parser_notice?: string;
    }>('/syllabus/text-preview', {
      method: 'POST',
      body: JSON.stringify({ raw_text }),
    }),
  previewSyllabusFile: (
    file: File,
    onProgress?: (percent: number) => void,
  ): Promise<{
    filename: string;
    page_count: number;
    pages: Array<{ page: number; text: string }>;
    raw_text: string;
    subjects: Array<{
      name: string;
      subject_code: string;
      source_pages: number[];
      ambiguous?: boolean;
      ambiguity_reason?: string;
      units: SyllabusUnitDraft[];
    }>;
    marking_scheme: MarkingSchemeEntry[];
    exam_pattern_notes: string;
    parser_mode?: 'ai' | 'local_fallback';
    parser_notice?: string;
  }> => {
    return new Promise((resolve, reject) => {
      const fd = new FormData();
      fd.append('file', file);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/syllabus/upload-preview');
      xhr.withCredentials = true;
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          onProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };
      xhr.onload = () => {
        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          if (onProgress) onProgress(100);
          resolve(
            data as {
              filename: string;
              page_count: number;
              pages: Array<{ page: number; text: string }>;
              raw_text: string;
              subjects: Array<{
                name: string;
                subject_code: string;
                source_pages: number[];
                ambiguous?: boolean;
                ambiguity_reason?: string;
                units: SyllabusUnitDraft[];
              }>;
              marking_scheme: MarkingSchemeEntry[];
              exam_pattern_notes: string;
              parser_mode?: 'ai' | 'local_fallback';
              parser_notice?: string;
            },
          );
        } else {
          const msg =
            typeof data.detail === 'string'
              ? data.detail
              : `Upload failed (${xhr.status})`;
          reject(new Error(msg));
        }
      };
      xhr.onerror = () => reject(new Error('Network error while uploading PDF. Please retry.'));
      xhr.send(fd);
    });
  },
  removeCurrentSyllabus: () =>
    request<{ removed: boolean }>('/syllabus/current', { method: 'DELETE' }),
  saveOnboardingSyllabus: (input: {
    university?: string;
    course?: string;
    semester?: string;
    default_daily_minutes: number;
    replace_existing?: boolean;
    subjects: Array<{
      name: string;
      subject_code?: string;
      source_pages?: number[];
      exam_date: string;
      daily_study_limit?: number | null;
      raw_text: string;
      marking_scheme: MarkingSchemeEntry[];
      units: SyllabusUnitDraft[];
    }>;
  }) =>
    request<{
      saved: boolean;
      subjects_created: number;
      chapters_created: number;
      topics_created: number;
      allocations_created: number;
      user: User;
    }>('/syllabus/onboarding/save', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  saveSyllabus: (
    subjectId: number,
    input: { raw_text: string; units: SyllabusUnitDraft[]; replace_existing: boolean },
  ) =>
    request<Subject>(`/subjects/${subjectId}/syllabus/save`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  saveMarkingScheme: (
    subjectId: number,
    input: { entries: MarkingSchemeEntry[]; raw_text?: string },
  ) =>
    request<Subject>(`/subjects/${subjectId}/marking-scheme`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  uploadMarkingScheme: (subjectId: number, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{ raw_text: string; entries: MarkingSchemeEntry[] }>(
      `/subjects/${subjectId}/marking-scheme/upload`,
      { method: 'POST', body: fd },
    );
  },

  // Chapters
  getChapter: (id: number) => request<ChapterDetail>(`/chapters/${id}`),
  createChapter: (input: {
    subject_id: number;
    unit_id?: number | null;
    title: string;
    syllabus_excerpt?: string;
    estimated_minutes: number;
    difficulty: 1 | 2 | 3;
  }) => request<ChapterDetail>('/chapters', { method: 'POST', body: JSON.stringify(input) }),
  updateChapter: (id: number, input: Partial<Chapter>) =>
    request<ChapterDetail>(`/chapters/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deleteChapter: (id: number) =>
    request<{ deleted: boolean }>(`/chapters/${id}`, { method: 'DELETE' }),

  // Notes, chat, quizzes
  getNotes: (chapterId: number) => request<ChapterNotes>(`/chapters/${chapterId}/notes`),
  saveNotes: (chapterId: number, content_markdown: string, is_ai_assisted?: boolean) =>
    request<ChapterNotes>(`/chapters/${chapterId}/notes`, {
      method: 'PUT',
      body: JSON.stringify({ content_markdown, is_ai_assisted }),
    }),
  generateNotes: (chapterId: number) =>
    request<ChapterNotes>(`/chapters/${chapterId}/notes/generate`, { method: 'POST' }),

  getChat: (chapterId: number) => request<ChatMessage[]>(`/chapters/${chapterId}/chat`),
  sendChat: (chapterId: number, question: string) =>
    request<{ reply: { answer: string; source_passage: string; supported: boolean }; messages: ChatMessage[] }>(
      `/chapters/${chapterId}/chat`,
      { method: 'POST', body: JSON.stringify({ question }) },
    ),
  clearChat: (chapterId: number) =>
    request<{ cleared: boolean }>(`/chapters/${chapterId}/chat`, { method: 'DELETE' }),

  getQuizzes: (chapterId: number) => request<QuizAttempt[]>(`/chapters/${chapterId}/quizzes`),
  generateQuiz: (chapterId: number, num_questions = 5) =>
    request<QuizAttempt>(`/chapters/${chapterId}/quizzes/generate`, {
      method: 'POST',
      body: JSON.stringify({ num_questions }),
    }),
  submitQuiz: (attemptId: number, answers: number[]) =>
    request<QuizSubmitResult>(`/quizzes/${attemptId}/submit`, {
      method: 'POST',
      body: JSON.stringify({ answers }),
    }),

  // Planner & progress
  getAvailability: () =>
    request<{ default_daily_minutes: number; overrides: Array<{ date: string; minutes: number }> }>(
      '/availability',
    ),
  updateAvailability: (input: {
    default_daily_minutes?: number;
    date?: string;
    minutes?: number | null;
  }) => request('/availability', { method: 'PUT', body: JSON.stringify(input) }),

  getPlan: () => request<PlanResponse>('/plan'),
  previewPlan: (from_date?: string) =>
    request<PlanPreviewResponse>('/plan/preview', {
      method: 'POST',
      body: JSON.stringify(from_date ? { from_date } : {}),
    }),
  commitPlan: (from_date?: string) =>
    request<{ committed: boolean; plan: PlanResponse }>('/plan/commit', {
      method: 'POST',
      body: JSON.stringify(from_date ? { from_date } : {}),
    }),
  toggleAllocation: (id: number, completed: boolean) =>
    request<{ id: number; completed: boolean }>(`/allocations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed }),
    }),

  createSession: (input: {
    chapter_id: number;
    started_at: string;
    ended_at: string;
    minutes: number;
    mark_complete?: boolean;
  }) => request('/sessions', { method: 'POST', body: JSON.stringify(input) }),

  getProgress: () => request<ProgressResponse>('/progress'),
  loadSampleData: () => request<{ loaded: boolean }>('/sample-data', { method: 'POST' }),
  resetData: () => request<{ reset: boolean }>('/reset', { method: 'POST' }),
};
