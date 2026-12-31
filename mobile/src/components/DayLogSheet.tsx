import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { interpolate, useI18n } from '../i18n';
import { getTodayLocalIso, trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSelection, hapticSuccess } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { RADIUS } from '../theme/tokens';
import type { DailyLog, DashboardState, FlowLevel, LhResult } from '../types/api';
import { addCalendarDays, formatFullDate } from '../utils/dates';
import { AppText, getInputFontStyle } from './AppText';
import { BottomSheet } from './BottomSheet';
import { ScalePressable } from './Motion';
import { PrimaryActionButton } from './PrimaryActionButton';
import { SymptomCategoryCard } from './SymptomCategoryCard';
import { SymptomChip } from './SymptomChip';

const FLOW_LEVELS: FlowLevel[] = ['none', 'spotting', 'light', 'medium', 'heavy'];
const LH_RESULTS: LhResult[] = ['negative', 'positive', 'peak'];

// Categorized strictly over existing backend-supported symptom & mood keys
const PAIN_SYMPTOMS = ['cramps', 'headache', 'backache'] as const;
const BODY_SYMPTOMS = ['bloating', 'nausea', 'tender_breasts', 'acne', 'cravings'] as const;
const SLEEP_SYMPTOMS = ['insomnia'] as const;
const EMOTION_MOODS = ['calm', 'happy', 'anxious', 'irritable', 'sad'] as const;
const ENERGY_MOODS = ['energetic', 'fatigued'] as const;

interface Props {
  visible: boolean;
  dateIso: string | null;
  existingLog: DailyLog | null;
  baselinePeriodLen?: number;
  onClose: () => void;
  onSaved: (dashboard: DashboardState, savedLog?: DailyLog | null) => void;
}

export function DayLogSheet({
  visible,
  dateIso,
  existingLog,
  baselinePeriodLen = 5,
  onClose,
  onSaved,
}: Props) {
  const { lang, t } = useI18n();
  const { colors } = useTheme();
  const inputFont = getInputFontStyle(lang);

  const [flowLevel, setFlowLevel] = useState<FlowLevel>('none');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [mood, setMood] = useState<string | null>(null);
  const [bbtText, setBbtText] = useState('');
  const [lhResult, setLhResult] = useState<LhResult | null>(null);
  const [notes, setNotes] = useState('');
  const [showBiomarkers, setShowBiomarkers] = useState(false);

  const [saving, setSaving] = useState(false);
  const [quickMultiBusy, setQuickMultiBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !dateIso) return;
    setErrorText(null);
    if (existingLog) {
      setFlowLevel(existingLog.flow_level);
      setSymptoms(existingLog.symptoms ?? []);
      setMood(existingLog.mood ?? null);
      setBbtText(existingLog.bbt_c !== null ? String(existingLog.bbt_c) : '');
      setLhResult(existingLog.lh_result ?? null);
      setNotes(existingLog.notes ?? '');
      setShowBiomarkers(existingLog.bbt_c !== null || existingLog.lh_result !== null);
    } else {
      setFlowLevel('none');
      setSymptoms([]);
      setMood(null);
      setBbtText('');
      setLhResult(null);
      setNotes('');
      setShowBiomarkers(false);
    }
  }, [visible, dateIso, existingLog]);

  const toggleSymptom = (key: string) => {
    hapticSelection();
    setSymptoms((prev) => (prev.includes(key) ? prev.filter((s) => s !== key) : [...prev, key]));
  };

  const handleSave = async () => {
    if (!dateIso) return;
    hapticConfirm();
    setSaving(true);
    setErrorText(null);
    try {
      let bbtNum: number | null = null;
      if (bbtText.trim().length > 0) {
        const parsed = Number(bbtText.trim());
        if (Number.isNaN(parsed) || parsed < 34 || parsed > 42) {
          throw new Error('BBT must be between 34.0 and 42.0 °C');
        }
        bbtNum = parsed;
      }

      const res = await trackerApi.upsertLog({
        date: dateIso,
        flow_level: flowLevel,
        symptoms,
        mood,
        bbt_c: bbtNum,
        lh_result: lhResult,
        notes: notes.trim().length > 0 ? notes.trim() : null,
        reference_date: getTodayLocalIso(),
      });
      hapticSuccess();
      onSaved(res.dashboard, res.log);
      onClose();
    } catch (err) {
      hapticError();
      setErrorText(err instanceof Error ? err.message : t.common.error);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickMultiPeriod = async () => {
    if (!dateIso) return;
    hapticConfirm();
    setQuickMultiBusy(true);
    setErrorText(null);
    try {
      const today = getTodayLocalIso();
      let latestDash: DashboardState | null = null;
      let firstLog: DailyLog | null = null;
      for (let i = 0; i < baselinePeriodLen; i++) {
        const d = addCalendarDays(dateIso, i);
        const level: FlowLevel = i === 0 || i === baselinePeriodLen - 1 ? 'light' : 'medium';
        const res = await trackerApi.upsertLog({
          date: d,
          flow_level: level,
          symptoms: i === 0 ? symptoms : [],
          mood: i === 0 ? mood : null,
          bbt_c: null,
          lh_result: null,
          reference_date: today,
        });
        if (i === 0) firstLog = res.log;
        latestDash = res.dashboard;
      }
      if (latestDash) {
        hapticSuccess();
        onSaved(latestDash, firstLog);
        onClose();
      }
    } catch (err) {
      hapticError();
      setErrorText(err instanceof Error ? err.message : t.common.error);
    } finally {
      setQuickMultiBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!dateIso) return;
    hapticConfirm();
    setDeleting(true);
    setErrorText(null);
    try {
      const res = await trackerApi.deleteLog(dateIso);
      hapticSuccess();
      onSaved(res.dashboard, null);
      onClose();
    } catch (err) {
      hapticError();
      setErrorText(err instanceof Error ? err.message : t.common.error);
    } finally {
      setDeleting(false);
    }
  };

  const title = dateIso ? formatFullDate(dateIso, lang) : t.calendar.title;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={dateIso ?? undefined}
      closeLabel={t.common.cancel}
      footer={
        <View style={styles.footerRow}>
          {existingLog ? (
            <ScalePressable
              onPress={() => void handleDelete()}
              disabled={deleting || saving}
              style={[
                styles.deleteIconBtn,
                { backgroundColor: colors.dangerSoft, borderColor: colors.danger },
              ]}
              accessibilityLabel={t.calendar.deleteLog}
            >
              {deleting ? (
                <ActivityIndicator size="small" color={colors.danger} />
              ) : (
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
              )}
            </ScalePressable>
          ) : null}
          <PrimaryActionButton
            flex
            label={t.calendar.saveLog}
            icon="checkmark"
            onPress={() => void handleSave()}
            loading={saving}
            disabled={quickMultiBusy || deleting}
          />
        </View>
      }
    >
      {errorText ? (
        <View style={[styles.errBox, { backgroundColor: colors.dangerSoft }]}>
          <AppText variant="caption" color={colors.danger}>
            {errorText}
          </AppText>
        </View>
      ) : null}

      {/* Quick multi-day period button */}
      <ScalePressable
        onPress={() => void handleQuickMultiPeriod()}
        disabled={quickMultiBusy || saving}
        style={[
          styles.quickMultiBtn,
          { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
        ]}
        accessibilityLabel={interpolate(t.calendar.quickMultiPeriod, { days: baselinePeriodLen })}
      >
        {quickMultiBusy ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <>
            <Ionicons name="water-outline" size={16} color={colors.primary} />
            <AppText variant="caption" weight="semibold" bounded color={colors.primaryDark}>
              {interpolate(t.calendar.quickMultiPeriod, { days: baselinePeriodLen })}
            </AppText>
          </>
        )}
      </ScalePressable>

      {/* 1. Flow */}
      <SymptomCategoryCard icon="water-outline" title={t.calendar.flowLabel} hint={t.calendar.selectOneHint}>
        {FLOW_LEVELS.map((fl) => (
          <SymptomChip
            key={fl}
            label={t.flow[fl]}
            selected={flowLevel === fl}
            tone="rose"
            onPress={() => {
              hapticSelection();
              setFlowLevel(fl);
            }}
          />
        ))}
      </SymptomCategoryCard>

      {/* 2. Mood */}
      <SymptomCategoryCard icon="happy-outline" title={t.calendar.moodLabel} hint={t.calendar.selectOneHint}>
        {EMOTION_MOODS.map((m) => (
          <SymptomChip
            key={m}
            label={t.moods[m]}
            selected={mood === m}
            tone="lavender"
            onPress={() => {
              hapticSelection();
              setMood(mood === m ? null : m);
            }}
          />
        ))}
      </SymptomCategoryCard>

      {/* 3. Pain */}
      <SymptomCategoryCard icon="fitness-outline" title={t.calendar.painLabel} hint={t.calendar.selectManyHint}>
        {PAIN_SYMPTOMS.map((key) => (
          <SymptomChip
            key={key}
            label={t.symptoms[key]}
            selected={symptoms.includes(key)}
            tone="rose"
            onPress={() => toggleSymptom(key)}
          />
        ))}
      </SymptomCategoryCard>

      {/* 4. Body Symptoms */}
      <SymptomCategoryCard icon="pulse-outline" title={t.calendar.symptomsLabel} hint={t.calendar.selectManyHint}>
        {BODY_SYMPTOMS.map((key) => (
          <SymptomChip
            key={key}
            label={t.symptoms[key]}
            selected={symptoms.includes(key)}
            tone="rose"
            onPress={() => toggleSymptom(key)}
          />
        ))}
      </SymptomCategoryCard>

      {/* 5. Energy (uses existing energetic/fatigued mood + fatigue symptom) */}
      <SymptomCategoryCard icon="flash-outline" title={t.calendar.energyLabel}>
        {ENERGY_MOODS.map((m) => (
          <SymptomChip
            key={m}
            label={t.moods[m]}
            selected={mood === m}
            tone="teal"
            onPress={() => {
              hapticSelection();
              setMood(mood === m ? null : m);
            }}
          />
        ))}
        <SymptomChip
          label={t.symptoms.fatigue}
          selected={symptoms.includes('fatigue')}
          tone="teal"
          onPress={() => toggleSymptom('fatigue')}
        />
      </SymptomCategoryCard>

      {/* 6. Sleep */}
      <SymptomCategoryCard icon="moon-outline" title={t.calendar.sleepLabel}>
        {SLEEP_SYMPTOMS.map((key) => (
          <SymptomChip
            key={key}
            label={t.symptoms[key]}
            selected={symptoms.includes(key)}
            tone="lavender"
            onPress={() => toggleSymptom(key)}
          />
        ))}
      </SymptomCategoryCard>

      {/* 7. Collapsible Biomarkers (BBT & LH) */}
      <View style={[styles.bioCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => {
            hapticSelection();
            setShowBiomarkers((v) => !v);
          }}
          style={styles.bioToggle}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={t.calendar.advancedToggle}
        >
          <Ionicons name="thermometer-outline" size={16} color={colors.fertile} />
          <AppText variant="caption" weight="semibold" style={styles.flex1}>
            {t.calendar.advancedToggle}
          </AppText>
          <Ionicons
            name={showBiomarkers ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={colors.textMuted}
          />
        </TouchableOpacity>

        {showBiomarkers ? (
          <View style={styles.bioBody}>
            <TextInput
              style={[
                styles.input,
                inputFont,
                { borderColor: colors.border, backgroundColor: colors.surfaceSubtle, color: colors.text },
              ]}
              placeholder={t.calendar.bbtPlaceholder}
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              value={bbtText}
              onChangeText={setBbtText}
            />
            <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
              {t.calendar.lhLabel}
            </AppText>
            <View style={styles.chipRow}>
              {LH_RESULTS.map((lh) => (
                <SymptomChip
                  key={lh}
                  label={t.lh[lh]}
                  selected={lhResult === lh}
                  tone="teal"
                  onPress={() => {
                    hapticSelection();
                    setLhResult(lhResult === lh ? null : lh);
                  }}
                />
              ))}
            </View>
          </View>
        ) : null}
      </View>

      {/* 8. Private Encrypted Notes */}
      <SymptomCategoryCard icon="lock-closed-outline" title={t.calendar.notesLabel}>
        <TextInput
          style={[
            styles.notesInput,
            inputFont,
            { borderColor: colors.border, backgroundColor: colors.surfaceSubtle, color: colors.text },
          ]}
          placeholder={t.calendar.notesPlaceholder}
          placeholderTextColor={colors.textMuted}
          multiline
          numberOfLines={3}
          value={notes}
          onChangeText={setNotes}
        />
      </SymptomCategoryCard>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  deleteIconBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errBox: { borderRadius: RADIUS.sm, padding: 12 },
  quickMultiBtn: {
    minHeight: 44,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  bioCard: { borderRadius: RADIUS.lg, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  bioToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  flex1: { flex: 1 },
  bioBody: { paddingTop: 10, gap: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    minHeight: 44,
    fontSize: 14,
  },
  notesInput: {
    width: '100%',
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 78,
    textAlignVertical: 'top',
    fontSize: 14,
  },
});
