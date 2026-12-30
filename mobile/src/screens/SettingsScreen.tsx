import { Ionicons } from '@expo/vector-icons';
import { File as ExpoFile, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { AppText, getInputFontStyle } from '../components/AppText';
import { FadeInView, ScalePressable } from '../components/Motion';
import { SettingsSkeleton } from '../components/Skeleton';
import { useI18n } from '../i18n';
import { getTodayLocalIso, trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSelection, hapticSuccess } from '../services/haptics';
import { enableDiscreetReminders } from '../services/reminders';
import { supabase } from '../services/supabase';
import { useTheme } from '../theme/ThemeContext';
import { MAX_WEB_WIDTH, RADIUS, type ThemePreference } from '../theme/tokens';
import type { LifeStageMode, Profile } from '../types/api';

const LIFE_STAGES: LifeStageMode[] = [
  'tracking',
  'trying_to_conceive',
  'pregnant',
  'postpartum',
  'perimenopause',
];

const THEME_MODES: ThemePreference[] = ['system', 'light', 'dark'];

interface Props {
  onDataMutated: () => void;
}

export function SettingsScreen({ onDataMutated }: Props) {
  const { lang, setLang, t } = useI18n();
  const { colors, preference, setPreference } = useTheme();
  const inputFont = getInputFontStyle(lang);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [mode, setMode] = useState<LifeStageMode>('tracking');
  const [baselineCycle, setBaselineCycle] = useState('28');
  const [baselinePeriod, setBaselinePeriod] = useState('5');
  const [lutealLen, setLutealLen] = useState('14');
  const [notificationHour, setNotificationHour] = useState('9');
  const [discreet, setDiscreet] = useState(true);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const { profile: p } = await trackerApi.getProfile();
      setProfile(p);
      setMode(p.mode);
      setBaselineCycle(String(p.baseline_cycle_len));
      setBaselinePeriod(String(p.baseline_period_len));
      setLutealLen(String(p.luteal_len));
      setNotificationHour(String(p.notification_hour));
      setDiscreet(p.discreet_notifications);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t.common.error,
      });
    } finally {
      setLoading(false);
    }
  }, [t.common.error]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleSaveProfile = async () => {
    hapticConfirm();
    setSaving(true);
    setFeedback(null);
    try {
      const detectedTz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || profile?.timezone || 'UTC';

      const res = await trackerApi.updateProfile({
        timezone: detectedTz,
        mode,
        baseline_cycle_len: Math.min(90, Math.max(15, Number(baselineCycle) || 28)),
        baseline_period_len: Math.min(15, Math.max(1, Number(baselinePeriod) || 5)),
        luteal_len: Math.min(20, Math.max(8, Number(lutealLen) || 14)),
        notification_hour: Math.min(23, Math.max(0, Number(notificationHour) || 9)),
        discreet_notifications: discreet,
      });

      setProfile(res.profile);
      hapticSuccess();
      setFeedback({ type: 'ok', text: t.settings.profileSaved });
      onDataMutated();
    } catch (err) {
      hapticError();
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t.common.error,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRegisterPush = async () => {
    hapticConfirm();
    setBusyAction('push');
    setFeedback(null);
    try {
      const dash = await trackerApi.getDashboard(getTodayLocalIso()).catch(() => null);
      const res = await enableDiscreetReminders(profile, dash?.predictions ?? null, 2);
      const baseText =
        res.mode === 'remote_and_local' ? t.settings.pushRegistered : t.settings.pushLocalEnabled;
      hapticSuccess();
      setFeedback({
        type: 'ok',
        text: res.scheduledForDate ? `${baseText} (${res.scheduledForDate})` : baseText,
      });
    } catch (err) {
      hapticError();
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t.common.error,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExport = async (format: 'json' | 'csv') => {
    hapticConfirm();
    setBusyAction(`export-${format}`);
    setFeedback(null);
    try {
      const content = await trackerApi.exportData(format);
      const filename = `period-tracker-export-${new Date().toISOString().slice(0, 10)}.${format}`;

      if (Platform.OS === 'web') {
        const blob = new Blob([content], {
          type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
      } else {
        const exportFile = new ExpoFile(Paths.cache, filename);
        exportFile.write(content);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(exportFile.uri);
        }
      }

      hapticSuccess();
      setFeedback({ type: 'ok', text: `Exported ${filename}` });
    } catch (err) {
      hapticError();
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t.common.error,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAccount = async () => {
    if (deletePhrase.trim() !== 'DELETE_MY_ACCOUNT') {
      hapticError();
      setFeedback({ type: 'err', text: 'Please type DELETE_MY_ACCOUNT exactly.' });
      return;
    }
    hapticConfirm();
    setBusyAction('delete');
    setFeedback(null);
    try {
      await trackerApi.deleteAccount();
      hapticSuccess();
      await supabase.auth.signOut();
    } catch (err) {
      hapticError();
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t.common.error,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignOut = async () => {
    hapticSelection();
    await supabase.auth.signOut();
  };

  const themeLabel = (pref: ThemePreference) => {
    if (pref === 'system') return t.settings.themeSystem;
    if (pref === 'light') return t.settings.themeLight;
    return t.settings.themeDark;
  };

  if (loading && !profile) {
    return <SettingsSkeleton />;
  }

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.innerColumn}>
        <FadeInView delay={0} distance={8}>
          <AppText variant="title">{t.settings.title}</AppText>
        </FadeInView>

        {feedback ? (
          <FadeInView
            duration={200}
            distance={4}
            style={[
              styles.feedbackBox,
              {
                backgroundColor:
                  feedback.type === 'ok' ? colors.successSoft : colors.dangerSoft,
              },
            ]}
          >
            <AppText
              variant="caption"
              weight="semibold"
              color={feedback.type === 'ok' ? colors.success : colors.danger}
            >
              {feedback.text}
            </AppText>
          </FadeInView>
        ) : null}

        {/* Language & Appearance (Inset-grouped minimalist sections) */}
        <FadeInView delay={40} style={styles.section}>
          <AppText variant="caption" weight="semibold" color={colors.textMuted}>
            {t.settings.language}
          </AppText>
          <View style={styles.segmentedRow}>
            <View style={styles.flex1}>
              <ScalePressable
                style={[
                  styles.segBtn,
                  {
                    borderColor: lang === 'my' ? colors.ctaBg : colors.border,
                    backgroundColor: lang === 'my' ? colors.ctaBg : colors.surface,
                  },
                ]}
                onPress={() => {
                  hapticSelection();
                  setLang('my');
                }}
              >
                <AppText
                  variant="caption"
                  weight="semibold"
                  bounded
                  color={lang === 'my' ? colors.onDarkButton : colors.text}
                >
                  မြန်မာ (Burmese)
                </AppText>
              </ScalePressable>
            </View>
            <View style={styles.flex1}>
              <ScalePressable
                style={[
                  styles.segBtn,
                  {
                    borderColor: lang === 'en' ? colors.ctaBg : colors.border,
                    backgroundColor: lang === 'en' ? colors.ctaBg : colors.surface,
                  },
                ]}
                onPress={() => {
                  hapticSelection();
                  setLang('en');
                }}
              >
                <AppText
                  variant="caption"
                  numeric
                  weight="semibold"
                  bounded
                  color={lang === 'en' ? colors.onDarkButton : colors.text}
                >
                  English
                </AppText>
              </ScalePressable>
            </View>
          </View>

          <AppText variant="caption" weight="semibold" color={colors.textMuted} style={styles.subTop}>
            {t.settings.appearance}
          </AppText>
          <View style={styles.segmentedRow}>
            {THEME_MODES.map((pref) => {
              const active = preference === pref;
              return (
                <View key={pref} style={styles.flex1}>
                  <ScalePressable
                    style={[
                      styles.segBtn,
                      {
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active ? colors.primarySoft : colors.surface,
                      },
                    ]}
                    onPress={() => {
                      hapticSelection();
                      setPreference(pref);
                    }}
                  >
                    <AppText
                      variant="caption"
                      weight="semibold"
                      bounded
                      color={active ? colors.primaryDark : colors.text}
                    >
                      {themeLabel(pref)}
                    </AppText>
                  </ScalePressable>
                </View>
              );
            })}
          </View>
        </FadeInView>

        {/* Inset-Grouped Life-Stage Modes */}
        <FadeInView delay={90} style={styles.section}>
          <AppText variant="caption" weight="semibold" color={colors.textMuted}>
            {t.settings.lifeStage}
          </AppText>
          <View
            style={[
              styles.groupedList,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {LIFE_STAGES.map((m, idx) => {
              const active = mode === m;
              return (
                <ScalePressable
                  key={m}
                  scaleTo={0.99}
                  style={[
                    styles.modeRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.border,
                    },
                    active && { backgroundColor: colors.primarySoft },
                  ]}
                  onPress={() => {
                    hapticSelection();
                    setMode(m);
                  }}
                >
                  <View
                    style={[
                      styles.radioOuter,
                      { borderColor: active ? colors.primary : colors.textMuted },
                    ]}
                  >
                    {active ? (
                      <View style={[styles.radioInner, { backgroundColor: colors.primary }]} />
                    ) : null}
                  </View>
                  <AppText
                    variant="body"
                    weight={active ? 'semibold' : 'regular'}
                    color={active ? colors.primaryDark : colors.text}
                  >
                    {t.modes[m]}
                  </AppText>
                </ScalePressable>
              );
            })}
          </View>
        </FadeInView>

        {/* Baselines & Discreet Reminders */}
        <FadeInView delay={140} style={styles.section}>
          <AppText variant="caption" weight="semibold" color={colors.textMuted}>
            {t.settings.baselines}
          </AppText>
          <View
            style={[
              styles.groupedBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.inputRow}>
              <View style={styles.inputHalf}>
                <AppText variant="caption" color={colors.textSecondary}>
                  {t.settings.baselineCycle}
                </AppText>
                <TextInput
                  style={[
                    styles.input,
                    inputFont,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.surfaceSubtle,
                      color: colors.text,
                    },
                  ]}
                  keyboardType="number-pad"
                  value={baselineCycle}
                  onChangeText={setBaselineCycle}
                />
              </View>
              <View style={styles.inputHalf}>
                <AppText variant="caption" color={colors.textSecondary}>
                  {t.settings.baselinePeriod}
                </AppText>
                <TextInput
                  style={[
                    styles.input,
                    inputFont,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.surfaceSubtle,
                      color: colors.text,
                    },
                  ]}
                  keyboardType="number-pad"
                  value={baselinePeriod}
                  onChangeText={setBaselinePeriod}
                />
              </View>
            </View>

            <View style={styles.inputRow}>
              <View style={styles.inputHalf}>
                <AppText variant="caption" color={colors.textSecondary}>
                  {t.settings.lutealLen}
                </AppText>
                <TextInput
                  style={[
                    styles.input,
                    inputFont,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.surfaceSubtle,
                      color: colors.text,
                    },
                  ]}
                  keyboardType="number-pad"
                  value={lutealLen}
                  onChangeText={setLutealLen}
                />
              </View>
              <View style={styles.inputHalf}>
                <AppText variant="caption" color={colors.textSecondary}>
                  {t.settings.notificationHour}
                </AppText>
                <TextInput
                  style={[
                    styles.input,
                    inputFont,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.surfaceSubtle,
                      color: colors.text,
                    },
                  ]}
                  keyboardType="number-pad"
                  value={notificationHour}
                  onChangeText={setNotificationHour}
                />
              </View>
            </View>

            <View style={[styles.switchRow, { borderTopColor: colors.border }]}>
              <View style={styles.flex1}>
                <AppText variant="body" weight="semibold">
                  {t.settings.discreetToggle}
                </AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  {t.settings.discreetHint}
                </AppText>
              </View>
              <Switch
                value={discreet}
                onValueChange={(v) => {
                  hapticSelection();
                  setDiscreet(v);
                }}
                trackColor={{ false: colors.borderStrong, true: colors.primaryBorder }}
                thumbColor={discreet ? colors.primary : colors.surface}
              />
            </View>

            <ScalePressable
              style={[
                styles.primaryBtn,
                { backgroundColor: colors.ctaBg },
                saving && styles.disabledBtn,
              ]}
              onPress={() => void handleSaveProfile()}
              disabled={saving}
              accessibilityLabel={t.settings.saveProfile}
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
                  {t.settings.saveProfile}
                </AppText>
              )}
            </ScalePressable>
          </View>
        </FadeInView>

        {/* Reminders */}
        <FadeInView delay={180} style={styles.section}>
          <AppText variant="caption" weight="semibold" color={colors.textMuted}>
            {t.settings.pushSection}
          </AppText>
          <ScalePressable
            style={[
              styles.secondaryBtn,
              { borderColor: colors.primaryBorder, backgroundColor: colors.primarySoft },
            ]}
            onPress={() => void handleRegisterPush()}
            disabled={busyAction !== null}
            accessibilityLabel={t.settings.enablePush}
          >
            {busyAction === 'push' ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <>
                <Ionicons name="notifications-outline" size={17} color={colors.primary} />
                <AppText variant="caption" weight="semibold" bounded color={colors.primaryDark}>
                  {t.settings.enablePush}
                </AppText>
              </>
            )}
          </ScalePressable>
        </FadeInView>

        {/* Data Portability & Account Deletion */}
        <FadeInView delay={210} style={styles.section}>
          <AppText variant="caption" weight="semibold" color={colors.textMuted}>
            {t.settings.privacySection}
          </AppText>

          <View style={styles.segmentedRow}>
            <View style={styles.flex1}>
              <ScalePressable
                style={[
                  styles.secondaryBtn,
                  { borderColor: colors.border, backgroundColor: colors.surface },
                ]}
                onPress={() => void handleExport('json')}
                disabled={busyAction !== null}
              >
                <Ionicons name="download-outline" size={16} color={colors.primary} />
                <AppText variant="caption" weight="semibold" bounded color={colors.text}>
                  {t.settings.exportJson}
                </AppText>
              </ScalePressable>
            </View>

            <View style={styles.flex1}>
              <ScalePressable
                style={[
                  styles.secondaryBtn,
                  { borderColor: colors.border, backgroundColor: colors.surface },
                ]}
                onPress={() => void handleExport('csv')}
                disabled={busyAction !== null}
              >
                <Ionicons name="document-text-outline" size={16} color={colors.primary} />
                <AppText variant="caption" weight="semibold" bounded color={colors.text}>
                  {t.settings.exportCsv}
                </AppText>
              </ScalePressable>
            </View>
          </View>

          {!showDeleteConfirm ? (
            <ScalePressable
              style={[
                styles.dangerOutlineBtn,
                { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
              ]}
              onPress={() => {
                hapticSelection();
                setShowDeleteConfirm(true);
              }}
            >
              <Ionicons name="trash-outline" size={16} color={colors.danger} />
              <AppText variant="caption" weight="semibold" bounded color={colors.danger}>
                {t.settings.deleteAccount}
              </AppText>
            </ScalePressable>
          ) : (
            <FadeInView
              duration={200}
              distance={4}
              style={[styles.deleteConfirmBox, { backgroundColor: colors.dangerSoft }]}
            >
              <AppText variant="caption" weight="semibold" color={colors.danger}>
                {t.settings.deleteWarning}
              </AppText>
              <TextInput
                style={[
                  styles.input,
                  inputFont,
                  {
                    borderColor: colors.danger,
                    backgroundColor: colors.surface,
                    color: colors.text,
                  },
                ]}
                placeholder="DELETE_MY_ACCOUNT"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="characters"
                value={deletePhrase}
                onChangeText={setDeletePhrase}
              />
              <View style={styles.segmentedRow}>
                <View style={styles.flex1}>
                  <ScalePressable
                    style={[
                      styles.secondaryBtn,
                      { borderColor: colors.border, backgroundColor: colors.surface },
                    ]}
                    onPress={() => {
                      setShowDeleteConfirm(false);
                      setDeletePhrase('');
                    }}
                  >
                    <AppText variant="caption" weight="semibold" bounded color={colors.text}>
                      {t.common.cancel}
                    </AppText>
                  </ScalePressable>
                </View>
                <View style={styles.flex1}>
                  <ScalePressable
                    style={[styles.dangerSolidBtn, { backgroundColor: colors.danger }]}
                    onPress={() => void handleDeleteAccount()}
                    disabled={busyAction === 'delete'}
                  >
                    <AppText variant="micro" bounded color={colors.onPrimary}>
                      {t.settings.deleteConfirmBtn}
                    </AppText>
                  </ScalePressable>
                </View>
              </View>
            </FadeInView>
          )}

          <ScalePressable
            style={[
              styles.signOutBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={() => void handleSignOut()}
          >
            <Ionicons name="log-out-outline" size={18} color={colors.textSecondary} />
            <AppText variant="body" weight="semibold" bounded color={colors.textSecondary}>
              {t.settings.signOut}
            </AppText>
          </ScalePressable>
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
    gap: 20,
  },
  flex1: { flex: 1 },
  subTop: { marginTop: 6 },
  section: { gap: 10 },
  feedbackBox: { borderRadius: RADIUS.sm, padding: 12 },
  segmentedRow: { flexDirection: 'row', gap: 10 },
  segBtn: {
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupedList: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: { width: 9, height: 9, borderRadius: 4.5 },
  groupedBox: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  inputRow: { flexDirection: 'row', gap: 10 },
  inputHalf: { flex: 1, gap: 5 },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    minHeight: 44,
    paddingVertical: 10,
    fontSize: 14,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  primaryBtn: {
    borderRadius: RADIUS.sm,
    minHeight: 46,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledBtn: { opacity: 0.6 },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  dangerOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    paddingVertical: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  deleteConfirmBox: {
    gap: 10,
    padding: 14,
    borderRadius: RADIUS.sm,
  },
  dangerSolidBtn: {
    borderRadius: RADIUS.sm,
    minHeight: 44,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    paddingVertical: 11,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    marginTop: 4,
  },
});
