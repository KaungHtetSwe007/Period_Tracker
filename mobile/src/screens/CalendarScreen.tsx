import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText } from '../components/AppText';
import { CycleCalendarLegend } from '../components/CycleCalendarLegend';
import { DayLogSheet } from '../components/DayLogSheet';
import { FadeInView, ScalePressable, useReducedMotion } from '../components/Motion';
import { PrimaryActionButton } from '../components/PrimaryActionButton';
import { useI18n } from '../i18n';
import { getTodayLocalIso, trackerApi } from '../services/api';
import { hapticSelection } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, MAX_WEB_WIDTH, RADIUS, type ColorTokens } from '../theme/tokens';
import type { Cycle, DailyLog, DashboardState, Profile } from '../types/api';
import { formatFullDate, formatMonthHeading } from '../utils/dates';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getMonthBounds(year: number, month0: number) {
  const firstDow = new Date(year, month0, 1).getDay();
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const from = `${year}-${pad2(month0 + 1)}-01`;
  const to = `${year}-${pad2(month0 + 1)}-${pad2(daysInMonth)}`;
  return { firstDow, daysInMonth, from, to };
}

interface DayCellProps {
  isoDate: string;
  dayNum: number;
  isSelected: boolean;
  isToday: boolean;
  isActualPeriod: boolean;
  isPredictedPeriod: boolean;
  isFertile: boolean;
  isOvulation: boolean;
  hasOtherLog: boolean;
  colors: ColorTokens;
  onSelect: (iso: string) => void;
}

const CalendarDayCell = React.memo(function CalendarDayCell({
  isoDate,
  dayNum,
  isSelected,
  isToday,
  isActualPeriod,
  isPredictedPeriod,
  isFertile,
  isOvulation,
  hasOtherLog,
  colors,
  onSelect,
}: DayCellProps) {
  const circleStyle = isActualPeriod
    ? { backgroundColor: colors.primary, borderColor: colors.primary }
    : isPredictedPeriod
      ? { backgroundColor: colors.primarySoft, borderColor: colors.primary, borderStyle: 'dashed' as const }
      : isOvulation
        ? { backgroundColor: colors.fertileSoft, borderColor: colors.ovulation }
        : isFertile
          ? { backgroundColor: colors.fertileSoft, borderColor: colors.fertile }
          : isToday
            ? { backgroundColor: colors.surface, borderColor: colors.text }
            : { backgroundColor: 'transparent', borderColor: 'transparent' };

  const textColor = isActualPeriod
    ? colors.onPrimary
    : isPredictedPeriod
      ? colors.primaryDark
      : isOvulation || isFertile
        ? colors.fertile
        : colors.text;

  return (
    <TouchableOpacity
      style={styles.daySlot}
      activeOpacity={0.72}
      onPress={() => onSelect(isoDate)}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={isoDate}
    >
      <View
        style={[
          styles.dayCircle,
          circleStyle,
          isSelected && { borderWidth: 2, borderColor: colors.text },
        ]}
      >
        <AppText
          variant="caption"
          numeric
          bounded
          weight={isToday || isSelected || isActualPeriod ? 'bold' : 'medium'}
          color={textColor}
        >
          {dayNum}
        </AppText>
      </View>
      <View style={styles.dotSlot}>
        {isOvulation ? (
          <View style={[styles.dot, { backgroundColor: colors.ovulation }]} />
        ) : hasOtherLog ? (
          <View style={[styles.dot, { backgroundColor: colors.lavender }]} />
        ) : isToday ? (
          <View style={[styles.todayPill, { backgroundColor: colors.text }]} />
        ) : null}
      </View>
    </TouchableOpacity>
  );
});

interface Props {
  refreshSignal: number;
  onDataMutated: () => void;
}

export function CalendarScreen({ refreshSignal, onDataMutated }: Props) {
  const { lang, t } = useI18n();
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();

  const todayIso = getTodayLocalIso();
  const [viewYear, setViewYear] = useState(() => Number(todayIso.slice(0, 4)));
  const [viewMonth0, setViewMonth0] = useState(() => Number(todayIso.slice(5, 7)) - 1);
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [sheetVisible, setSheetVisible] = useState(false);

  const [logsByDate, setLogsByDate] = useState<Record<string, DailyLog>>({});
  const [dashboard, setDashboard] = useState<DashboardState | null>(null);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadingMonth, setLoadingMonth] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  const gridOpacity = useRef(new Animated.Value(1)).current;
  const gridSlide = useRef(new Animated.Value(0)).current;

  const { firstDow, daysInMonth, from, to } = useMemo(
    () => getMonthBounds(viewYear, viewMonth0),
    [viewYear, viewMonth0],
  );

  const loadMonthData = useCallback(async () => {
    setLoadingMonth(true);
    try {
      const [logsRes, dash, cyclesRes, profRes] = await Promise.all([
        trackerApi.listLogs(from, to),
        trackerApi.getDashboard(todayIso),
        trackerApi.listCycles().catch(() => ({ cycles: [] })),
        trackerApi.getProfile().catch(() => null),
      ]);
      const map: Record<string, DailyLog> = {};
      for (const l of logsRes.logs) map[l.log_date] = l;
      setLogsByDate(map);
      setDashboard(dash);
      setCycles(cyclesRes.cycles);
      if (profRes) setProfile(profRes.profile);
    } catch {
      // Quietly keep previous month data on transient error
    } finally {
      setLoadingMonth(false);
    }
  }, [from, to, todayIso]);

  useEffect(() => {
    void loadMonthData();
  }, [loadMonthData, refreshSignal]);

  const animateMonthShift = (direction: -1 | 1) => {
    if (reduced) return;
    gridOpacity.setValue(0.35);
    gridSlide.setValue(direction * 14);
    Animated.parallel([
      Animated.timing(gridOpacity, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(gridSlide, {
        toValue: 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  };

  const shiftMonth = (delta: -1 | 1) => {
    hapticSelection();
    animateMonthShift(delta);
    const d = new Date(viewYear, viewMonth0 + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth0(d.getMonth());
  };

  const jumpToToday = () => {
    hapticSelection();
    setViewYear(Number(todayIso.slice(0, 4)));
    setViewMonth0(Number(todayIso.slice(5, 7)) - 1);
    setSelectedDate(todayIso);
  };

  const handleSelectDate = useCallback((iso: string) => {
    hapticSelection();
    setSelectedDate(iso);
    setSheetVisible(true);
  }, []);

  const detectedOvulationDates = useMemo(() => {
    const set = new Set<string>();
    for (const c of cycles) {
      if (c.detected_ovulation_date) set.add(c.detected_ovulation_date);
    }
    if (dashboard?.predictions && !dashboard.predictions.is_paused && dashboard.predictions.ovulation_date) {
      set.add(dashboard.predictions.ovulation_date);
    }
    return set;
  }, [cycles, dashboard]);

  const cells: Array<string | null> = useMemo(() => {
    const arr: Array<string | null> = [];
    for (let i = 0; i < firstDow; i++) arr.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      arr.push(`${viewYear}-${pad2(viewMonth0 + 1)}-${pad2(d)}`);
    }
    return arr;
  }, [firstDow, daysInMonth, viewYear, viewMonth0]);

  const pred = dashboard?.predictions;
  const selectedLog = logsByDate[selectedDate] ?? null;

  return (
    <>
      <ScrollView
        style={[styles.scroll, { backgroundColor: colors.bg }]}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.innerColumn}>
          {/* Header */}
          <FadeInView delay={0} distance={6} style={styles.headerRow}>
            <View style={styles.flex1}>
              <AppText variant="title">{t.calendar.title}</AppText>
              <AppText variant="caption" color={colors.textMuted}>
                {t.calendar.tapDayHint}
              </AppText>
            </View>
            <ScalePressable
              onPress={jumpToToday}
              style={[
                styles.todayBtn,
                { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
              ]}
              accessibilityLabel={t.calendar.jumpToday}
            >
              <AppText variant="caption" weight="semibold" bounded color={colors.primaryDark}>
                {t.calendar.jumpToday}
              </AppText>
            </ScalePressable>
          </FadeInView>

          {/* Month Card */}
          <FadeInView
            delay={35}
            style={[
              styles.calCard,
              getElevation('card', isDark),
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {/* Month Navigation */}
            <View style={styles.monthBar}>
              <ScalePressable
                onPress={() => shiftMonth(-1)}
                style={[styles.navBtn, { backgroundColor: colors.surfaceMuted }]}
                accessibilityLabel="Previous month"
              >
                <Ionicons name="chevron-back" size={18} color={colors.text} />
              </ScalePressable>

              <View style={styles.monthTitleWrap}>
                <AppText variant="heading" weight="bold">
                  {formatMonthHeading(viewYear, viewMonth0, lang)}
                </AppText>
                {loadingMonth ? <ActivityIndicator size="small" color={colors.primary} /> : null}
              </View>

              <ScalePressable
                onPress={() => shiftMonth(1)}
                style={[styles.navBtn, { backgroundColor: colors.surfaceMuted }]}
                accessibilityLabel="Next month"
              >
                <Ionicons name="chevron-forward" size={18} color={colors.text} />
              </ScalePressable>
            </View>

            {/* Weekday Header */}
            <View style={styles.weekHeader}>
              {WEEKDAYS.map((wd, idx) => (
                <View key={idx} style={styles.daySlot}>
                  <AppText variant="micro" bounded color={colors.textMuted}>
                    {wd}
                  </AppText>
                </View>
              ))}
            </View>

            {/* Animated Month Grid */}
            <Animated.View
              style={[
                styles.grid,
                { opacity: gridOpacity, transform: [{ translateX: gridSlide }] },
              ]}
            >
              {cells.map((isoDate, idx) => {
                if (!isoDate) return <View key={`blank-${idx}`} style={styles.daySlot} />;
                const log = logsByDate[isoDate];
                const isActualPeriod =
                  log?.flow_level === 'light' ||
                  log?.flow_level === 'medium' ||
                  log?.flow_level === 'heavy';
                const isPredictedPeriod = Boolean(
                  !isActualPeriod &&
                    pred &&
                    !pred.is_paused &&
                    pred.next_period_start &&
                    pred.next_period_end &&
                    isoDate >= pred.next_period_start &&
                    isoDate <= pred.next_period_end,
                );
                const isFertile = Boolean(
                  pred &&
                    !pred.is_paused &&
                    pred.fertile_start &&
                    pred.fertile_end &&
                    isoDate >= pred.fertile_start &&
                    isoDate <= pred.fertile_end,
                );
                const isOvulation = detectedOvulationDates.has(isoDate);
                const hasOtherLog = Boolean(
                  log &&
                    ((log.symptoms?.length ?? 0) > 0 ||
                      log.mood ||
                      log.notes ||
                      log.flow_level === 'spotting' ||
                      log.bbt_c !== null ||
                      log.lh_result !== null),
                );

                return (
                  <CalendarDayCell
                    key={isoDate}
                    isoDate={isoDate}
                    dayNum={Number(isoDate.slice(8, 10))}
                    isSelected={isoDate === selectedDate}
                    isToday={isoDate === todayIso}
                    isActualPeriod={isActualPeriod}
                    isPredictedPeriod={isPredictedPeriod}
                    isFertile={isFertile}
                    isOvulation={isOvulation}
                    hasOtherLog={hasOtherLog}
                    colors={colors}
                    onSelect={handleSelectDate}
                  />
                );
              })}
            </Animated.View>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            {/* Unified Legend */}
            <CycleCalendarLegend
              labels={{
                period: t.calendar.legendFlow,
                predicted: t.calendar.legendPredicted,
                fertile: t.calendar.legendFertile,
                ovulation: t.calendar.legendOvulation,
                today: t.calendar.legendToday,
              }}
            />
          </FadeInView>

          {toast ? (
            <FadeInView
              duration={200}
              style={[styles.toastPill, { backgroundColor: colors.successSoft }]}
            >
              <Ionicons name="checkmark-circle" size={15} color={colors.success} />
              <AppText variant="caption" weight="semibold" color={colors.success}>
                {toast}
              </AppText>
            </FadeInView>
          ) : null}

          {/* Selected Date Summary Card */}
          <FadeInView
            delay={75}
            style={[
              styles.summaryCard,
              getElevation('card', isDark),
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.summaryHead}>
              <View style={styles.flex1}>
                <AppText variant="subheading" weight="bold">
                  {formatFullDate(selectedDate, lang)}
                </AppText>
                <AppText variant="caption" numeric color={colors.textMuted}>
                  {selectedDate}
                </AppText>
              </View>
              {selectedLog ? (
                <View style={[styles.flowTag, { backgroundColor: colors.primarySoft }]}>
                  <AppText variant="micro" bounded color={colors.primaryDark}>
                    {t.flow[selectedLog.flow_level]}
                  </AppText>
                </View>
              ) : null}
            </View>

            {selectedLog ? (
              <View style={styles.summaryChips}>
                {selectedLog.mood ? (
                  <View style={[styles.metaPill, { backgroundColor: colors.lavenderSoft }]}>
                    <AppText variant="caption" color={colors.lavender}>
                      {t.moods[selectedLog.mood as keyof typeof t.moods] ?? selectedLog.mood}
                    </AppText>
                  </View>
                ) : null}
                {(selectedLog.symptoms ?? []).map((sym) => (
                  <View key={sym} style={[styles.metaPill, { backgroundColor: colors.surfaceMuted }]}>
                    <AppText variant="caption" color={colors.textSecondary}>
                      {t.symptoms[sym as keyof typeof t.symptoms] ?? sym}
                    </AppText>
                  </View>
                ))}
                {selectedLog.notes ? (
                  <View style={[styles.metaPill, { backgroundColor: colors.fertileSoft }]}>
                    <Ionicons name="lock-closed-outline" size={12} color={colors.fertile} />
                    <AppText variant="caption" color={colors.fertile} numberOfLines={1}>
                      {selectedLog.notes}
                    </AppText>
                  </View>
                ) : null}
              </View>
            ) : (
              <AppText variant="caption" color={colors.textMuted}>
                {t.calendar.tapDayHint}
              </AppText>
            )}

            <PrimaryActionButton
              label={selectedLog ? t.dashboard.primaryCtaEdit : t.calendar.saveLog}
              icon="create-outline"
              onPress={() => {
                hapticSelection();
                setSheetVisible(true);
              }}
            />
          </FadeInView>
        </View>
      </ScrollView>

      <DayLogSheet
        visible={sheetVisible}
        dateIso={selectedDate}
        existingLog={selectedLog}
        baselinePeriodLen={profile?.baseline_period_len ?? 5}
        onClose={() => setSheetVisible(false)}
        onSaved={(nextDash) => {
          setDashboard(nextDash);
          setToast(t.calendar.savedSuccess);
          setTimeout(() => setToast(null), 2600);
          onDataMutated();
          void loadMonthData();
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 118 },
  innerColumn: { width: '100%', maxWidth: MAX_WEB_WIDTH, alignSelf: 'center', gap: 16 },
  flex1: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  todayBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  calCard: { borderRadius: RADIUS.xl, borderWidth: 1, padding: 14, gap: 12 },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekHeader: { flexDirection: 'row' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  daySlot: {
    width: '14.2857%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    gap: 3,
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotSlot: { height: 6, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  todayPill: { width: 12, height: 3, borderRadius: 2 },
  divider: { height: StyleSheet.hairlineWidth, width: '100%' },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  summaryCard: { borderRadius: RADIUS.xl, borderWidth: 1, padding: 16, gap: 12 },
  summaryHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flowTag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill },
  summaryChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    maxWidth: '100%',
  },
});
