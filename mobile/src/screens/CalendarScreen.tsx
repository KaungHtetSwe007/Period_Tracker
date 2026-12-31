import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText, getInputFontStyle } from '../components/AppText';
import { FadeInView, ScalePressable } from '../components/Motion';
import { interpolate, MOOD_KEYS, SYMPTOM_KEYS, useI18n } from '../i18n';
import { getTodayLocalIso, trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSelection, hapticSuccess } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { MAX_WEB_WIDTH, RADIUS, type ColorTokens } from '../theme/tokens';
import type { DailyLog, DashboardState, FlowLevel, LhResult, Profile } from '../types/api';
import { addCalendarDays, formatFullDate, formatMonthHeading } from '../utils/dates';

const FLOW_LEVELS: FlowLevel[] = ['none', 'spotting', 'light', 'medium', 'heavy'];
const LH_RESULTS: Array<LhResult | null> = [null, 'negative', 'positive', 'peak'];
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getMonthBounds(year: number, month0: number) {
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const firstWeekday = new Date(year, month0, 1).getDay();
  return {
    from: `${year}-${pad2(month0 + 1)}-01`,
    to: `${year}-${pad2(month0 + 1)}-${pad2(daysInMonth)}`,
    daysInMonth,
    firstWeekday,
  };
}

interface CalendarDayCellProps {
  isoDate: string;
  dayNum: number;
  isFlow: boolean;
  isSpotting: boolean;
  isPredictedPeriod: boolean;
  isFertile: boolean;
  isOvulation: boolean;
  isSelected: boolean;
  isToday: boolean;
  hasMeta: boolean;
  colors: ColorTokens;
  onSelect: (isoDate: string) => void;
}

const CalendarDayCell = React.memo(function CalendarDayCell({
  isoDate,
  dayNum,
  isFlow,
  isSpotting,
  isPredictedPeriod,
  isFertile,
  isOvulation,
  isSelected,
  isToday,
  hasMeta,
  colors,
  onSelect,
}: CalendarDayCellProps) {
  return (
    <TouchableOpacity
      style={styles.cell}
      onPress={() => onSelect(isoDate)}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={isoDate}
    >
      <View
        style={[
          styles.dayBubble,
          isFertile && { backgroundColor: colors.ovulatorySoft },
          isPredictedPeriod && {
            borderWidth: 1.25,
            borderStyle: 'dashed',
            borderColor: colors.primary,
            backgroundColor: colors.primarySoft,
          },
          isSpotting && {
            backgroundColor: colors.primarySoft,
            borderWidth: 1.5,
            borderColor: colors.primary,
          },
          isFlow && { backgroundColor: colors.primary },
          isSelected && { borderWidth: 2, borderColor: colors.text },
        ]}
      >
        <AppText
          variant="caption"
          numeric
          bounded
          weight={isSelected || isToday || isFlow ? 'bold' : 'medium'}
          color={isFlow ? colors.onPrimary : colors.text}
          style={isToday && !isFlow ? styles.todayUnderline : undefined}
        >
          {dayNum}
        </AppText>
      </View>

      <View style={styles.dotRow}>
        {isOvulation ? <View style={[styles.dot, { backgroundColor: colors.ovulatory }]} /> : null}
        {hasMeta ? <View style={[styles.dot, { backgroundColor: colors.follicular }]} /> : null}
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
  const { colors } = useTheme();
  const todayIso = getTodayLocalIso();
  const now = new Date();
  const inputFont = getInputFontStyle(lang);

  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth0, setViewMonth0] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso);

  const [logsByDate, setLogsByDate] = useState<Record<string, DailyLog>>({});
  const [dashboard, setDashboard] = useState<DashboardState | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadingMonth, setLoadingMonth] = useState(true);

  const [flowLevel, setFlowLevel] = useState<FlowLevel>('none');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [mood, setMood] = useState<string | null>(null);
  const [bbtInput, setBbtInput] = useState('');
  const [lhResult, setLhResult] = useState<LhResult | null>(null);
  const [notes, setNotes] = useState('');
  const [showBiomarkers, setShowBiomarkers] = useState(false);

  const [saving, setSaving] = useState(false);
  const [multiSaving, setMultiSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const monthMeta = useMemo(() => getMonthBounds(viewYear, viewMonth0), [viewYear, viewMonth0]);

  const loadMonthData = useCallback(async () => {
    setLoadingMonth(true);
    try {
      const [logsRes, dash, profRes] = await Promise.all([
        trackerApi.listLogs(monthMeta.from, monthMeta.to),
        trackerApi.getDashboard(todayIso),
        trackerApi.getProfile().catch(() => null),
      ]);
      const map: Record<string, DailyLog> = {};
      for (const l of logsRes.logs) map[l.log_date] = l;
      setLogsByDate(map);
      setDashboard(dash);
      if (profRes) setProfile(profRes.profile);
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t.common.error,
      });
    } finally {
      setLoadingMonth(false);
    }
  }, [monthMeta.from, monthMeta.to, todayIso, t.common.error]);

  useEffect(() => {
    void loadMonthData();
  }, [loadMonthData, refreshSignal]);

  useEffect(() => {
    const existing = logsByDate[selectedDate];
    if (existing) {
      setFlowLevel(existing.flow_level);
      setSymptoms(existing.symptoms ?? []);
      setMood(existing.mood);
      setBbtInput(existing.bbt_c !== null ? String(existing.bbt_c) : '');
      setLhResult(existing.lh_result);
      setNotes(existing.notes ?? '');
      if (existing.bbt_c !== null || existing.lh_result !== null) {
        setShowBiomarkers(true);
      }
    } else {
      setFlowLevel('none');
      setSymptoms([]);
      setMood(null);
      setBbtInput('');
      setLhResult(null);
      setNotes('');
    }
  }, [selectedDate, logsByDate]);

  const shiftMonth = (delta: number) => {
    hapticSelection();
    const d = new Date(viewYear, viewMonth0 + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth0(d.getMonth());
  };

  const jumpToToday = () => {
    hapticSelection();
    const cur = new Date();
    setViewYear(cur.getFullYear());
    setViewMonth0(cur.getMonth());
    setSelectedDate(todayIso);
    setStatusMsg(null);
  };

  const toggleSymptom = (key: string) => {
    hapticSelection();
    setSymptoms((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const handleSave = async () => {
    hapticConfirm();
    setSaving(true);
    setStatusMsg(null);
    try {
      let parsedBbt: number | null = null;
      if (bbtInput.trim().length > 0) {
        const num = Number(bbtInput.trim());
        if (Number.isNaN(num) || num < 34 || num > 42) {
          throw new Error('BBT must be between 34.0 and 42.0 °C');
        }
        parsedBbt = num;
      }

      const res = await trackerApi.upsertLog({
        date: selectedDate,
        flow_level: flowLevel,
        symptoms,
        mood,
        bbt_c: parsedBbt,
        lh_result: lhResult,
        notes: notes.trim().length > 0 ? notes.trim() : null,
      });

      setLogsByDate((prev) => ({ ...prev, [selectedDate]: res.log }));
      setDashboard(res.dashboard);
      hapticSuccess();
      setStatusMsg({ type: 'ok', text: t.calendar.savedSuccess });
      onDataMutated();
    } catch (err) {
      hapticError();
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t.common.error,
      });
    } finally {
      setSaving(false);
    }
  };

  /**
   * 1-Tap Multi-Day Period Logger: logs N consecutive period days starting from `selectedDate`
   * so users never have to tap & save 5 separate days manually.
   */
  const handleQuickLogMultiDayPeriod = async () => {
    hapticConfirm();
    setMultiSaving(true);
    setStatusMsg(null);
    const periodLen = profile?.baseline_period_len ?? 5;
    try {
      const updatedMap: Record<string, DailyLog> = {};
      let latestDash: DashboardState | null = null;

      for (let i = 0; i < periodLen; i++) {
        const d = addCalendarDays(selectedDate, i);
        const level: FlowLevel = i === 0 || i === periodLen - 1 ? 'light' : 'medium';
        const res = await trackerApi.upsertLog({
          date: d,
          flow_level: level,
          symptoms: i === 0 ? symptoms : [],
          mood: i === 0 ? mood : null,
          bbt_c: null,
          lh_result: null,
        });
        updatedMap[d] = res.log;
        latestDash = res.dashboard;
      }

      setLogsByDate((prev) => ({ ...prev, ...updatedMap }));
      if (latestDash) setDashboard(latestDash);
      setFlowLevel('light');
      hapticSuccess();
      setStatusMsg({
        type: 'ok',
        text: interpolate(t.calendar.quickMultiSaved, { days: periodLen }),
      });
      onDataMutated();
    } catch (err) {
      hapticError();
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t.common.error,
      });
    } finally {
      setMultiSaving(false);
    }
  };

  const handleDelete = async () => {
    hapticConfirm();
    setDeleting(true);
    setStatusMsg(null);
    try {
      const res = await trackerApi.deleteLog(selectedDate);
      setLogsByDate((prev) => {
        const next = { ...prev };
        delete next[selectedDate];
        return next;
      });
      setDashboard(res.dashboard);
      hapticSuccess();
      setStatusMsg({ type: 'ok', text: t.calendar.deletedSuccess });
      onDataMutated();
    } catch (err) {
      hapticError();
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t.common.error,
      });
    } finally {
      setDeleting(false);
    }
  };

  const cells = useMemo(() => {
    const arr: Array<string | null> = [];
    for (let i = 0; i < monthMeta.firstWeekday; i++) arr.push(null);
    for (let d = 1; d <= monthMeta.daysInMonth; d++) {
      arr.push(`${viewYear}-${pad2(viewMonth0 + 1)}-${pad2(d)}`);
    }
    return arr;
  }, [monthMeta.daysInMonth, monthMeta.firstWeekday, viewYear, viewMonth0]);

  const handleSelectDate = useCallback((isoDate: string) => {
    hapticSelection();
    setSelectedDate(isoDate);
    setStatusMsg(null);
  }, []);

  const pred = dashboard?.predictions;
  const monthLabel = formatMonthHeading(viewYear, viewMonth0, lang);
  const hasExistingLog = Boolean(logsByDate[selectedDate]);
  const selectedHasFlow =
    flowLevel === 'light' || flowLevel === 'medium' || flowLevel === 'heavy';
  const defaultPeriodDays = profile?.baseline_period_len ?? 5;

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.innerColumn}>
        <FadeInView delay={0} distance={8} style={styles.headerRow}>
          <AppText variant="title">{t.calendar.title}</AppText>
          <ScalePressable
            onPress={jumpToToday}
            style={[
              styles.todayPill,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            accessibilityLabel={t.calendar.jumpToday}
          >
            <AppText variant="micro" bounded color={colors.primary}>
              {t.calendar.jumpToday}
            </AppText>
          </ScalePressable>
        </FadeInView>

        {/* Clean Bordered Monthly Calendar */}
        <FadeInView
          delay={50}
          style={[
            styles.calendarSurface,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.monthHeader}>
            <ScalePressable
              onPress={() => shiftMonth(-1)}
              hitSlop={8}
              style={[
                styles.navBtn,
                { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
              ]}
              accessibilityLabel="Previous month"
            >
              <Ionicons name="chevron-back" size={18} color={colors.text} />
            </ScalePressable>
            <View style={styles.monthTitleRow}>
              <AppText variant="heading" weight="bold">
                {monthLabel}
              </AppText>
              {loadingMonth ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>
            <ScalePressable
              onPress={() => shiftMonth(1)}
              hitSlop={8}
              style={[
                styles.navBtn,
                { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
              ]}
              accessibilityLabel="Next month"
            >
              <Ionicons name="chevron-forward" size={18} color={colors.text} />
            </ScalePressable>
          </View>

          <View style={styles.weekRow}>
            {WEEKDAYS.map((wd, idx) => (
              <AppText
                key={`${wd}-${idx}`}
                variant="micro"
                numeric
                bounded
                color={colors.textMuted}
                style={styles.weekLabel}
              >
                {wd}
              </AppText>
            ))}
          </View>

          <View style={styles.grid}>
            {cells.map((isoDate, idx) => {
              if (!isoDate) return <View key={`blank-${idx}`} style={styles.cell} />;

              const dayNum = Number(isoDate.slice(8, 10));
              const log = logsByDate[isoDate];
              const isFlow =
                log?.flow_level === 'light' ||
                log?.flow_level === 'medium' ||
                log?.flow_level === 'heavy';
              const isSpotting = log?.flow_level === 'spotting';

              const isPredictedPeriod =
                !pred?.is_paused &&
                pred?.next_period_start &&
                pred?.next_period_end &&
                isoDate >= pred.next_period_start &&
                isoDate <= pred.next_period_end;

              const isFertile =
                !pred?.is_paused &&
                pred?.fertile_start &&
                pred?.fertile_end &&
                isoDate >= pred.fertile_start &&
                isoDate <= pred.fertile_end;

              const isOvulation = !pred?.is_paused && pred?.ovulation_date === isoDate;
              const isSelected = isoDate === selectedDate;
              const isToday = isoDate === todayIso;
              const hasMeta =
                Boolean(log) &&
                ((log?.symptoms.length ?? 0) > 0 ||
                  Boolean(log?.mood) ||
                  log?.bbt_c !== null ||
                  log?.lh_result !== null ||
                  Boolean(log?.notes));

              return (
                <CalendarDayCell
                  key={isoDate}
                  isoDate={isoDate}
                  dayNum={dayNum}
                  isFlow={isFlow}
                  isSpotting={isSpotting}
                  isPredictedPeriod={Boolean(isPredictedPeriod)}
                  isFertile={Boolean(isFertile)}
                  isOvulation={Boolean(isOvulation)}
                  isSelected={isSelected}
                  isToday={isToday}
                  hasMeta={hasMeta}
                  colors={colors}
                  onSelect={handleSelectDate}
                />
              );
            })}
          </View>

          <View style={[styles.legendRow, { borderTopColor: colors.border }]}>
            <View style={styles.legendItem}>
              <View style={[styles.legendSwatch, { backgroundColor: colors.primary }]} />
              <AppText variant="micro" bounded color={colors.textSecondary}>
                {t.calendar.legendFlow}
              </AppText>
            </View>
            <View style={styles.legendItem}>
              <View
                style={[
                  styles.legendSwatch,
                  {
                    borderWidth: 1.25,
                    borderColor: colors.primary,
                    backgroundColor: colors.primarySoft,
                  },
                ]}
              />
              <AppText variant="micro" bounded color={colors.textSecondary}>
                {t.calendar.legendPredicted}
              </AppText>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendSwatch, { backgroundColor: colors.ovulatorySoft }]} />
              <AppText variant="micro" bounded color={colors.textSecondary}>
                {t.calendar.legendFertile}
              </AppText>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendSwatch, { backgroundColor: colors.follicular }]} />
              <AppText variant="micro" bounded color={colors.textSecondary}>
                {t.calendar.legendLogged}
              </AppText>
            </View>
          </View>
        </FadeInView>

        {/* Daily Log Editor */}
        <FadeInView delay={110} style={styles.editorSection}>
          <AppText variant="heading" weight="bold">
            {formatFullDate(selectedDate, lang)}
          </AppText>

          {/* 1-Tap Multi-Day Period Shortcut */}
          {!selectedHasFlow ? (
            <ScalePressable
              onPress={() => void handleQuickLogMultiDayPeriod()}
              disabled={multiSaving || saving}
              style={[
                styles.multiDayBtn,
                { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
              ]}
            >
              {multiSaving ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <>
                  <Ionicons name="water" size={16} color={colors.primary} />
                  <AppText variant="caption" weight="semibold" color={colors.primaryDark}>
                    {interpolate(t.calendar.quickMultiPeriod, { days: defaultPeriodDays })}
                  </AppText>
                </>
              )}
            </ScalePressable>
          ) : null}

          <View style={styles.fieldBlock}>
            <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
              {t.calendar.flowLabel}
            </AppText>
            <View style={styles.chipWrap}>
              {FLOW_LEVELS.map((fl) => {
                const active = flowLevel === fl;
                return (
                  <ScalePressable
                    key={fl}
                    onPress={() => {
                      hapticSelection();
                      setFlowLevel(fl);
                    }}
                    style={[
                      styles.chip,
                      {
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active ? colors.primary : colors.surface,
                      },
                    ]}
                  >
                    <AppText
                      variant="caption"
                      weight="semibold"
                      bounded
                      color={active ? colors.onPrimary : colors.text}
                    >
                      {t.flow[fl]}
                    </AppText>
                  </ScalePressable>
                );
              })}
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.fieldBlock}>
            <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
              {t.calendar.symptomsLabel}
            </AppText>
            <View style={styles.chipWrap}>
              {SYMPTOM_KEYS.map((key) => {
                const active = symptoms.includes(key);
                return (
                  <ScalePressable
                    key={key}
                    onPress={() => toggleSymptom(key)}
                    style={[
                      styles.chip,
                      {
                        borderColor: active ? colors.follicular : colors.border,
                        backgroundColor: active ? colors.follicularSoft : colors.surface,
                      },
                    ]}
                  >
                    <AppText
                      variant="caption"
                      weight={active ? 'bold' : 'medium'}
                      bounded
                      color={active ? colors.follicular : colors.text}
                    >
                      {t.symptoms[key]}
                    </AppText>
                  </ScalePressable>
                );
              })}
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.fieldBlock}>
            <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
              {t.calendar.moodLabel}
            </AppText>
            <View style={styles.chipWrap}>
              {MOOD_KEYS.map((key) => {
                const active = mood === key;
                return (
                  <ScalePressable
                    key={key}
                    onPress={() => {
                      hapticSelection();
                      setMood(active ? null : key);
                    }}
                    style={[
                      styles.chip,
                      {
                        borderColor: active ? colors.luteal : colors.border,
                        backgroundColor: active ? colors.lutealSoft : colors.surface,
                      },
                    ]}
                  >
                    <AppText
                      variant="caption"
                      weight={active ? 'bold' : 'medium'}
                      bounded
                      color={active ? colors.luteal : colors.text}
                    >
                      {t.moods[key]}
                    </AppText>
                  </ScalePressable>
                );
              })}
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          {/* Collapsible Advanced Biomarkers (keeps everyday logging clutter-free) */}
          <TouchableOpacity
            onPress={() => {
              hapticSelection();
              setShowBiomarkers((v) => !v);
            }}
            activeOpacity={0.7}
            style={styles.accordionHeader}
            accessibilityRole="button"
          >
            <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
              {t.calendar.advancedToggle}
            </AppText>
            <Ionicons
              name={showBiomarkers ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.textMuted}
            />
          </TouchableOpacity>

          {showBiomarkers ? (
            <FadeInView duration={200} distance={4} style={styles.fieldBlock}>
              <TextInput
                style={[
                  styles.input,
                  inputFont,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.surface,
                    color: colors.text,
                  },
                ]}
                placeholder={t.calendar.bbtPlaceholder}
                placeholderTextColor={colors.textMuted}
                keyboardType="decimal-pad"
                value={bbtInput}
                onChangeText={setBbtInput}
              />

              <AppText variant="micro" color={colors.textMuted}>
                {t.calendar.lhLabel}
              </AppText>
              <View style={styles.chipWrap}>
                {LH_RESULTS.map((resVal) => {
                  const active = lhResult === resVal;
                  const label = resVal === null ? t.common.none : t.lh[resVal];
                  return (
                    <ScalePressable
                      key={String(resVal)}
                      onPress={() => {
                        hapticSelection();
                        setLhResult(resVal);
                      }}
                      style={[
                        styles.chip,
                        {
                          borderColor: active ? colors.ovulatory : colors.border,
                          backgroundColor: active ? colors.ovulatorySoft : colors.surface,
                        },
                      ]}
                    >
                      <AppText
                        variant="caption"
                        weight={active ? 'bold' : 'medium'}
                        bounded
                        color={active ? colors.ovulatory : colors.text}
                      >
                        {label}
                      </AppText>
                    </ScalePressable>
                  );
                })}
              </View>
            </FadeInView>
          ) : null}

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.fieldBlock}>
            <View style={styles.lockLabelRow}>
              <Ionicons name="lock-closed-outline" size={14} color={colors.success} />
              <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
                {t.calendar.notesLabel}
              </AppText>
            </View>
            <TextInput
              style={[
                styles.input,
                styles.notesInput,
                inputFont,
                {
                  borderColor: colors.border,
                  backgroundColor: colors.surface,
                  color: colors.text,
                },
              ]}
              placeholder={t.calendar.notesPlaceholder}
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={3}
              value={notes}
              onChangeText={setNotes}
            />
          </View>

          {statusMsg ? (
            <FadeInView
              duration={200}
              distance={4}
              style={[
                styles.statusBanner,
                {
                  backgroundColor:
                    statusMsg.type === 'ok' ? colors.successSoft : colors.dangerSoft,
                },
              ]}
            >
              <AppText
                variant="caption"
                weight="semibold"
                color={statusMsg.type === 'ok' ? colors.success : colors.danger}
              >
                {statusMsg.text}
              </AppText>
            </FadeInView>
          ) : null}

          <View style={styles.actionRow}>
            <View style={styles.flex1}>
              <ScalePressable
                style={[
                  styles.saveBtn,
                  { backgroundColor: colors.ctaBg },
                  saving && styles.disabledBtn,
                ]}
                onPress={() => void handleSave()}
                disabled={saving || deleting || multiSaving}
                accessibilityLabel={t.calendar.saveLog}
              >
                {saving ? (
                  <ActivityIndicator color={colors.onDarkButton} />
                ) : (
                  <AppText
                    variant="subheading"
                    weight="semibold"
                    bounded
                    color={colors.onDarkButton}
                  >
                    {t.calendar.saveLog}
                  </AppText>
                )}
              </ScalePressable>
            </View>

            {hasExistingLog ? (
              <ScalePressable
                style={[
                  styles.deleteBtn,
                  { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
                  deleting && styles.disabledBtn,
                ]}
                onPress={() => void handleDelete()}
                disabled={saving || deleting || multiSaving}
                accessibilityLabel={t.calendar.deleteLog}
              >
                {deleting ? (
                  <ActivityIndicator color={colors.danger} />
                ) : (
                  <Ionicons name="trash-outline" size={19} color={colors.danger} />
                )}
              </ScalePressable>
            ) : null}
          </View>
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
    gap: 16,
  },
  flex1: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  todayPill: {
    minHeight: 34,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  calendarSurface: {
    borderRadius: RADIUS.lg,
    padding: 16,
    borderWidth: 1,
    gap: 10,
  },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  monthTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekRow: { flexDirection: 'row', paddingVertical: 4 },
  weekLabel: { width: '14.285%', textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: {
    width: '14.285%',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
    gap: 2,
  },
  dayBubble: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayUnderline: { textDecorationLine: 'underline' },
  dotRow: { flexDirection: 'row', gap: 3, height: 6 },
  dot: { width: 4.5, height: 4.5, borderRadius: 2.25 },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendSwatch: { width: 9, height: 9, borderRadius: 4.5 },
  editorSection: { gap: 14 },
  multiDayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  fieldBlock: { gap: 10 },
  divider: { height: StyleSheet.hairlineWidth, width: '100%' },
  accordionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 40,
  },
  lockLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 38,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 13,
    minHeight: 46,
    paddingVertical: 10,
    fontSize: 14,
  },
  notesInput: { minHeight: 82, textAlignVertical: 'top' },
  statusBanner: { borderRadius: RADIUS.xs, padding: 11 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  saveBtn: {
    borderRadius: RADIUS.sm,
    minHeight: 48,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtn: {
    width: 50,
    minHeight: 48,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledBtn: { opacity: 0.6 },
});
