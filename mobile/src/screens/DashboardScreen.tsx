import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppHeader } from '../components/AppHeader';
import { AppText } from '../components/AppText';
import { CouponsModal } from '../components/CouponsModal';
import { CycleStatusCard } from '../components/CycleStatusCard';
import { DayLogSheet } from '../components/DayLogSheet';
import { InsightCard } from '../components/InsightCard';
import { LanguageToggle } from '../components/LanguageToggle';
import { FadeInView, ScalePressable } from '../components/Motion';
import { PrimaryActionButton } from '../components/PrimaryActionButton';
import { SectionHeader } from '../components/SectionHeader';
import { DashboardSkeleton } from '../components/Skeleton';
import { SymptomChip } from '../components/SymptomChip';
import { WeekCalendarStrip, type WeekDay } from '../components/WeekCalendarStrip';
import {
  COMFORT_OPTIONS,
  getDailyCareNote,
  getMoodCareNote,
  getPersonalizedGreeting,
  GIFT_RECIPIENT_NAME,
} from '../config/gift';
import { useI18n } from '../i18n';
import { getTodayLocalIso, trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSelection, hapticSuccess } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, MAX_WEB_WIDTH, RADIUS } from '../theme/tokens';
import type { DailyLog, DashboardState, FlowLevel, Profile } from '../types/api';
import {
  addCalendarDays,
  formatDateRange,
  formatFullDate,
  formatShortDate,
} from '../utils/dates';

const QUICK_FLOWS: FlowLevel[] = ['none', 'spotting', 'light', 'medium', 'heavy'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface Props {
  refreshSignal: number;
  onDataMutated: () => void;
  onOpenCalendarForToday: () => void;
  onOpenProfile: () => void;
}

export function DashboardScreen({
  refreshSignal,
  onDataMutated,
  onOpenCalendarForToday,
  onOpenProfile,
}: Props) {
  const { lang, t } = useI18n();
  const { colors, isDark } = useTheme();
  const [dashboard, setDashboard] = useState<DashboardState | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [recentLogs, setRecentLogs] = useState<Record<string, DailyLog>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingFlow, setSavingFlow] = useState<FlowLevel | null>(null);
  const [quickSetupBusy, setQuickSetupBusy] = useState<number | null>(null);
  const [sheetDate, setSheetDate] = useState<string | null>(null);
  const [showCoupons, setShowCoupons] = useState(false);
  const [sendingComfort, setSendingComfort] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (isPullRefresh = false) => {
      if (isPullRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const today = getTodayLocalIso();
        // Fetch 10-day window (past 6 days for recent symptoms + next 3 days for week strip)
        const windowStart = addCalendarDays(today, -6);
        const windowEnd = addCalendarDays(today, 3);
        const [dash, logsRes, profRes] = await Promise.all([
          trackerApi.getDashboard(today),
          trackerApi.listLogs(windowStart, windowEnd),
          trackerApi.getProfile().catch(() => null),
        ]);
        setDashboard(dash);
        const map: Record<string, DailyLog> = {};
        for (const l of logsRes.logs) map[l.log_date] = l;
        setRecentLogs(map);
        if (profRes) setProfile(profRes.profile);
      } catch (err) {
        setError(err instanceof Error ? err.message : t.common.error);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t.common.error],
  );

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard, refreshSignal]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const handleComfortTap = async (type: string, label: string) => {
    hapticConfirm();
    setSendingComfort(type);
    try {
      await trackerApi.sendComfortRequest(type, label);
      hapticSuccess();
      showToast(lang === 'my' ? 'Kaung ဆီ ပို့ပြီးပါပြီ!' : 'Sent to Kaung!');
    } catch {
      hapticError();
    } finally {
      setSendingComfort(null);
    }
  };

  const handleQuickFlow = async (flow: FlowLevel) => {
    hapticSelection();
    setSavingFlow(flow);
    setError(null);
    try {
      const today = getTodayLocalIso();
      const res = await trackerApi.patchLog(today, {
        flow_level: flow,
        reference_date: today,
      });
      setRecentLogs((prev) => ({ ...prev, [today]: res.log }));
      setDashboard(res.dashboard);
      hapticSuccess();
      showToast(t.dashboard.quickLogSaved);
      onDataMutated();
    } catch (err) {
      hapticError();
      setError(err instanceof Error ? err.message : t.common.error);
    } finally {
      setSavingFlow(null);
    }
  };

  const handleQuickStartPeriod = async (daysAgo: number) => {
    hapticConfirm();
    setQuickSetupBusy(daysAgo);
    setError(null);
    try {
      const today = getTodayLocalIso();
      const periodLen = profile?.baseline_period_len ?? 5;
      const startDate = addCalendarDays(today, -daysAgo);
      const daysToLog = Math.min(periodLen, daysAgo + 1);

      let latestDash: DashboardState | null = null;
      for (let i = 0; i < daysToLog; i++) {
        const d = addCalendarDays(startDate, i);
        const level: FlowLevel = i === 0 || i === daysToLog - 1 ? 'light' : 'medium';
        const res = await trackerApi.upsertLog({
          date: d,
          flow_level: level,
          symptoms: [],
          mood: null,
          bbt_c: null,
          lh_result: null,
          reference_date: today,
        });
        latestDash = res.dashboard;
      }

      if (latestDash) setDashboard(latestDash);
      hapticSuccess();
      showToast(t.dashboard.quickLogSaved);
      onDataMutated();
      void loadDashboard(true);
    } catch (err) {
      hapticError();
      setError(err instanceof Error ? err.message : t.common.error);
    } finally {
      setQuickSetupBusy(null);
    }
  };

  const todayIso = dashboard?.date ?? getTodayLocalIso();
  const todayFlow: FlowLevel = recentLogs[todayIso]?.flow_level ?? 'none';
  const isMenstrualToday =
    todayFlow === 'light' || todayFlow === 'medium' || todayFlow === 'heavy';

  const weekDays = useMemo<WeekDay[]>(() => {
    const pred = dashboard?.predictions;
    return [-3, -2, -1, 0, 1, 2, 3].map((offset) => {
      const iso = addCalendarDays(todayIso, offset);
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
      const dow = dt.getDay();
      const log = recentLogs[iso];
      const hasFlow =
        log?.flow_level === 'light' ||
        log?.flow_level === 'medium' ||
        log?.flow_level === 'heavy';
      const isPredicted = Boolean(
        pred &&
          !pred.is_paused &&
          pred.next_period_start &&
          pred.next_period_end &&
          iso >= pred.next_period_start &&
          iso <= pred.next_period_end,
      );
      const isFertile = Boolean(
        pred &&
          !pred.is_paused &&
          pred.fertile_start &&
          pred.fertile_end &&
          iso >= pred.fertile_start &&
          iso <= pred.fertile_end,
      );
      const isOvulation = Boolean(pred && !pred.is_paused && pred.ovulation_date === iso);

      return {
        iso,
        dayNum: d ?? 1,
        label: DAY_NAMES[dow] ?? '',
        isToday: offset === 0,
        hasFlow,
        isPredicted,
        isFertile,
        isOvulation,
      };
    });
  }, [todayIso, recentLogs, dashboard, lang]);

  // Aggregate unique symptoms from real past 7-day logs
  const recentSymptomSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (let offset = -6; offset <= 0; offset++) {
      const iso = addCalendarDays(todayIso, offset);
      const log = recentLogs[iso];
      if (!log) continue;
      for (const s of log.symptoms ?? []) {
        counts.set(s, (counts.get(s) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [recentLogs, todayIso]);

  if (loading && !dashboard) {
    return <DashboardSkeleton />;
  }

  const displayName = profile?.display_name?.trim() || GIFT_RECIPIENT_NAME;
  const showQuickSetup = dashboard?.current_phase === 'uninitialized';
  const todayLog = recentLogs[todayIso];
  const moodCareText = getMoodCareNote(todayLog?.mood, todayLog?.symptoms, lang);

  return (
    <>
      <ScrollView
        style={[styles.scroll, { backgroundColor: colors.bg }]}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadDashboard(true)}
            tintColor={colors.primary}
          />
        }
      >
        <View style={styles.innerColumn}>
          {/* 1. Header with greeting, date, and profile shortcut */}
          <FadeInView delay={0} distance={6}>
            <AppHeader
              title={getPersonalizedGreeting(lang, profile?.display_name)}
              subtitle={formatFullDate(todayIso, lang)}
              avatarUrl={profile?.avatar_url}
              initial={displayName.charAt(0).toUpperCase()}
              onPressAvatar={onOpenProfile}
              avatarLabel={t.tabs.profile}
              right={<LanguageToggle />}
            />
          </FadeInView>

          {/* 2. Horizontal week calendar strip */}
          <FadeInView delay={25} distance={6}>
            <WeekCalendarStrip
              days={weekDays}
              onSelect={(iso) => {
                hapticSelection();
                setSheetDate(iso);
              }}
            />
          </FadeInView>

          {error ? (
            <FadeInView
              duration={220}
              style={[styles.errorCard, { backgroundColor: colors.dangerSoft }]}
            >
              <AppText variant="caption" color={colors.danger} style={styles.flex1}>
                {error}
              </AppText>
              <ScalePressable
                onPress={() => void loadDashboard(false)}
                style={[styles.retryBtn, { backgroundColor: colors.danger }]}
                accessibilityLabel={t.common.retry}
              >
                <AppText variant="micro" bounded color={colors.onPrimary}>
                  {t.common.retry}
                </AppText>
              </ScalePressable>
            </FadeInView>
          ) : null}

          {dashboard ? (
            <>
              {/* 3 & 4. Hero Cycle Status Card + Primary Actions */}
              <FadeInView delay={50}>
                <CycleStatusCard dashboard={dashboard}>
                  {dashboard.in_fertile_window && !dashboard.predictions.is_paused ? (
                    <View style={[styles.fertileBanner, { backgroundColor: colors.fertileSoft }]}>
                      <Ionicons name="sparkles-outline" size={14} color={colors.fertile} />
                      <AppText variant="caption" weight="semibold" bounded color={colors.fertile}>
                        {t.dashboard.inFertileNow}
                      </AppText>
                    </View>
                  ) : null}

                  {/* 5. Primary Actions: Log Period + Log Symptoms */}
                  {!showQuickSetup ? (
                    <View style={styles.ctaRow}>
                      <PrimaryActionButton
                        flex
                        variant="primary"
                        icon={isMenstrualToday ? 'create-outline' : 'water-outline'}
                        label={
                          isMenstrualToday ? t.dashboard.primaryCtaEdit : t.dashboard.logPeriodBtn
                        }
                        loading={savingFlow !== null}
                        onPress={() =>
                          isMenstrualToday
                            ? setSheetDate(todayIso)
                            : void handleQuickFlow('medium')
                        }
                      />
                      <PrimaryActionButton
                        flex
                        variant="secondary"
                        icon="add-circle-outline"
                        label={t.dashboard.logSymptomsBtn}
                        onPress={() => {
                          hapticSelection();
                          setSheetDate(todayIso);
                        }}
                      />
                    </View>
                  ) : null}
                </CycleStatusCard>
              </FadeInView>

              {/* First-Run Quick Start (when 0 periods logged) */}
              {showQuickSetup ? (
                <FadeInView
                  delay={80}
                  style={[
                    styles.card,
                    getElevation('card', isDark),
                    { backgroundColor: colors.surface, borderColor: colors.primaryBorder },
                  ]}
                >
                  <AppText variant="subheading" weight="bold">
                    {t.dashboard.quickSetupTitle}
                  </AppText>
                  <AppText variant="caption" color={colors.textSecondary}>
                    {t.dashboard.quickSetupBody}
                  </AppText>
                  <View style={styles.chipWrap}>
                    {[
                      { daysAgo: 0, label: t.dashboard.quickSetupToday },
                      { daysAgo: 1, label: t.dashboard.quickSetupYesterday },
                      { daysAgo: 7, label: t.dashboard.quickSetupWeekAgo },
                      { daysAgo: 14, label: t.dashboard.quickSetupTwoWeeksAgo },
                    ].map((opt) => (
                      <ScalePressable
                        key={opt.daysAgo}
                        onPress={() => void handleQuickStartPeriod(opt.daysAgo)}
                        disabled={quickSetupBusy !== null}
                        style={[
                          styles.setupChip,
                          {
                            backgroundColor: colors.primarySoft,
                            borderColor: colors.primaryBorder,
                          },
                        ]}
                        accessibilityLabel={opt.label}
                      >
                        {quickSetupBusy === opt.daysAgo ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <AppText
                            variant="caption"
                            weight="semibold"
                            bounded
                            color={colors.primaryDark}
                          >
                            {opt.label}
                          </AppText>
                        )}
                      </ScalePressable>
                    ))}
                  </View>
                  <TouchableOpacity
                    onPress={onOpenCalendarForToday}
                    style={styles.calendarLink}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="calendar-outline" size={15} color={colors.primary} />
                    <AppText variant="caption" weight="semibold" color={colors.primary}>
                      {t.dashboard.quickSetupCalendar}
                    </AppText>
                  </TouchableOpacity>
                </FadeInView>
              ) : null}

              {toast ? (
                <FadeInView
                  duration={200}
                  distance={4}
                  style={[styles.toastPill, { backgroundColor: colors.successSoft }]}
                >
                  <Ionicons name="checkmark-circle" size={15} color={colors.success} />
                  <AppText variant="caption" weight="semibold" color={colors.success}>
                    {toast}
                  </AppText>
                </FadeInView>
              ) : null}

              {/* 6. Daily Insights Horizontal Carousel */}
              <FadeInView delay={100} style={styles.section}>
                <SectionHeader title={t.dashboard.dailyInsightsTitle} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.insightScroll}
                >
                  <InsightCard
                    width={256}
                    tone={dashboard.current_phase === 'menstrual' ? 'rose' : 'teal'}
                    icon={
                      dashboard.current_phase === 'menstrual' ||
                      dashboard.current_phase === 'luteal'
                        ? 'heart-outline'
                        : 'leaf-outline'
                    }
                    title={t.dashboard.phaseTipTitle}
                    body={moodCareText ?? getDailyCareNote(dashboard.current_phase, todayIso, lang)}
                  />
                  <InsightCard
                    width={236}
                    tone="lavender"
                    icon="sparkles-outline"
                    title={t.phases[dashboard.current_phase]}
                    body={t.phaseTips[dashboard.current_phase]}
                    onPress={() => setSheetDate(todayIso)}
                  />
                </ScrollView>
              </FadeInView>

              {/* Quick 1-Tap Flow Strip */}
              <FadeInView delay={125} style={styles.section}>
                <SectionHeader
                  title={t.dashboard.quickLogTitle}
                  action={
                    <TouchableOpacity onPress={() => setSheetDate(todayIso)} hitSlop={8}>
                      <AppText variant="caption" weight="semibold" color={colors.primary}>
                        {t.dashboard.addSymptomsCta}
                      </AppText>
                    </TouchableOpacity>
                  }
                />
                <View style={styles.chipWrap}>
                  {QUICK_FLOWS.map((level) => (
                    <SymptomChip
                      key={level}
                      label={t.flow[level]}
                      selected={todayFlow === level}
                      disabled={savingFlow !== null}
                      onPress={() => void handleQuickFlow(level)}
                    />
                  ))}
                </View>
              </FadeInView>

              {/* Comfort Button & Coupons for Win */}
              <FadeInView delay={135} style={styles.section}>
                <SectionHeader
                  title={lang === 'my' ? 'Kaung ကို ခေါ်မည်' : 'Call Kaung'}
                  action={
                    <TouchableOpacity
                      onPress={() => {
                        hapticSelection();
                        setShowCoupons(true);
                      }}
                      hitSlop={8}
                    >
                      <AppText variant="caption" weight="semibold" color={colors.primary}>
                        {lang === 'my' ? 'Coupons ကြည့်ရန်' : 'Coupons'}
                      </AppText>
                    </TouchableOpacity>
                  }
                />
                <View style={styles.chipWrap}>
                  {COMFORT_OPTIONS.map((opt) => (
                    <SymptomChip
                      key={opt.type}
                      icon={opt.icon}
                      label={lang === 'my' ? opt.my : opt.en}
                      selected={sendingComfort === opt.type}
                      disabled={sendingComfort !== null}
                      onPress={() => void handleComfortTap(opt.type, opt.my)}
                    />
                  ))}
                </View>
              </FadeInView>

              {/* 7. Recent Symptom Summary (Past 7 Days) */}
              <FadeInView delay={150} style={styles.section}>
                <SectionHeader title={t.dashboard.recentSymptomsTitle} />
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  {recentSymptomSummary.length === 0 ? (
                    <AppText variant="caption" color={colors.textMuted}>
                      {t.dashboard.recentSymptomsEmpty}
                    </AppText>
                  ) : (
                    <View style={styles.chipWrap}>
                      {recentSymptomSummary.map(([key, count]) => {
                        const label =
                          t.symptoms[key as keyof typeof t.symptoms] ?? key.replace(/_/g, ' ');
                        return (
                          <View
                            key={key}
                            style={[styles.summaryTag, { backgroundColor: colors.lavenderSoft }]}
                          >
                            <AppText variant="caption" weight="semibold" color={colors.lavender}>
                              {label}
                            </AppText>
                            <AppText variant="micro" numeric bounded color={colors.textSecondary}>
                              x{count}
                            </AppText>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              </FadeInView>

              {/* 8. Helpful Cycle Information Cards */}
              {!dashboard.predictions.is_paused ? (
                <FadeInView delay={175} style={styles.section}>
                  <SectionHeader
                    title={t.dashboard.cycleInfoTitle}
                    action={
                      <View
                        style={[styles.confidenceBadge, { backgroundColor: colors.lavenderSoft }]}
                      >
                        <AppText variant="micro" bounded color={colors.lavender}>
                          {t.dashboard.confidence}:{' '}
                          {t.confidence[dashboard.predictions.confidence_level]}
                        </AppText>
                      </View>
                    }
                  />
                  <View style={styles.infoGrid}>
                    <View
                      style={[
                        styles.infoTile,
                        getElevation('card', isDark),
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Ionicons name="water-outline" size={16} color={colors.primary} />
                      <AppText variant="caption" color={colors.textMuted}>
                        {t.dashboard.nextPeriod}
                      </AppText>
                      <AppText variant="subheading" weight="bold">
                        {formatShortDate(dashboard.predictions.next_period_start, lang)}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.infoTile,
                        getElevation('card', isDark),
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Ionicons name="sparkles-outline" size={16} color={colors.ovulation} />
                      <AppText variant="caption" color={colors.textMuted}>
                        {t.dashboard.ovulation}
                      </AppText>
                      <AppText variant="subheading" weight="bold">
                        {formatShortDate(dashboard.predictions.ovulation_date, lang)}
                      </AppText>
                    </View>
                  </View>

                  <View style={styles.infoGrid}>
                    <View
                      style={[
                        styles.infoTile,
                        getElevation('card', isDark),
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Ionicons name="leaf-outline" size={16} color={colors.fertile} />
                      <AppText variant="caption" color={colors.textMuted}>
                        {t.dashboard.fertileWindow}
                      </AppText>
                      <AppText variant="caption" weight="bold" color={colors.text}>
                        {formatDateRange(
                          dashboard.predictions.fertile_start,
                          dashboard.predictions.fertile_end,
                          lang,
                        )}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.infoTile,
                        getElevation('card', isDark),
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Ionicons name="repeat-outline" size={16} color={colors.lavender} />
                      <AppText variant="caption" color={colors.textMuted}>
                        {t.dashboard.predictedCycle}
                      </AppText>
                      <View style={styles.inlineMetric}>
                        <AppText variant="subheading" numeric weight="bold">
                          {dashboard.predictions.predicted_cycle_len ?? '--'}
                        </AppText>
                        {dashboard.predictions.predicted_cycle_len ? (
                          <AppText variant="caption" color={colors.textSecondary}>
                            {t.dashboard.daysUnit}
                          </AppText>
                        ) : null}
                      </View>
                    </View>
                  </View>
                </FadeInView>
              ) : null}

              {/* Quiet Statistical Estimate Notice */}
              <FadeInView delay={200} style={styles.disclaimerRow}>
                <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} />
                <View style={styles.flex1}>
                  <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
                    {t.dashboard.disclaimerTitle}
                  </AppText>
                  <AppText variant="caption" color={colors.textMuted}>
                    {t.dashboard.disclaimerBody}
                  </AppText>
                </View>
              </FadeInView>
            </>
          ) : null}
        </View>
      </ScrollView>

      <DayLogSheet
        visible={sheetDate !== null}
        dateIso={sheetDate}
        existingLog={sheetDate ? (recentLogs[sheetDate] ?? null) : null}
        baselinePeriodLen={profile?.baseline_period_len ?? 5}
        onClose={() => setSheetDate(null)}
        onSaved={(nextDash, savedLog) => {
          setDashboard(nextDash);
          if (sheetDate) {
            setRecentLogs((prev) => {
              const next = { ...prev };
              if (savedLog) next[sheetDate] = savedLog;
              else delete next[sheetDate];
              return next;
            });
          }
          showToast(t.dashboard.quickLogSaved);
          onDataMutated();
        }}
      />
      <CouponsModal visible={showCoupons} onClose={() => setShowCoupons(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 118 },
  innerColumn: { width: '100%', maxWidth: MAX_WEB_WIDTH, alignSelf: 'center', gap: 16 },
  flex1: { flex: 1 },
  fertileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  ctaRow: { flexDirection: 'row', gap: 10 },
  card: { borderRadius: RADIUS.lg, borderWidth: 1, padding: 15, gap: 10 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  setupChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  calendarLink: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  section: { gap: 10 },
  insightScroll: { gap: 12, paddingRight: 8 },
  summaryTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  confidenceBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill },
  infoGrid: { flexDirection: 'row', gap: 10 },
  infoTile: { flex: 1, borderRadius: RADIUS.lg, borderWidth: 1, padding: 14, gap: 5 },
  inlineMetric: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  disclaimerRow: { flexDirection: 'row', gap: 10, paddingTop: 2, paddingHorizontal: 2 },
  errorCard: {
    borderRadius: RADIUS.md,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  retryBtn: { minHeight: 36, paddingHorizontal: 12, borderRadius: RADIUS.xs, justifyContent: 'center' },
});
