export const MEDICAL_DISCLAIMER =
  'Fertility windows and cycle predictions are statistical estimates only and must not be used as medical contraception or diagnosis.';

export type LifeStageMode =
  | 'tracking'
  | 'trying_to_conceive'
  | 'pregnant'
  | 'postpartum'
  | 'perimenopause';

export type FlowLevel = 'none' | 'spotting' | 'light' | 'medium' | 'heavy';

export type LhResult = 'negative' | 'positive' | 'peak';

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export type PushPlatform = 'ios' | 'android' | 'web';

export type CyclePhase =
  | 'menstrual'
  | 'follicular'
  | 'ovulatory'
  | 'luteal'
  | 'paused'
  | 'uninitialized';

export type AvatarColor = 'rose' | 'sage' | 'iris' | 'ochre' | 'slate';

export interface ProfileRow {
  user_id: string;
  display_name?: string | null;
  birth_year?: number | null;
  avatar_color?: AvatarColor;
  avatar_url?: string | null;
  timezone: string;
  mode: LifeStageMode;
  baseline_cycle_len: number;
  baseline_period_len: number;
  luteal_len: number;
  notification_hour: number;
  discreet_notifications: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface EngineLogInput {
  log_date: string; // YYYY-MM-DD
  flow_level: FlowLevel;
  bbt_c: number | null;
  lh_result: LhResult | null;
}

export interface ExistingCycleRef {
  id: string;
  start_date: string;
  is_excluded: boolean;
}

export interface EngineSnapshot {
  profile: ProfileRow;
  logs: EngineLogInput[];
  existing_cycles: ExistingCycleRef[];
}

export interface DailyLogRow {
  id: string;
  user_id: string;
  log_date: string;
  flow_level: FlowLevel;
  symptoms: string[];
  mood: string | null;
  bbt_c: number | null;
  lh_result: LhResult | null;
  notes_encrypted: string | null;
  created_at: string;
  updated_at: string;
}

export interface DailyLogPublic {
  id: string;
  log_date: string;
  flow_level: FlowLevel;
  symptoms: string[];
  mood: string | null;
  bbt_c: number | null;
  lh_result: LhResult | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DerivedCycle {
  start_date: string;
  period_end_date: string;
  cycle_length: number | null;
  period_length: number;
  is_outlier: boolean;
  is_excluded: boolean;
  intermenstrual_bleeding_dates: string[];
  detected_ovulation_date: string | null;
  detected_luteal_length: number | null;
}

export interface CycleRow extends DerivedCycle {
  id: string;
  user_id: string;
  created_at: string;
  updated_at: string;
}

export interface DerivedPrediction {
  next_period_start: string | null;
  next_period_end: string | null;
  ovulation_date: string | null;
  fertile_start: string | null;
  fertile_end: string | null;
  predicted_cycle_len: number | null;
  predicted_period_len: number | null;
  effective_luteal_len: number | null;
  confidence_level: ConfidenceLevel;
  cycle_std_dev: number | null;
  is_paused: boolean;
  pause_reason: string | null;
}

export interface PredictionRow extends DerivedPrediction {
  user_id: string;
  medical_disclaimer: string;
  updated_at: string;
}

export interface DashboardState {
  date: string;
  mode: LifeStageMode;
  cycle_day: number | null;
  current_phase: CyclePhase;
  days_until_next_period: number | null;
  is_late: boolean;
  late_by_days: number;
  in_fertile_window: boolean;
  active_cycle: {
    id?: string;
    start_date: string;
    period_end_date: string;
    period_length: number;
    intermenstrual_bleeding_dates: string[];
  } | null;
  predictions: DerivedPrediction & {
    updated_at?: string;
  };
  medical_disclaimer: string;
}

export interface PushTokenRow {
  id: string;
  user_id: string;
  token: string;
  platform: PushPlatform;
  reminder_days_before: number;
  custom_message: string | null;
  enabled: boolean;
  last_notified_for_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface GiftMessageRow {
  id: string;
  recipient_user_id: string | null;
  title: string;
  body: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface DueReminderRow {
  push_token_id: string;
  user_id: string;
  token: string;
  platform: PushPlatform;
  reminder_days_before: number;
  custom_message: string | null;
  discreet_notifications: boolean;
  next_period_start: string;
  timezone: string;
  user_local_date: string;
}

export interface SymptomInsights {
  summary: {
    cycles_analyzed: number;
    valid_completed_cycles: number;
    avg_cycle_length: number | null;
    min_cycle_length: number | null;
    max_cycle_length: number | null;
    avg_period_length: number | null;
    intermenstrual_bleeding_days: number;
  };
  symptoms_by_phase: Array<{
    phase: string;
    symptom: string;
    occurrences: number;
    cycles_present: number;
    pct_of_cycles: number;
  }>;
  symptoms_by_cycle_day: Array<{
    cycle_day: number;
    symptom: string;
    occurrences: number;
    cycles_present: number;
    pct_of_cycles: number;
  }>;
  moods_by_phase: Array<{
    phase: string;
    mood: string;
    occurrences: number;
  }>;
}
