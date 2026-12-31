import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText } from '../components/AppText';
import { CycleRing } from '../components/CycleRing';
import { LanguageToggle } from '../components/LanguageToggle';
import { FadeInView, ScalePressable } from '../components/Motion';
import { DashboardSkeleton } from '../components/Skeleton';
import {
  getDailyCareNote,
  getPersonalizedGreeting,
  GIFT_RECIPIENT_NAME,
} from '../config/gift';
import { useI18n } from '../i18n';
import { getTodayLocalIso, trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSelection, hapticSuccess } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { MAX_WEB_WIDTH, RADIUS } from '../theme/tokens';
import type { DashboardState, FlowLevel, Profile } from '../types/api';
import {
  addCalendarDays,
  formatDateRange,
  formatFullDate,
  formatShortDate,
} from '../utils/dates';

const QUICK_FLOWS: FlowLevel[] = ['none', 'spotting', 'light', 'medium', 'heavy'];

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
  const { colors } = useTheme();
  const [dashboard, setDashboard] = useState<DashboardState | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [todayFlow, setTodayFlow] = useState<FlowLevel>('none');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingFlow, setSavingFlow] = useState<FlowLevel | null>(null);
  const [quickSetupBusy, setQuickSetupBusy] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (isPullRefresh = false) => {
      if (isPullRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const today = getTodayLocalIso();
        const [dash, logsRes, profRes] = await Promise.all([
          trackerApi.getDashboard(today),
          trackerApi.listLogs(today, today),
          trackerApi.getProfile().catch(() => null),
        ]);
        setDashboard(dash);
        setTodayFlow(logsRes.logs[0]?.flow_level ?? 'none');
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

  const handleQuickFlow = async (flow: FlowLevel) => {
    hapticSelection();
    setSavingFlow(flow);
    setToast(null);
    setError(null);
    try {
      const today = getTodayLocalIso();
      // Single round-trip PATCH preserves existing symptoms, mood, BBT, LH, and encrypted notes
      const res = await trackerApi.patchLog(today, {
        flow_level: flow,
        reference_date: today,
      });

      setTodayFlow(flow);
      setDashboard(res.dashboard);
      hapticSuccess();
      setToast(t.dashboard.quickLogSaved);
      onDataMutated();
      setTimeout(() => setToast(null), 2600);
    } catch (err) {
      hapticError();
      setError(err instanceof Error ? err.message : t.common.error);
    } finally {
      setSavingFlow(null);
    }
  };

  /**
   * 1-Tap Quick Setup for brand-new users: logs a baseline period starting `daysAgo`
   * so the Cycle Ring and forecasts immediately come alive.
   */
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
        if (d === today) setTodayFlow(level);
      }

      if (latestDash) setDashboard(latestDash);
      hapticSuccess();
      setToast(t.dashboard.quickLogSaved);
      onDataMutated();
      setTimeout(() => setToast(null), 2600);
    } catch (err) {
      hapticError();
      setError(err instanceof Error ? err.message : t.common.error);
    } finally {
      setQuickSetupBusy(null);
    }
  };

  if (loading && !dashboard) {
    return <DashboardSkeleton />;
  }

  const todayIso = dashboard?.date ?? getTodayLocalIso();
  const displayName = profile?.display_name?.trim() || GIFT_RECIPIENT_NAME;
  const isMenstrualToday =
    todayFlow === 'light' || todayFlow === 'medium' || todayFlow === 'heavy';
  const showQuickSetup = dashboard?.current_phase === 'uninitialized';
  const careNoteIcon: keyof typeof Ionicons.glyphMap =
    dashboard?.current_phase === 'menstrual' || dashboard?.current_phase === 'luteal'
      ? 'heart-outline'
      : 'leaf-outline';
  const careNoteIconColor =
    dashboard?.current_phase === 'menstrual' || dashboard?.current_phase === 'luteal'
      ? colors.primary
      : colors.ovulatory;

  return (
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
        {/* Personal Header */}
        <FadeInView delay={0} distance={8} style={styles.header}>
          <TouchableOpacity
            onPress={onOpenProfile}
            activeOpacity={0.75}
            style={styles.headerIdentity}
            accessibilityRole="button"
            accessibilityLabel={t.tabs.profile}
          >
            <View style={[styles.miniAvatar, { backgroundColor: colors.primarySoft }]}>
              <AppText variant="caption" weight="bold" bounded color={colors.primary}>
                {displayName.charAt(0).toUpperCase()}
              </AppText>
            </View>
            <View style={styles.flex1}>
              <AppText variant="heading" weight="bold" numberOfLines={1}>
                {getPersonalizedGreeting(lang, profile?.display_name)}
              </AppText>
              <AppText variant="caption" color={colors.textMuted}>
                {formatFullDate(todayIso, lang)}
              </AppText>
            </View>
          </TouchableOpacity>
          <LanguageToggle />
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
            >
              <AppText variant="micro" bounded color={colors.onPrimary}>
                {t.common.retry}
              </AppText>
            </ScalePressable>
          </FadeInView>
        ) : null}

        {dashboard ? (
          <>
            {/* Hero Cycle Ring */}
            <FadeInView delay={40} style={styles.heroStage}>
              <CycleRing dashboard={dashboard} />

              {dashboard.in_fertile_window && !dashboard.predictions.is_paused ? (
                <View style={[styles.fertileBanner, { backgroundColor: colors.ovulatorySoft }]}>
                  <Ionicons name="sparkles-outline" size={14} color={colors.ovulatory} />
                  <AppText variant="caption" weight="semibold" bounded color={colors.ovulatory}>
                    {t.dashboard.inFertileNow}
                  </AppText>
                </View>
              ) : null}

              {/* Clear Primary Action CTA right under the Cycle Ring */}
              {!showQuickSetup ? (
                <View style={styles.heroCtaWrap}>
                  <ScalePressable
                    onPress={() =>
                      isMenstrualToday
                        ? onOpenCalendarForToday()
                        : void handleQuickFlow('medium')
                    }
                    disabled={savingFlow !== null}
                    style={[
                      styles.heroCtaBtn,
                      {
                        backgroundColor: isMenstrualToday ? colors.surface : colors.primary,
                        borderColor: isMenstrualToday ? colors.border : colors.primary,
                      },
                    ]}
                    accessibilityLabel={
                      isMenstrualToday ? t.dashboard.primaryCtaEdit : t.dashboard.primaryCtaStart
                    }
                  >
                    <Ionicons
                      name={isMenstrualToday ? 'create-outline' : 'water-outline'}
                      size={17}
                      color={isMenstrualToday ? colors.text : colors.onPrimary}
                    />
                    <AppText
                      variant="subheading"
                      weight="semibold"
                      bounded
                      color={isMenstrualToday ? colors.text : colors.onPrimary}
                    >
                      {isMenstrualToday
                        ? t.dashboard.primaryCtaEdit
                        : t.dashboard.primaryCtaStart}
                    </AppText>
                  </ScalePressable>
                </View>
              ) : null}
            </FadeInView>

            {/* First-Run Friendly Quick Setup (when 0 periods logged) */}
            {showQuickSetup ? (
              <FadeInView
                delay={90}
                style={[
                  styles.setupBox,
                  { backgroundColor: colors.surface, borderColor: colors.primaryBorder },
                ]}
              >
                <AppText variant="subheading" weight="bold">
                  {t.dashboard.quickSetupTitle}
                </AppText>
                <AppText variant="caption" color={colors.textSecondary}>
                  {t.dashboard.quickSetupBody}
                </AppText>

                <View style={styles.setupChipGrid}>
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
                        { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
                      ]}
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
                  style={styles.setupCalendarLink}
                  activeOpacity={0.7}
                >
                  <Ionicons name="calendar-outline" size={15} color={colors.primary} />
                  <AppText variant="caption" weight="semibold" color={colors.primary}>
                    {t.dashboard.quickSetupCalendar}
                  </AppText>
                </TouchableOpacity>
              </FadeInView>
            ) : null}

            {/* Daily Care Note for Win */}
            <FadeInView
              delay={110}
              style={[
                styles.tipBox,
                {
                  backgroundColor:
                    dashboard.current_phase === 'menstrual'
                      ? colors.primarySoft
                      : colors.surfaceMuted,
                  borderColor:
                    dashboard.current_phase === 'menstrual'
                      ? colors.primaryBorder
                      : colors.border,
                },
              ]}
            >
              <Ionicons name={careNoteIcon} size={17} color={careNoteIconColor} />
              <View style={styles.flex1}>
                <AppText variant="caption" weight="semibold" color={colors.text}>
                  {t.dashboard.phaseTipTitle}
                </AppText>
                <AppText variant="caption" color={colors.textSecondary}>
                  {getDailyCareNote(dashboard.current_phase, todayIso, lang)}
                </AppText>
              </View>
            </FadeInView>

            {/* Quick Flow Strip */}
            <FadeInView delay={140} style={styles.section}>
              <View style={styles.sectionHeader}>
                <AppText variant="subheading" weight="semibold">
                  {t.dashboard.quickLogTitle}
                </AppText>
                <TouchableOpacity
                  onPress={onOpenCalendarForToday}
                  activeOpacity={0.7}
                  hitSlop={10}
                >
                  <AppText variant="caption" weight="semibold" color={colors.primary}>
                    {t.dashboard.addSymptomsCta} →
                  </AppText>
                </TouchableOpacity>
              </View>

              <View style={styles.flowRow}>
                {QUICK_FLOWS.map((level) => {
                  const selected = todayFlow === level;
                  const isBusy = savingFlow === level;
                  return (
                    <ScalePressable
                      key={level}
                      onPress={() => void handleQuickFlow(level)}
                      disabled={savingFlow !== null}
                      style={[
                        styles.flowChip,
                        {
                          borderColor: selected ? colors.primary : colors.border,
                          backgroundColor: selected ? colors.primary : colors.surface,
                        },
                      ]}
                      accessibilityLabel={t.flow[level]}
                    >
                      {isBusy ? (
                        <ActivityIndicator
                          size="small"
                          color={selected ? colors.onPrimary : colors.primary}
                        />
                      ) : (
                        <AppText
                          variant="caption"
                          weight="semibold"
                          bounded
                          color={selected ? colors.onPrimary : colors.text}
                        >
                          {t.flow[level]}
                        </AppText>
                      )}
                    </ScalePressable>
                  );
                })}
              </View>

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
            </FadeInView>

            {/* Forecast Matrix with Human-Friendly Dates */}
            {!dashboard.predictions.is_paused ? (
              <>
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <FadeInView delay={180} style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <AppText variant="subheading" weight="semibold">
                      {t.dashboard.forecastTitle}
                    </AppText>
                    <View
                      style={[styles.confidenceBadge, { backgroundColor: colors.surfaceMuted }]}
                    >
                      <AppText variant="micro" bounded color={colors.textSecondary}>
                        {t.dashboard.confidence}:{' '}
                        {t.confidence[dashboard.predictions.confidence_level]}
                      </AppText>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.forecastTable,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <View style={[styles.forecastRow, { borderBottomColor: colors.border }]}>
                      <View style={[styles.forecastCell, { borderRightColor: colors.border }]}>
                        <AppText variant="caption" color={colors.textMuted}>
                          {t.dashboard.nextPeriod}
                        </AppText>
                        <AppText variant="subheading" weight="bold">
                          {formatShortDate(dashboard.predictions.next_period_start, lang)}
                        </AppText>
                      </View>
                      <View style={styles.forecastCell}>
                        <AppText variant="caption" color={colors.textMuted}>
                          {t.dashboard.ovulation}
                        </AppText>
                        <AppText variant="subheading" weight="bold">
                          {formatShortDate(dashboard.predictions.ovulation_date, lang)}
                        </AppText>
                      </View>
                    </View>

                    <View style={styles.forecastRowBottom}>
                      <View style={[styles.forecastCell, { borderRightColor: colors.border }]}>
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
                      <View style={styles.forecastCell}>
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
                  </View>
                </FadeInView>
              </>
            ) : null}

            {/* Quiet Medical Statistical Notice */}
            <FadeInView delay={220} style={styles.disclaimerRow}>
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
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 116 },
  innerColumn: {
    width: '100%',
    maxWidth: MAX_WEB_WIDTH,
    alignSelf: 'center',
    gap: 16,
  },
  flex1: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  headerIdentity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  miniAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroStage: {
    alignItems: 'center',
    paddingVertical: 2,
    gap: 10,
  },
  fertileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  heroCtaWrap: {
    marginTop: 2,
  },
  heroCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  setupBox: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  setupChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  setupChip: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  setupCalendarLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: 13,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
  },
  section: {
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  flowRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  flowChip: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  confidenceBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  forecastTable: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  forecastRow: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  forecastRowBottom: {
    flexDirection: 'row',
  },
  forecastCell: {
    flex: 1,
    padding: 14,
    gap: 4,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: 'transparent',
  },
  inlineMetric: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  disclaimerRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 2,
    paddingHorizontal: 2,
  },
  errorCard: {
    borderRadius: RADIUS.md,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  retryBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.xs,
    justifyContent: 'center',
  },
});
