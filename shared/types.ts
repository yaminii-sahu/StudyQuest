export type TopicStatus = 'todo' | 'in_progress' | 'completed';

export type Difficulty = 1 | 2 | 3;

export interface Subject {
  id: number;
  name: string;
  exam_date: string; // YYYY-MM-DD
}

export interface Topic {
  id: number;
  subject_id: number;
  title: string;
  estimated_minutes: number;
  remaining_minutes: number;
  difficulty: Difficulty;
  status: TopicStatus;
}

export interface SubjectWithTopics extends Subject {
  topics: Topic[];
}

export interface AvailabilityEntry {
  date: string; // YYYY-MM-DD
  minutes: number;
}

export interface AvailabilityResponse {
  default_daily_minutes: number;
  overrides: AvailabilityEntry[];
}

export interface Allocation {
  id: number;
  topic_id: number;
  date: string; // YYYY-MM-DD
  minutes: number;
}

export interface ProposedAllocation {
  topic_id: number;
  subject_id: number;
  topic_title: string;
  subject_name: string;
  date: string; // YYYY-MM-DD
  minutes: number;
  difficulty: Difficulty;
  exam_date: string;
}

export type BacklogReason = 'overdue' | 'insufficient_capacity';

export interface BacklogItem {
  topic_id: number;
  subject_id: number;
  topic_title: string;
  subject_name: string;
  exam_date: string;
  difficulty: Difficulty;
  unscheduled_minutes: number;
  reason: BacklogReason;
  message: string;
}

export interface DaySummary {
  date: string;
  capacity: number;
  allocated: number;
  remaining_capacity: number;
  is_past: boolean;
}

export interface StudySession {
  id: number;
  topic_id: number;
  topic_title?: string;
  subject_name?: string;
  started_at: string;
  ended_at: string;
  minutes: number;
}

export interface PlanResponse {
  today: string;
  default_daily_minutes: number;
  overrides: AvailabilityEntry[];
  allocations: Array<
    Allocation & {
      topic_title: string;
      subject_id: number;
      subject_name: string;
      exam_date: string;
      difficulty: Difficulty;
      topic_status: TopicStatus;
      remaining_minutes: number;
    }
  >;
  days: DaySummary[];
  backlog: BacklogItem[];
}

export interface AllocationDiffChange {
  topic_id: number;
  topic_title: string;
  subject_name: string;
  date: string;
  before_minutes: number;
  after_minutes: number;
}

export interface ReplanSummary {
  from_date: string;
  unchanged_past_allocations: number;
  added_allocations: AllocationDiffChange[];
  removed_allocations: AllocationDiffChange[];
  updated_allocations: AllocationDiffChange[];
  total_before_minutes: number;
  total_after_minutes: number;
  overdue_count: number;
  backlog_minutes: number;
}

export interface PlanPreviewResponse {
  from_date: string;
  proposed_allocations: ProposedAllocation[];
  backlog: BacklogItem[];
  warnings: string[];
  days: DaySummary[];
  summary: ReplanSummary;
}

export interface SubjectProgress {
  subject_id: number;
  subject_name: string;
  exam_date: string;
  days_until_exam: number;
  total_topics: number;
  completed_topics: number;
  estimated_minutes: number;
  remaining_minutes: number;
  completed_minutes: number;
  logged_minutes: number;
  completion_percent: number;
}

export interface ProgressResponse {
  today: string;
  total_subjects: number;
  total_topics: number;
  completed_topics: number;
  total_estimated_minutes: number;
  total_remaining_minutes: number;
  total_logged_minutes: number;
  completion_percent: number;
  subjects: SubjectProgress[];
  backlog: BacklogItem[];
  recent_sessions: StudySession[];
}

export interface SchedulerTopicInput {
  id: number;
  subject_id: number;
  title: string;
  subject_name: string;
  exam_date: string; // YYYY-MM-DD (deadline, excluded from study days by default)
  remaining_minutes: number;
  difficulty: Difficulty;
  status: TopicStatus;
}

export interface SchedulerResult {
  from_date: string;
  allocations: ProposedAllocation[];
  backlog: BacklogItem[];
  warnings: string[];
  days: DaySummary[];
}
