export type LifeStageMode =
  | 'tracking'
  | 'trying_to_conceive'
  | 'pregnant'
  | 'postpartum'
  | 'perimenopause';

export type FlowLevel = 'none' | 'spotting' | 'light' | 'medium' | 'heavy';
export type LhResult = 'negative' | 'positive' | 'peak';
export type ConfidenceLevel = 'low' | 'medium' | 'high';
export type CyclePhase =
  | 'menstrual'
  | 'follicular'
  | 'ovulatory'
  | 'luteal'
  | 'paused'
  | 'uninitialized';

export type AvatarColor = 'rose' | 'sage' | 'iris' | 'ochre' | 'slate';

export interface Profile {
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
}

export interface DailyLog {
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

export interface Cycle {
  id: string;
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

export interface Prediction {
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
  updated_at?: string;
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
  predictions: Prediction;
  medical_disclaimer: string;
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

export interface PushToken {
  id: string;
  token: string;
  platform: 'ios' | 'android' | 'web';
  reminder_days_before: number;
  custom_message: string | null;
  enabled: boolean;
}

export interface GiftMessage {
  id: string;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface AppReleaseInfo {
  platform: 'android' | 'ios';
  latest_version: string;
  latest_version_code: number;
  download_url: string;
  release_notes: string;
  force_update: boolean;
  updated_at: string;
}
