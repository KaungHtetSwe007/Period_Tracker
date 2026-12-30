import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { AppText } from '../components/AppText';
import { AnimatedBar, FadeInView, ScalePressable } from '../components/Motion';
import { InsightsSkeleton } from '../components/Skeleton';
import { interpolate, useI18n } from '../i18n';
import { trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSuccess } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { MAX_WEB_WIDTH, RADIUS } from '../theme/tokens';
import type { Cycle, SymptomInsights } from '../types/api';
import { formatShortDate } from '../utils/dates';

interface Props {
  refreshSignal: number;
  onDataMutated: () => void;
}

export function InsightsScreen({ refreshSignal, onDataMutated }: Props) {
  const { lang, t } = useI18n();
  const { colors } = useTheme();
  const [insights, setInsights] = useState<SymptomInsights | null>(null);
  const [cycles, setCycles] = useState<Cycle[]>([]);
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
        const [ins, cycRes] = await Promise.all([
          trackerApi.getInsights(12),
          trackerApi.listCycles(),
        ]);
        setInsights(ins);
        setCycles(cycRes.cycles);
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
    setError(null);
    try {
      const res = await trackerApi.setCycleExcluded(cycle.id, !cycle.is_excluded);
      setCycles((prev) => prev.map((c) => (c.id === cycle.id ? res.cycle : c)));
      onDataMutated();
      const refreshedInsights = await trackerApi.getInsights(12);
      setInsights(refreshedInsights);
      hapticSuccess();
    } catch (err) {
      hapticError();
      setError(err instanceof Error ? err.message : t.common.error);
    } finally {
      setTogglingId(null);
    }
  };

  const formatSymptom = (sym: string): string => {
    const dict = t.symptoms as Record<string, string>;
    return dict[sym] ?? sym;
  };

  const formatPhase = (phase: string): string => {
    const dict = t.phases as Record<string, string>;
    return dict[phase] ?? phase;
  };

  if (loading && !insights) {
    return <InsightsSkeleton />;
  }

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
        <FadeInView delay={0} distance={8}>
          <AppText variant="title">{t.insights.title}</AppText>
        </FadeInView>

        {error ? (
          <View style={[styles.errorCard, { backgroundColor: colors.dangerSoft }]}>
            <AppText variant="caption" color={colors.danger}>
              {error}
            </AppText>
          </View>
        ) : null}

        {/* Minimalist Unified KPI Strip (no 4-card stack clutter) */}
        {insights ? (
          <FadeInView
            delay={50}
            style={[
              styles.kpiStrip,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={[styles.kpiCell, { borderRightColor: colors.border }]}>
              <AppText variant="heading" numeric weight="bold">
                {insights.summary.avg_cycle_length !== null
                  ? `${insights.summary.avg_cycle_length}d`
                  : '--'}
              </AppText>
              <AppText variant="micro" bounded color={colors.textMuted} numberOfLines={1}>
                {t.insights.avgCycle}
              </AppText>
            </View>
            <View style={[styles.kpiCell, { borderRightColor: colors.border }]}>
              <AppText variant="heading" numeric weight="bold">
                {insights.summary.avg_period_length !== null
                  ? `${insights.summary.avg_period_length}d`
                  : '--'}
              </AppText>
              <AppText variant="micro" bounded color={colors.textMuted} numberOfLines={1}>
                {t.insights.avgPeriod}
              </AppText>
            </View>
            <View style={[styles.kpiCell, { borderRightColor: colors.border }]}>
              <AppText variant="heading" numeric weight="bold">
                {insights.summary.cycles_analyzed}
              </AppText>
              <AppText variant="micro" bounded color={colors.textMuted} numberOfLines={1}>
                {t.insights.analyzed}
              </AppText>
            </View>
            <View style={styles.kpiCellLast}>
              <AppText variant="heading" numeric weight="bold">
                {insights.summary.intermenstrual_bleeding_days}
              </AppText>
              <AppText variant="micro" bounded color={colors.textMuted} numberOfLines={1}>
                {t.insights.intermenstrual}
              </AppText>
            </View>
          </FadeInView>
        ) : null}

        {/* Recurring Symptoms by Phase (100% UI-thread scaleX bars) */}
        <FadeInView delay={100} style={styles.section}>
          <AppText variant="subheading" weight="semibold">
            {t.insights.symptomsByPhase}
          </AppText>
          {!insights || insights.symptoms_by_phase.length === 0 ? (
            <AppText variant="caption" color={colors.textSecondary}>
              {t.insights.emptyInsights}
            </AppText>
          ) : (
            <View style={styles.listGap}>
              {insights.symptoms_by_phase.slice(0, 8).map((row, idx) => (
                <View key={`${row.phase}-${row.symptom}-${idx}`} style={styles.barItem}>
                  <View style={styles.barHeader}>
                    <AppText variant="caption" weight="semibold" numberOfLines={1}>
                      {formatSymptom(row.symptom)}{' '}
                      <AppText variant="caption" color={colors.textMuted}>
                        · {formatPhase(row.phase)}
                      </AppText>
                    </AppText>
                    <AppText variant="micro" bounded color={colors.textSecondary}>
                      {interpolate(t.insights.pctOfCycles, { pct: row.pct_of_cycles })}
                    </AppText>
                  </View>
                  <AnimatedBar
                    percentage={Number(row.pct_of_cycles)}
                    color={colors.primary}
                    trackColor={colors.surfaceMuted}
                    delay={idx * 60}
                  />
                </View>
              ))}
            </View>
          )}
        </FadeInView>

        {/* Top Symptoms by Cycle Day */}
        {insights && insights.symptoms_by_cycle_day.length > 0 ? (
          <>
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <FadeInView delay={150} style={styles.section}>
              <AppText variant="subheading" weight="semibold">
                {t.insights.symptomsByDay}
              </AppText>
              <View
                style={[
                  styles.groupedSurface,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {insights.symptoms_by_cycle_day.slice(0, 8).map((row, idx) => (
                  <View
                    key={`${row.cycle_day}-${row.symptom}-${idx}`}
                    style={[
                      styles.daySymptomRow,
                      idx > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.border,
                      },
                    ]}
                  >
                    <View style={[styles.dayBadge, { backgroundColor: colors.primarySoft }]}>
                      <AppText variant="micro" bounded color={colors.primaryDark}>
                        {interpolate(t.insights.dayLabel, { day: row.cycle_day })}
                      </AppText>
                    </View>
                    <AppText variant="body" weight="medium" style={styles.flex1} numberOfLines={1}>
                      {formatSymptom(row.symptom)}
                    </AppText>
                    <AppText variant="micro" bounded color={colors.textSecondary}>
                      {interpolate(t.insights.pctOfCycles, { pct: row.pct_of_cycles })}
                    </AppText>
                  </View>
                ))}
              </View>
            </FadeInView>
          </>
        ) : null}

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        {/* Inset-Grouped Cycle History */}
        <FadeInView delay={190} style={styles.section}>
          <AppText variant="subheading" weight="semibold">
            {t.insights.cycleHistory}
          </AppText>
          {cycles.length === 0 ? (
            <AppText variant="caption" color={colors.textSecondary}>
              {t.insights.emptyCycles}
            </AppText>
          ) : (
            <View
              style={[
                styles.groupedSurface,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {cycles.map((cycle, idx) => {
                const busy = togglingId === cycle.id;
                return (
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
                    <View style={styles.cycleInfo}>
                      <View style={styles.cycleTitleLine}>
                        <AppText variant="subheading" weight="bold">
                          {formatShortDate(cycle.start_date, lang)}
                        </AppText>
                        {cycle.is_outlier ? (
                          <View style={[styles.pillBadge, { backgroundColor: colors.warningSoft }]}>
                            <AppText variant="micro" bounded color={colors.warning}>
                              {t.insights.outlierBadge}
                            </AppText>
                          </View>
                        ) : null}
                        {cycle.is_excluded ? (
                          <View style={[styles.pillBadge, { backgroundColor: colors.pausedSoft }]}>
                            <AppText variant="micro" bounded color={colors.paused}>
                              {t.insights.excludedBadge}
                            </AppText>
                          </View>
                        ) : null}
                      </View>

                      <AppText variant="caption" color={colors.textSecondary}>
                        {cycle.cycle_length !== null
                          ? `${cycle.cycle_length} ${t.dashboard.daysUnit}`
                          : t.insights.inProgress}{' '}
                        · {t.calendar.legendFlow}: {cycle.period_length} {t.dashboard.daysUnit}
                      </AppText>

                      {cycle.detected_ovulation_date ? (
                        <View style={styles.ovuRow}>
                          <Ionicons name="sparkles-outline" size={12} color={colors.ovulatory} />
                          <AppText variant="micro" bounded color={colors.ovulatory}>
                            {interpolate(t.insights.ovulationDetected, {
                              date: formatShortDate(cycle.detected_ovulation_date, lang),
                            })}
                          </AppText>
                        </View>
                      ) : null}
                    </View>

                    <ScalePressable
                      hitSlop={6}
                      style={[
                        styles.excludeBtn,
                        {
                          borderColor: cycle.is_excluded ? colors.primaryBorder : colors.border,
                          backgroundColor: cycle.is_excluded
                            ? colors.primarySoft
                            : colors.surfaceSubtle,
                        },
                      ]}
                      onPress={() => void handleToggleExclude(cycle)}
                      disabled={busy}
                      accessibilityLabel={
                        cycle.is_excluded ? t.insights.includeBtn : t.insights.excludeBtn
                      }
                    >
                      {busy ? (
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
                );
              })}
            </View>
          )}
        </FadeInView>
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
    gap: 18,
  },
  flex1: { flex: 1 },
  errorCard: { borderRadius: RADIUS.md, padding: 12 },
  kpiStrip: {
    flexDirection: 'row',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingVertical: 14,
  },
  kpiCell: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 4,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  kpiCellLast: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 4,
  },
  section: { gap: 12 },
  listGap: { gap: 12 },
  divider: { height: StyleSheet.hairlineWidth, width: '100%' },
  barItem: { gap: 7 },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  groupedSurface: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  daySymptomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    minHeight: 46,
    paddingVertical: 10,
  },
  dayBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  cycleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 10,
  },
  cycleInfo: { flex: 1, gap: 3 },
  cycleTitleLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  pillBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  ovuRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  excludeBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
});
