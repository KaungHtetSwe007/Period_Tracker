import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { AppText } from '../components/AppText';
import { EmptyState } from '../components/EmptyState';
import { InsightCard } from '../components/InsightCard';
import { AnimatedBar, FadeInView, ScalePressable } from '../components/Motion';
import { SectionHeader } from '../components/SectionHeader';
import { InsightsSkeleton } from '../components/Skeleton';
import { interpolate, useI18n } from '../i18n';
import { getTodayLocalIso, trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSuccess } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, MAX_WEB_WIDTH, RADIUS } from '../theme/tokens';
import type { Cycle, DashboardState, SymptomInsights } from '../types/api';
import { formatShortDate } from '../utils/dates';

interface Props {
  refreshSignal: number;
  onDataMutated: () => void;
}

export function InsightsScreen({ refreshSignal, onDataMutated }: Props) {
  const { lang, t } = useI18n();
  const { colors, isDark } = useTheme();
  const [insights, setInsights] = useState<SymptomInsights | null>(null);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [dashboard, setDashboard] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(
    async (isPull = false) => {
      if (isPull) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [ins, cyc, dash] = await Promise.all([
          trackerApi.getInsights(12),
          trackerApi.listCycles(),
          trackerApi.getDashboard(getTodayLocalIso()).catch(() => null),
        ]);
        setInsights(ins);
        setCycles(cyc.cycles);
        setDashboard(dash);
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
    void loadData(false);
  }, [loadData, refreshSignal]);

  const handleToggleExclude = async (cycle: Cycle) => {
    hapticConfirm();
    setTogglingId(cycle.id);
    try {
      const res = await trackerApi.setCycleExcluded(cycle.id, !cycle.is_excluded);
      setCycles((prev) => prev.map((c) => (c.id === cycle.id ? res.cycle : c)));
      hapticSuccess();
      onDataMutated();
    } catch (err) {
      hapticError();
      setError(err instanceof Error ? err.message : t.common.error);
    } finally {
      setTogglingId(null);
    }
  };

  // Up to last 8 completed cycles in chronological order for the bar chart
  const chartCycles = useMemo(() => {
    return cycles
      .filter((c): c is Cycle & { cycle_length: number } => c.cycle_length !== null)
      .slice(0, 8)
      .reverse();
  }, [cycles]);

  const maxChartLen = useMemo(() => {
    if (chartCycles.length === 0) return 35;
    return Math.max(35, ...chartCycles.map((c) => c.cycle_length));
  }, [chartCycles]);

  if (loading && !insights) {
    return <InsightsSkeleton />;
  }

  const confidenceLevel = dashboard?.predictions.confidence_level ?? 'low';

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void loadData(true)}
          tintColor={colors.primary}
        />
      }
    >
      <View style={styles.innerColumn}>
        {/* Header */}
        <FadeInView delay={0} distance={6} style={styles.headerRow}>
          <AppText variant="title" style={styles.flex1}>
            {t.insights.title}
          </AppText>
          <View style={[styles.confPill, { backgroundColor: colors.lavenderSoft }]}>
            <AppText variant="micro" bounded color={colors.lavender}>
              {t.insights.predictionConfidence}: {t.confidence[confidenceLevel]}
            </AppText>
          </View>
        </FadeInView>

        {error ? (
          <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft }]}>
            <AppText variant="caption" color={colors.danger}>
              {error}
            </AppText>
          </View>
        ) : null}

        {/* KPI Cards */}
        {insights ? (
          <FadeInView delay={40} style={styles.kpiGrid}>
            <View
              style={[
                styles.kpiCard,
                getElevation('card', isDark),
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Ionicons name="repeat-outline" size={16} color={colors.primary} />
              <AppText variant="title" numeric weight="bold">
                {insights.summary.avg_cycle_length ?? '--'}
                {insights.summary.avg_cycle_length ? 'd' : ''}
              </AppText>
              <AppText variant="micro" bounded color={colors.textMuted}>
                {t.insights.avgCycle}
              </AppText>
            </View>

            <View
              style={[
                styles.kpiCard,
                getElevation('card', isDark),
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Ionicons name="water-outline" size={16} color={colors.primary} />
              <AppText variant="title" numeric weight="bold">
                {insights.summary.avg_period_length ?? '--'}
                {insights.summary.avg_period_length ? 'd' : ''}
              </AppText>
              <AppText variant="micro" bounded color={colors.textMuted}>
                {t.insights.avgPeriod}
              </AppText>
            </View>

            <View
              style={[
                styles.kpiCard,
                getElevation('card', isDark),
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Ionicons name="analytics-outline" size={16} color={colors.fertile} />
              <AppText variant="title" numeric weight="bold">
                {insights.summary.cycles_analyzed}
              </AppText>
              <AppText variant="micro" bounded color={colors.textMuted}>
                {t.insights.analyzed}
              </AppText>
            </View>
          </FadeInView>
        ) : null}

        {/* Real-Data Cycle Length Visualization */}
        {chartCycles.length > 0 ? (
          <FadeInView delay={75} style={styles.section}>
            <SectionHeader title={t.insights.cycleChartTitle} />
            <View
              style={[
                styles.chartCard,
                getElevation('card', isDark),
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.chartBarsRow}>
                {chartCycles.map((c) => {
                  const pct = Math.max(18, Math.round((c.cycle_length / maxChartLen) * 100));
                  const barColor = c.is_excluded
                    ? colors.borderStrong
                    : c.is_outlier
                      ? colors.warning
                      : colors.primary;
                  return (
                    <View key={c.id} style={styles.chartCol}>
                      <AppText variant="micro" numeric bounded color={colors.textSecondary}>
                        {c.cycle_length}d
                      </AppText>
                      <View style={[styles.barTrack, { backgroundColor: colors.surfaceMuted }]}>
                        <View
                          style={[
                            styles.barFill,
                            { height: `${pct}%`, backgroundColor: barColor },
                          ]}
                        />
                      </View>
                      <AppText variant="micro" bounded color={colors.textMuted} numberOfLines={1}>
                        {formatShortDate(c.start_date, lang)}
                      </AppText>
                    </View>
                  );
                })}
              </View>
            </View>
          </FadeInView>
        ) : null}

        {/* Symptom Trends by Phase */}
        <FadeInView delay={110} style={styles.section}>
          <SectionHeader title={t.insights.symptomsByPhase} />
          {!insights || insights.symptoms_by_phase.length === 0 ? (
            <EmptyState
              icon="pulse-outline"
              title={t.insights.symptomsByPhase}
              body={t.insights.emptyInsights}
            />
          ) : (
            <View
              style={[
                styles.groupedCard,
                getElevation('card', isDark),
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {insights.symptoms_by_phase.slice(0, 8).map((row, idx) => {
                const symLabel =
                  t.symptoms[row.symptom as keyof typeof t.symptoms] ?? row.symptom;
                const phaseLabel =
                  t.phases[row.phase as keyof typeof t.phases] ?? row.phase;
                return (
                  <View
                    key={`${row.phase}-${row.symptom}-${idx}`}
                    style={[
                      styles.barRow,
                      idx > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.barHeader}>
                      <AppText variant="body" weight="semibold">
                        {symLabel}{' '}
                        <AppText variant="caption" color={colors.textMuted}>
                          ({phaseLabel})
                        </AppText>
                      </AppText>
                      <AppText variant="caption" numeric weight="semibold" color={colors.primary}>
                        {interpolate(t.insights.pctOfCycles, { pct: row.pct_of_cycles })}
                      </AppText>
                    </View>
                    <AnimatedBar
                      percentage={row.pct_of_cycles}
                      color={colors.primary}
                      trackColor={colors.surfaceMuted}
                      delay={idx * 45}
                    />
                  </View>
                );
              })}
            </View>
          )}
        </FadeInView>

        {/* Top Symptoms by Cycle Day */}
        {insights && insights.symptoms_by_cycle_day.length > 0 ? (
          <FadeInView delay={140} style={styles.section}>
            <SectionHeader title={t.insights.symptomsByDay} />
            <View style={styles.dayGrid}>
              {insights.symptoms_by_cycle_day.slice(0, 6).map((row, idx) => {
                const symLabel =
                  t.symptoms[row.symptom as keyof typeof t.symptoms] ?? row.symptom;
                return (
                  <View
                    key={`${row.cycle_day}-${row.symptom}-${idx}`}
                    style={[
                      styles.dayTile,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <AppText variant="micro" bounded color={colors.lavender}>
                      {interpolate(t.insights.dayLabel, { day: row.cycle_day })}
                    </AppText>
                    <AppText variant="caption" weight="bold">
                      {symLabel}
                    </AppText>
                    <AppText variant="micro" numeric color={colors.textMuted}>
                      {interpolate(t.insights.pctOfCycles, { pct: row.pct_of_cycles })}
                    </AppText>
                  </View>
                );
              })}
            </View>
          </FadeInView>
        ) : null}

        {/* Cycle History with Exclude Toggle */}
        <FadeInView delay={170} style={styles.section}>
          <SectionHeader title={t.insights.cycleHistory} />
          {cycles.length === 0 ? (
            <EmptyState
              icon="calendar-outline"
              title={t.insights.cycleHistory}
              body={t.insights.emptyCycles}
            />
          ) : (
            <View
              style={[
                styles.groupedCard,
                getElevation('card', isDark),
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {cycles.map((cycle, idx) => (
                <View
                  key={cycle.id}
                  style={[
                    styles.cycleRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.flex1}>
                    <View style={styles.cycleMetaRow}>
                      <AppText variant="body" weight="bold">
                        {formatShortDate(cycle.start_date, lang)}
                      </AppText>
                      {cycle.is_outlier ? (
                        <View style={[styles.badge, { backgroundColor: colors.warningSoft }]}>
                          <AppText variant="micro" bounded color={colors.warning}>
                            {t.insights.outlierBadge}
                          </AppText>
                        </View>
                      ) : null}
                      {cycle.is_excluded ? (
                        <View style={[styles.badge, { backgroundColor: colors.surfaceMuted }]}>
                          <AppText variant="micro" bounded color={colors.textMuted}>
                            {t.insights.excludedBadge}
                          </AppText>
                        </View>
                      ) : null}
                    </View>
                    <AppText variant="caption" color={colors.textSecondary}>
                      {cycle.cycle_length !== null
                        ? `${cycle.cycle_length} ${t.dashboard.daysUnit} · ${t.calendar.legendFlow} ${cycle.period_length}d`
                        : `${t.insights.inProgress} · ${t.calendar.legendFlow} ${cycle.period_length}d`}
                    </AppText>
                    {cycle.detected_ovulation_date ? (
                      <AppText variant="micro" color={colors.fertile}>
                        {interpolate(t.insights.ovulationDetected, {
                          date: formatShortDate(cycle.detected_ovulation_date, lang),
                        })}
                      </AppText>
                    ) : null}
                  </View>

                  <ScalePressable
                    onPress={() => void handleToggleExclude(cycle)}
                    disabled={togglingId === cycle.id}
                    style={[
                      styles.toggleBtn,
                      {
                        borderColor: cycle.is_excluded ? colors.primary : colors.border,
                        backgroundColor: cycle.is_excluded ? colors.primarySoft : colors.surfaceMuted,
                      },
                    ]}
                    accessibilityLabel={
                      cycle.is_excluded ? t.insights.includeBtn : t.insights.excludeBtn
                    }
                  >
                    {togglingId === cycle.id ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <AppText
                        variant="micro"
                        bounded
                        color={cycle.is_excluded ? colors.primaryDark : colors.textSecondary}
                      >
                        {cycle.is_excluded ? t.insights.includeBtn : t.insights.excludeBtn}
                      </AppText>
                    )}
                  </ScalePressable>
                </View>
              ))}
            </View>
          )}
        </FadeInView>

        {/* Educational Insight Cards (clearly labeled as estimates, non-diagnostic) */}
        <FadeInView delay={200} style={styles.section}>
          <SectionHeader title={t.insights.learnTitle} />
          <InsightCard
            tone="lavender"
            icon="book-outline"
            title={t.insights.learnFollicularTitle}
            body={t.insights.learnFollicularBody}
          />
          <InsightCard
            tone="teal"
            icon="shield-checkmark-outline"
            title={t.insights.learnFertileTitle}
            body={t.insights.learnFertileBody}
            badge={t.insights.estimateBadge}
          />
        </FadeInView>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 118 },
  innerColumn: { width: '100%', maxWidth: MAX_WEB_WIDTH, alignSelf: 'center', gap: 16 },
  flex1: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  confPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: RADIUS.pill },
  errorBox: { borderRadius: RADIUS.md, padding: 12 },
  kpiGrid: { flexDirection: 'row', gap: 10 },
  kpiCard: {
    flex: 1,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 4,
  },
  section: { gap: 10 },
  chartCard: { borderRadius: RADIUS.lg, borderWidth: 1, padding: 16 },
  chartBarsRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 148 },
  chartCol: { flex: 1, alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' },
  barTrack: {
    width: '72%',
    maxWidth: 28,
    height: 96,
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  barFill: { width: '100%', borderRadius: RADIUS.pill },
  groupedCard: { borderRadius: RADIUS.lg, borderWidth: 1, overflow: 'hidden' },
  barRow: { padding: 14, gap: 8 },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dayTile: { width: '48%', borderRadius: RADIUS.md, borderWidth: 1, padding: 12, gap: 3 },
  cycleRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  cycleMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADIUS.pill },
  toggleBtn: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
});
