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
import { GIFT_DEDICATION, GIFT_RECIPIENT_NAME } from '../config/gift';
import { interpolate, useI18n } from '../i18n';
import { getTodayLocalIso, trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSelection, hapticSuccess } from '../services/haptics';
import { enableDiscreetReminders } from '../services/reminders';
import { supabase } from '../services/supabase';
import { useTheme } from '../theme/ThemeContext';
import { MAX_WEB_WIDTH, RADIUS, type ColorTokens, type ThemePreference } from '../theme/tokens';
import type { AvatarColor, LifeStageMode, Profile } from '../types/api';
import { formatHour } from '../utils/dates';

const LIFE_STAGES: LifeStageMode[] = [
  'tracking',
  'trying_to_conceive',
  'pregnant',
  'postpartum',
  'perimenopause',
];

const THEME_MODES: ThemePreference[] = ['system', 'light', 'dark'];
const AVATAR_TONES: AvatarColor[] = ['rose', 'sage', 'iris', 'ochre', 'slate'];

function getAvatarTonePalette(colors: ColorTokens, tone: AvatarColor) {
  switch (tone) {
    case 'sage':
      return { bg: colors.ovulatorySoft, fg: colors.ovulatory };
    case 'iris':
      return { bg: colors.follicularSoft, fg: colors.follicular };
    case 'ochre':
      return { bg: colors.lutealSoft, fg: colors.luteal };
    case 'slate':
      return { bg: colors.pausedSoft, fg: colors.paused };
    default:
      return { bg: colors.primarySoft, fg: colors.primary };
  }
}

interface StepperRowProps {
  label: string;
  displayValue: string;
  onDecrement: () => void;
  onIncrement: () => void;
  canDecrement: boolean;
  canIncrement: boolean;
  isFirst?: boolean;
}

function StepperRow({
  label,
  displayValue,
  onDecrement,
  onIncrement,
  canDecrement,
  canIncrement,
  isFirst = false,
}: StepperRowProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.stepperRow,
        !isFirst && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
      ]}
    >
      <AppText variant="body" weight="medium" style={styles.flex1}>
        {label}
      </AppText>
      <View style={styles.stepperControls}>
        <ScalePressable
          onPress={() => {
            if (!canDecrement) return;
            hapticSelection();
            onDecrement();
          }}
          disabled={!canDecrement}
          hitSlop={6}
          style={[
            styles.stepBtn,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
              opacity: canDecrement ? 1 : 0.4,
            },
          ]}
          accessibilityLabel={`Decrease ${label}`}
        >
          <Ionicons name="remove" size={17} color={colors.text} />
        </ScalePressable>

        <AppText variant="subheading" numeric weight="bold" bounded style={styles.stepperVal}>
          {displayValue}
        </AppText>

        <ScalePressable
          onPress={() => {
            if (!canIncrement) return;
            hapticSelection();
            onIncrement();
          }}
          disabled={!canIncrement}
          hitSlop={6}
          style={[
            styles.stepBtn,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
              opacity: canIncrement ? 1 : 0.4,
            },
          ]}
          accessibilityLabel={`Increase ${label}`}
        >
          <Ionicons name="add" size={17} color={colors.text} />
        </ScalePressable>
      </View>
    </View>
  );
}

interface Props {
  onDataMutated: () => void;
  onOpenGiftNote: () => void;
}

export function ProfileScreen({ onDataMutated, onOpenGiftNote }: Props) {
  const { lang, setLang, t } = useI18n();
  const { colors, preference, setPreference } = useTheme();
  const inputFont = getInputFontStyle(lang);

  const [email, setEmail] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingIdentity, setEditingIdentity] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [birthYearText, setBirthYearText] = useState('');
  const [avatarColor, setAvatarColor] = useState<AvatarColor>('rose');
  const [mode, setMode] = useState<LifeStageMode>('tracking');
  const [baselineCycle, setBaselineCycle] = useState(28);
  const [baselinePeriod, setBaselinePeriod] = useState(5);
  const [lutealLen, setLutealLen] = useState(14);
  const [notificationHour, setNotificationHour] = useState(9);
  const [discreet, setDiscreet] = useState(true);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const [{ profile: p }, userRes] = await Promise.all([
        trackerApi.getProfile(),
        supabase.auth.getUser(),
      ]);
      setEmail(userRes.data.user?.email ?? null);
      setProfile(p);
      setDisplayName(p.display_name ?? '');
      setBirthYearText(p.birth_year ? String(p.birth_year) : '');
      setAvatarColor(p.avatar_color ?? 'rose');
      setMode(p.mode);
      setBaselineCycle(p.baseline_cycle_len);
      setBaselinePeriod(p.baseline_period_len);
      setLutealLen(p.luteal_len);
      setNotificationHour(p.notification_hour);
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

      let parsedBirthYear: number | null = null;
      if (birthYearText.trim().length > 0) {
        const yr = Number(birthYearText.trim());
        if (!Number.isInteger(yr) || yr < 1940 || yr > 2020) {
          throw new Error('Birth year must be between 1940 and 2020.');
        }
        parsedBirthYear = yr;
      }

      const res = await trackerApi.updateProfile({
        display_name: displayName.trim().length > 0 ? displayName.trim() : null,
        birth_year: parsedBirthYear,
        avatar_color: avatarColor,
        timezone: detectedTz,
        mode,
        baseline_cycle_len: baselineCycle,
        baseline_period_len: baselinePeriod,
        luteal_len: lutealLen,
        notification_hour: notificationHour,
        discreet_notifications: discreet,
      });

      setProfile(res.profile);
      setEditingIdentity(false);
      hapticSuccess();
      setFeedback({ type: 'ok', text: t.profile.profileSaved });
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
        res.mode === 'remote_and_local' ? t.profile.pushRegistered : t.profile.pushLocalEnabled;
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
      const filename = `win-cycle-export-${new Date().toISOString().slice(0, 10)}.${format}`;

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
    if (pref === 'system') return t.profile.themeSystem;
    if (pref === 'light') return t.profile.themeLight;
    return t.profile.themeDark;
  };

  if (loading && !profile) {
    return <SettingsSkeleton />;
  }

  const avatarPalette = getAvatarTonePalette(colors, avatarColor);
  const resolvedName = displayName.trim() || GIFT_RECIPIENT_NAME;
  const initialChar = resolvedName.charAt(0).toUpperCase();
  const keepsake = GIFT_DEDICATION[lang];
  const parsedAge =
    birthYearText.trim().length === 4 && !Number.isNaN(Number(birthYearText))
      ? new Date().getFullYear() - Number(birthYearText)
      : null;

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.innerColumn}>
        {/* Personal Profile Identity Header */}
        <FadeInView delay={0} distance={8} style={styles.profileHeader}>
          <View style={[styles.avatarCircle, { backgroundColor: avatarPalette.bg }]}>
            {initialChar ? (
              <AppText variant="title" weight="bold" bounded color={avatarPalette.fg}>
                {initialChar}
              </AppText>
            ) : (
              <Ionicons name="person-outline" size={26} color={avatarPalette.fg} />
            )}
          </View>

          <View style={styles.identityMeta}>
            <AppText variant="title" numberOfLines={1}>
              {resolvedName}
            </AppText>
            <View style={styles.subMetaRow}>
              {email ? (
                <AppText variant="caption" numeric color={colors.textMuted} numberOfLines={1}>
                  {email}
                </AppText>
              ) : null}
              {parsedAge !== null && parsedAge >= 10 && parsedAge <= 90 ? (
                <View style={[styles.agePill, { backgroundColor: colors.surfaceMuted }]}>
                  <AppText variant="micro" bounded color={colors.textSecondary}>
                    {interpolate(t.profile.ageLabel, { age: parsedAge })}
                  </AppText>
                </View>
              ) : null}
            </View>
          </View>

          <ScalePressable
            onPress={() => {
              hapticSelection();
              setEditingIdentity((v) => !v);
            }}
            style={[
              styles.editPill,
              {
                backgroundColor: editingIdentity ? colors.primarySoft : colors.surface,
                borderColor: editingIdentity ? colors.primaryBorder : colors.border,
              },
            ]}
            accessibilityLabel={t.profile.editProfile}
          >
            <AppText
              variant="micro"
              bounded
              color={editingIdentity ? colors.primaryDark : colors.textSecondary}
            >
              {editingIdentity ? t.profile.closeEdit : t.profile.editProfile}
            </AppText>
          </ScalePressable>
        </FadeInView>

        {/* Inline Editable Profile Identity Drawer */}
        {editingIdentity ? (
          <FadeInView
            duration={220}
            distance={6}
            style={[
              styles.groupedBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.fieldGap}>
              <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
                {t.profile.displayName}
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
                placeholder={t.profile.displayNamePlaceholder}
                placeholderTextColor={colors.textMuted}
                textContentType="name"
                autoComplete="name"
                value={displayName}
                onChangeText={setDisplayName}
              />
            </View>

            <View style={styles.fieldGap}>
              <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
                {t.profile.birthYear}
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
                placeholder={t.profile.birthYearPlaceholder}
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
                maxLength={4}
                value={birthYearText}
                onChangeText={setBirthYearText}
              />
            </View>

            <View style={styles.fieldGap}>
              <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
                {t.profile.avatarColor}
              </AppText>
              <View style={styles.swatchRow}>
                {AVATAR_TONES.map((tone) => {
                  const pal = getAvatarTonePalette(colors, tone);
                  const selected = avatarColor === tone;
                  return (
                    <ScalePressable
                      key={tone}
                      onPress={() => {
                        hapticSelection();
                        setAvatarColor(tone);
                      }}
                      style={[
                        styles.swatchOuter,
                        { borderColor: selected ? pal.fg : 'transparent' },
                      ]}
                      accessibilityLabel={`Avatar color ${tone}`}
                    >
                      <View style={[styles.swatchDot, { backgroundColor: pal.fg }]} />
                    </ScalePressable>
                  );
                })}
              </View>
            </View>

            <ScalePressable
              style={[
                styles.primaryBtn,
                { backgroundColor: colors.ctaBg },
                saving && styles.disabledBtn,
              ]}
              onPress={() => void handleSaveProfile()}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={colors.onDarkButton} />
              ) : (
                <AppText variant="subheading" weight="semibold" bounded color={colors.onDarkButton}>
                  {t.profile.saveProfile}
                </AppText>
              )}
            </ScalePressable>
          </FadeInView>
        ) : null}

        {/* Unified Personal Cycle Summary Strip */}
        <FadeInView
          delay={50}
          style={[
            styles.statStrip,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={[styles.statCell, { borderRightColor: colors.border }]}>
            <AppText variant="heading" numeric weight="bold">
              {baselineCycle}d
            </AppText>
            <AppText variant="micro" bounded color={colors.textMuted}>
              {t.profile.statCycle}
            </AppText>
          </View>
          <View style={[styles.statCell, { borderRightColor: colors.border }]}>
            <AppText variant="heading" numeric weight="bold">
              {baselinePeriod}d
            </AppText>
            <AppText variant="micro" bounded color={colors.textMuted}>
              {t.profile.statPeriod}
            </AppText>
          </View>
          <View style={styles.statCellLast}>
            <AppText variant="caption" weight="bold" bounded numberOfLines={1}>
              {t.modes[mode]}
            </AppText>
            <AppText variant="micro" bounded color={colors.textMuted}>
              {t.profile.statMode}
            </AppText>
          </View>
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

        {/* Life-Stage Goal */}
        <FadeInView delay={90} style={styles.section}>
          <AppText variant="caption" weight="semibold" color={colors.textMuted}>
            {t.profile.lifeStage}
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

        {/* Cycle & Reminder Steppers (effortless 1-tap +/-) */}
        <FadeInView delay={130} style={styles.section}>
          <AppText variant="caption" weight="semibold" color={colors.textMuted}>
            {t.profile.cycleDefaultsTitle}
          </AppText>
          <View
            style={[
              styles.groupedList,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <StepperRow
              isFirst
              label={t.profile.baselineCycle}
              displayValue={`${baselineCycle}d`}
              canDecrement={baselineCycle > 18}
              canIncrement={baselineCycle < 60}
              onDecrement={() => setBaselineCycle((v) => v - 1)}
              onIncrement={() => setBaselineCycle((v) => v + 1)}
            />
            <StepperRow
              label={t.profile.baselinePeriod}
              displayValue={`${baselinePeriod}d`}
              canDecrement={baselinePeriod > 1}
              canIncrement={baselinePeriod < 12}
              onDecrement={() => setBaselinePeriod((v) => v - 1)}
              onIncrement={() => setBaselinePeriod((v) => v + 1)}
            />
            <StepperRow
              label={t.profile.lutealLen}
              displayValue={`${lutealLen}d`}
              canDecrement={lutealLen > 9}
              canIncrement={lutealLen < 18}
              onDecrement={() => setLutealLen((v) => v - 1)}
              onIncrement={() => setLutealLen((v) => v + 1)}
            />
            <StepperRow
              label={t.profile.notificationHour}
              displayValue={formatHour(notificationHour)}
              canDecrement={notificationHour > 0}
              canIncrement={notificationHour < 23}
              onDecrement={() => setNotificationHour((v) => v - 1)}
              onIncrement={() => setNotificationHour((v) => v + 1)}
            />

            <View
              style={[
                styles.switchRow,
                { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
              ]}
            >
              <View style={styles.flex1}>
                <AppText variant="body" weight="medium">
                  {t.profile.discreetToggle}
                </AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  {t.profile.discreetHint}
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
          </View>

          <ScalePressable
            style={[
              styles.primaryBtn,
              { backgroundColor: colors.ctaBg },
              saving && styles.disabledBtn,
            ]}
            onPress={() => void handleSaveProfile()}
            disabled={saving}
            accessibilityLabel={t.profile.saveProfile}
          >
            {saving ? (
              <ActivityIndicator color={colors.onDarkButton} />
            ) : (
              <AppText variant="subheading" weight="semibold" bounded color={colors.onDarkButton}>
                {t.profile.saveProfile}
              </AppText>
            )}
          </ScalePressable>

          <ScalePressable
            style={[
              styles.secondaryBtn,
              { borderColor: colors.primaryBorder, backgroundColor: colors.primarySoft },
            ]}
            onPress={() => void handleRegisterPush()}
            disabled={busyAction !== null}
          >
            {busyAction === 'push' ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <>
                <Ionicons name="notifications-outline" size={17} color={colors.primary} />
                <AppText variant="caption" weight="semibold" bounded color={colors.primaryDark}>
                  {t.profile.enablePush}
                </AppText>
              </>
            )}
          </ScalePressable>
        </FadeInView>

        {/* Language & Appearance */}
        <FadeInView delay={170} style={styles.section}>
          <AppText variant="caption" weight="semibold" color={colors.textMuted}>
            {t.profile.preferencesTitle}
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

        {/* Privacy, Export & Account Controls */}
        <FadeInView delay={210} style={styles.section}>
          <AppText variant="caption" weight="semibold" color={colors.textMuted}>
            {t.profile.privacySection}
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
                  {t.profile.exportJson}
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
                  {t.profile.exportCsv}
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
                {t.profile.deleteAccount}
              </AppText>
            </ScalePressable>
          ) : (
            <FadeInView
              duration={200}
              distance={4}
              style={[styles.deleteConfirmBox, { backgroundColor: colors.dangerSoft }]}
            >
              <AppText variant="caption" weight="semibold" color={colors.danger}>
                {t.profile.deleteWarning}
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
                      {t.profile.deleteConfirmBtn}
                    </AppText>
                  </ScalePressable>
                </View>
              </View>
            </FadeInView>
          )}

          {/* Personal Keepsake Note */}
          <ScalePressable
            style={[
              styles.keepsakeRow,
              { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
            ]}
            onPress={() => {
              hapticSelection();
              onOpenGiftNote();
            }}
            accessibilityLabel={keepsake.keepsakeTitle}
          >
            <View style={[styles.keepsakeIconWrap, { backgroundColor: colors.surface }]}>
              <Ionicons name="heart-outline" size={18} color={colors.primary} />
            </View>
            <View style={styles.flex1}>
              <AppText variant="body" weight="semibold" color={colors.primaryDark}>
                {keepsake.keepsakeTitle}
              </AppText>
              <AppText variant="caption" color={colors.textSecondary}>
                {keepsake.keepsakeSubtitle}
              </AppText>
            </View>
            <Ionicons name="chevron-forward" size={17} color={colors.primary} />
          </ScalePressable>

          <ScalePressable
            style={[
              styles.signOutBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={() => void handleSignOut()}
          >
            <Ionicons name="log-out-outline" size={18} color={colors.textSecondary} />
            <AppText variant="body" weight="semibold" bounded color={colors.textSecondary}>
              {t.profile.signOut}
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
    gap: 18,
  },
  flex1: { flex: 1 },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityMeta: {
    flex: 1,
    gap: 3,
  },
  subMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  agePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  editPill: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  statStrip: {
    flexDirection: 'row',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingVertical: 13,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
  },
  statCellLast: {
    flex: 1.3,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 6,
  },
  section: { gap: 10 },
  fieldGap: { gap: 6 },
  swatchRow: { flexDirection: 'row', gap: 12, paddingVertical: 4 },
  swatchOuter: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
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
  groupedBox: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: 16,
    gap: 14,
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
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 52,
    gap: 10,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperVal: {
    minWidth: 74,
    textAlign: 'center',
  },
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
    paddingHorizontal: 14,
    paddingVertical: 12,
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
  keepsakeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    marginTop: 4,
  },
  keepsakeIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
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
