import { Ionicons } from '@expo/vector-icons';
import { File as ExpoFile, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { AppText, getInputFontStyle } from '../components/AppText';
import { BmiCard } from '../components/BmiCard';
import { CouponsModal } from '../components/CouponsModal';
import { FadeInView, ScalePressable } from '../components/Motion';
import { PrimaryActionButton } from '../components/PrimaryActionButton';
import { SectionHeader } from '../components/SectionHeader';
import { SettingsRow } from '../components/SettingsRow';
import { SettingsSkeleton } from '../components/Skeleton';
import { GIFT_DEDICATION, GIFT_RECIPIENT_NAME } from '../config/gift';
import { interpolate, useI18n } from '../i18n';
import { getTodayLocalIso, trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSelection, hapticSuccess } from '../services/haptics';
import { enableDiscreetReminders } from '../services/reminders';
import { supabase } from '../services/supabase';
import { useTheme } from '../theme/ThemeContext';
import {
  getElevation,
  MAX_WEB_WIDTH,
  RADIUS,
  type ColorTokens,
  type ThemePreference,
} from '../theme/tokens';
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
      return { bg: colors.fertileSoft, fg: colors.fertile };
    case 'iris':
      return { bg: colors.lavenderSoft, fg: colors.lavender };
    case 'ochre':
      return { bg: colors.lutealSoft, fg: colors.luteal };
    case 'slate':
      return { bg: colors.pausedSoft, fg: colors.paused };
    default:
      return { bg: colors.primarySoft, fg: colors.primary };
  }
}

interface StepperControlProps {
  value: string;
  onDec: () => void;
  onInc: () => void;
  canDec: boolean;
  canInc: boolean;
  label: string;
}

function StepperControl({ value, onDec, onInc, canDec, canInc, label }: StepperControlProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.stepperWrap}>
      <ScalePressable
        onPress={() => {
          if (!canDec) return;
          hapticSelection();
          onDec();
        }}
        disabled={!canDec}
        hitSlop={6}
        style={[
          styles.stepBtn,
          { backgroundColor: colors.surfaceSubtle, borderColor: colors.border, opacity: canDec ? 1 : 0.4 },
        ]}
        accessibilityLabel={`Decrease ${label}`}
      >
        <Ionicons name="remove" size={16} color={colors.text} />
      </ScalePressable>
      <AppText variant="caption" numeric weight="bold" bounded style={styles.stepVal}>
        {value}
      </AppText>
      <ScalePressable
        onPress={() => {
          if (!canInc) return;
          hapticSelection();
          onInc();
        }}
        disabled={!canInc}
        hitSlop={6}
        style={[
          styles.stepBtn,
          { backgroundColor: colors.surfaceSubtle, borderColor: colors.border, opacity: canInc ? 1 : 0.4 },
        ]}
        accessibilityLabel={`Increase ${label}`}
      >
        <Ionicons name="add" size={16} color={colors.text} />
      </ScalePressable>
    </View>
  );
}

interface Props {
  onDataMutated: () => void;
  onOpenGiftNote: () => void;
}

export function ProfileScreen({ onDataMutated, onOpenGiftNote }: Props) {
  const { lang, setLang, t } = useI18n();
  const { colors, isDark, preference, setPreference } = useTheme();
  const inputFont = getInputFontStyle(lang);

  const [email, setEmail] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingIdentity, setEditingIdentity] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [birthYearText, setBirthYearText] = useState('');
  const [avatarColor, setAvatarColor] = useState<AvatarColor>('rose');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarImgErr, setAvatarImgErr] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [mode, setMode] = useState<LifeStageMode>('tracking');
  const [baselineCycle, setBaselineCycle] = useState(28);
  const [baselinePeriod, setBaselinePeriod] = useState(5);
  const [lutealLen, setLutealLen] = useState(14);
  const [notificationHour, setNotificationHour] = useState(9);
  const [discreet, setDiscreet] = useState(true);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showCoupons, setShowCoupons] = useState(false);
  const [secretTaps, setSecretTaps] = useState(0);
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
      setAvatarUrl(p.avatar_url ?? null);
      setAvatarImgErr(false);
      setMode(p.mode);
      setBaselineCycle(p.baseline_cycle_len);
      setBaselinePeriod(p.baseline_period_len);
      setLutealLen(p.luteal_len);
      setNotificationHour(p.notification_hour);
      setDiscreet(p.discreet_notifications);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : t.common.error });
    } finally {
      setLoading(false);
    }
  }, [t.common.error]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handlePickAvatar = async () => {
    hapticSelection();
    setFeedback(null);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        hapticError();
        setFeedback({
          type: 'err',
          text:
            lang === 'my'
              ? 'ဓာတ်ပုံရွေးရန် Gallery ခွင့်ပြုချက် လိုအပ်ပါသည်။'
              : 'Photo library permission is required to upload a profile picture.',
        });
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.75,
        base64: true,
      });
      if (result.canceled || !result.assets[0]) return;

      const asset = result.assets[0];
      setUploadingPhoto(true);
      const uploadedUrl = await trackerApi.uploadAvatar(
        asset.uri,
        asset.mimeType ?? 'image/jpeg',
        asset.base64,
      );
      const res = await trackerApi.updateProfile({ avatar_url: uploadedUrl });
      setProfile(res.profile);
      setAvatarUrl(uploadedUrl);
      setAvatarImgErr(false);
      hapticSuccess();
      setFeedback({
        type: 'ok',
        text: lang === 'my' ? 'ပရိုဖိုင်ဓာတ်ပုံ ပြောင်းလဲပြီးပါပြီ။' : 'Profile photo updated.',
      });
      onDataMutated();
    } catch (err) {
      hapticError();
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : t.common.error });
    } finally {
      setUploadingPhoto(false);
    }
  };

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
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : t.common.error });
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
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : t.common.error });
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
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : t.common.error });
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
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : t.common.error });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignOut = async () => {
    hapticSelection();
    await supabase.auth.signOut();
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

  const themeLabel = (pref: ThemePreference) => {
    if (pref === 'system') return t.profile.themeSystem;
    if (pref === 'light') return t.profile.themeLight;
    return t.profile.themeDark;
  };

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.innerColumn}>
        {/* 1. User Profile Card */}
        <FadeInView
          delay={0}
          distance={6}
          style={[
            styles.profileCard,
            getElevation('card', isDark),
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.profileTopRow}>
            <ScalePressable
              onPress={() => void handlePickAvatar()}
              disabled={uploadingPhoto}
              style={styles.avatarTouch}
              accessibilityLabel={t.profile.changePhoto}
            >
              <View style={[styles.avatarCircle, { backgroundColor: avatarPalette.bg }]}>
                {uploadingPhoto ? (
                  <ActivityIndicator color={avatarPalette.fg} />
                ) : avatarUrl && !avatarImgErr ? (
                  <Image
                    source={{ uri: avatarUrl }}
                    style={styles.avatarImage}
                    onError={() => setAvatarImgErr(true)}
                  />
                ) : (
                  <AppText variant="title" weight="bold" bounded color={avatarPalette.fg}>
                    {initialChar}
                  </AppText>
                )}
              </View>
              <View
                style={[
                  styles.cameraBadge,
                  { backgroundColor: colors.primary, borderColor: colors.surface },
                ]}
              >
                <Ionicons name="camera" size={11} color={colors.onPrimary} />
              </View>
            </ScalePressable>

            <View style={styles.flex1}>
              <ScalePressable
                scaleTo={0.99}
                onPress={() => {
                  const next = secretTaps + 1;
                  if (next >= 7) {
                    setSecretTaps(0);
                    hapticSuccess();
                    onOpenGiftNote();
                  } else {
                    setSecretTaps(next);
                  }
                }}
                accessibilityLabel={resolvedName}
              >
                <AppText variant="title" numberOfLines={1}>
                  {resolvedName}
                </AppText>
              </ScalePressable>
              <View style={styles.subMetaRow}>
                {email ? (
                  <AppText variant="caption" numeric color={colors.textMuted} numberOfLines={1}>
                    {email}
                  </AppText>
                ) : null}
                {parsedAge !== null && parsedAge >= 10 && parsedAge <= 90 ? (
                  <View style={[styles.agePill, { backgroundColor: colors.lavenderSoft }]}>
                    <AppText variant="micro" bounded color={colors.lavender}>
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
                  backgroundColor: editingIdentity ? colors.primarySoft : colors.surfaceMuted,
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
          </View>

          <View style={[styles.statRow, { borderTopColor: colors.border }]}>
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
          </View>
        </FadeInView>

        {/* Inline Edit Identity Drawer */}
        {editingIdentity ? (
          <FadeInView
            duration={220}
            style={[
              styles.editBox,
              getElevation('card', isDark),
              { backgroundColor: colors.surface, borderColor: colors.primaryBorder },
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
                  { borderColor: colors.border, backgroundColor: colors.surfaceSubtle, color: colors.text },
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
                  { borderColor: colors.border, backgroundColor: colors.surfaceSubtle, color: colors.text },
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
                  return (
                    <ScalePressable
                      key={tone}
                      onPress={() => {
                        hapticSelection();
                        setAvatarColor(tone);
                      }}
                      style={[
                        styles.swatchOuter,
                        { borderColor: avatarColor === tone ? pal.fg : 'transparent' },
                      ]}
                      accessibilityLabel={`Avatar color ${tone}`}
                    >
                      <View style={[styles.swatchDot, { backgroundColor: pal.fg }]} />
                    </ScalePressable>
                  );
                })}
              </View>
            </View>

            <PrimaryActionButton
              label={t.profile.saveProfile}
              icon="checkmark"
              loading={saving}
              onPress={() => void handleSaveProfile()}
            />
          </FadeInView>
        ) : null}

        {feedback ? (
          <FadeInView
            duration={200}
            style={[
              styles.feedbackBox,
              { backgroundColor: feedback.type === 'ok' ? colors.successSoft : colors.dangerSoft },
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

        {/* BMI Calculator */}
        <FadeInView delay={30}>
          <BmiCard age={parsedAge} />
        </FadeInView>

        {/* 2. Life-Stage Goal */}
        <FadeInView delay={50} style={styles.section}>
          <SectionHeader title={t.profile.lifeStage} />
          <View
            style={[
              styles.groupedCard,
              getElevation('card', isDark),
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {LIFE_STAGES.map((m, idx) => {
              const active = mode === m;
              return (
                <ScalePressable
                  key={m}
                  scaleTo={0.99}
                  onPress={() => {
                    hapticSelection();
                    setMode(m);
                  }}
                  accessibilityLabel={t.modes[m]}
                  style={[
                    styles.modeRow,
                    idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    active && { backgroundColor: colors.primarySoft },
                  ]}
                >
                  <Ionicons
                    name={active ? 'radio-button-on' : 'radio-button-off'}
                    size={19}
                    color={active ? colors.primary : colors.textMuted}
                  />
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

        {/* 3. Cycle Preferences & Reminder Settings */}
        <FadeInView delay={90} style={styles.section}>
          <SectionHeader title={t.profile.cycleDefaultsTitle} />
          <View
            style={[
              styles.groupedCard,
              getElevation('card', isDark),
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <SettingsRow
              isFirst
              icon="repeat-outline"
              label={t.profile.baselineCycle}
              trailing={
                <StepperControl
                  label={t.profile.baselineCycle}
                  value={`${baselineCycle}d`}
                  canDec={baselineCycle > 18}
                  canInc={baselineCycle < 60}
                  onDec={() => setBaselineCycle((v) => v - 1)}
                  onInc={() => setBaselineCycle((v) => v + 1)}
                />
              }
            />
            <SettingsRow
              icon="water-outline"
              label={t.profile.baselinePeriod}
              trailing={
                <StepperControl
                  label={t.profile.baselinePeriod}
                  value={`${baselinePeriod}d`}
                  canDec={baselinePeriod > 1}
                  canInc={baselinePeriod < 12}
                  onDec={() => setBaselinePeriod((v) => v - 1)}
                  onInc={() => setBaselinePeriod((v) => v + 1)}
                />
              }
            />
            <SettingsRow
              icon="hourglass-outline"
              label={t.profile.lutealLen}
              trailing={
                <StepperControl
                  label={t.profile.lutealLen}
                  value={`${lutealLen}d`}
                  canDec={lutealLen > 9}
                  canInc={lutealLen < 18}
                  onDec={() => setLutealLen((v) => v - 1)}
                  onInc={() => setLutealLen((v) => v + 1)}
                />
              }
            />
            <SettingsRow
              icon="time-outline"
              label={t.profile.notificationHour}
              trailing={
                <StepperControl
                  label={t.profile.notificationHour}
                  value={formatHour(notificationHour)}
                  canDec={notificationHour > 0}
                  canInc={notificationHour < 23}
                  onDec={() => setNotificationHour((v) => v - 1)}
                  onInc={() => setNotificationHour((v) => v + 1)}
                />
              }
            />
            <SettingsRow
              icon="eye-off-outline"
              label={t.profile.discreetToggle}
              hint={t.profile.discreetHint}
              toggle={{
                value: discreet,
                onChange: (v) => {
                  hapticSelection();
                  setDiscreet(v);
                },
              }}
            />
            <SettingsRow
              icon="notifications-outline"
              label={t.profile.enablePush}
              onPress={() => void handleRegisterPush()}
              value={busyAction === 'push' ? '...' : undefined}
            />
          </View>

          <PrimaryActionButton
            label={t.profile.saveProfile}
            icon="checkmark"
            loading={saving}
            onPress={() => void handleSaveProfile()}
          />
        </FadeInView>

        {/* 4. Language & Theme Settings */}
        <FadeInView delay={130} style={styles.section}>
          <SectionHeader title={t.profile.preferencesTitle} />
          <View style={styles.segmentedRow}>
            <ScalePressable
              containerStyle={styles.flex1}
              style={[
                styles.segBtn,
                {
                  borderColor: lang === 'my' ? colors.primary : colors.border,
                  backgroundColor: lang === 'my' ? colors.primarySoft : colors.surface,
                },
              ]}
              onPress={() => {
                hapticSelection();
                setLang('my');
              }}
              accessibilityLabel="Myanmar language"
            >
              <AppText
                variant="caption"
                weight="semibold"
                bounded
                color={lang === 'my' ? colors.primaryDark : colors.text}
              >
                မြန်မာ (Burmese)
              </AppText>
            </ScalePressable>
            <ScalePressable
              containerStyle={styles.flex1}
              style={[
                styles.segBtn,
                {
                  borderColor: lang === 'en' ? colors.primary : colors.border,
                  backgroundColor: lang === 'en' ? colors.primarySoft : colors.surface,
                },
              ]}
              onPress={() => {
                hapticSelection();
                setLang('en');
              }}
              accessibilityLabel="English language"
            >
              <AppText
                variant="caption"
                numeric
                weight="semibold"
                bounded
                color={lang === 'en' ? colors.primaryDark : colors.text}
              >
                English
              </AppText>
            </ScalePressable>
          </View>

          <View style={styles.segmentedRow}>
            {THEME_MODES.map((pref) => {
              const active = preference === pref;
              return (
                <ScalePressable
                  key={pref}
                  containerStyle={styles.flex1}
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
                  accessibilityLabel={themeLabel(pref)}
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
              );
            })}
          </View>
        </FadeInView>

        {/* 5. Privacy, Data Export & Account */}
        <FadeInView delay={170} style={styles.section}>
          <SectionHeader title={t.profile.privacySection} />
          <View
            style={[
              styles.groupedCard,
              getElevation('card', isDark),
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <SettingsRow
              isFirst
              icon="heart-outline"
              label={keepsake.keepsakeTitle}
              hint={keepsake.keepsakeSubtitle}
              onPress={() => {
                hapticSelection();
                onOpenGiftNote();
              }}
            />
            <SettingsRow
              icon="ticket-outline"
              label={lang === 'my' ? 'Win အတွက် Coupons' : 'Coupons for Win'}
              hint={lang === 'my' ? 'လက်ဆောင်ကတ်လေးများ ကြည့်ရန်' : 'Redeemable gift coupons'}
              onPress={() => {
                hapticSelection();
                setShowCoupons(true);
              }}
            />
            <SettingsRow
              icon="download-outline"
              label={t.profile.exportJson}
              value={busyAction === 'export-json' ? '...' : undefined}
              onPress={() => void handleExport('json')}
            />
            <SettingsRow
              icon="document-text-outline"
              label={t.profile.exportCsv}
              value={busyAction === 'export-csv' ? '...' : undefined}
              onPress={() => void handleExport('csv')}
            />
            <SettingsRow
              icon="trash-outline"
              label={t.profile.deleteAccount}
              destructive
              onPress={() => {
                hapticSelection();
                setShowDeleteConfirm((v) => !v);
              }}
            />
            <SettingsRow
              icon="log-out-outline"
              label={t.profile.signOut}
              onPress={() => void handleSignOut()}
            />
          </View>

          {showDeleteConfirm ? (
            <FadeInView
              duration={200}
              style={[styles.deleteConfirmBox, { backgroundColor: colors.dangerSoft }]}
            >
              <AppText variant="caption" weight="semibold" color={colors.danger}>
                {t.profile.deleteWarning}
              </AppText>
              <TextInput
                style={[
                  styles.input,
                  inputFont,
                  { borderColor: colors.danger, backgroundColor: colors.surface, color: colors.text },
                ]}
                placeholder="DELETE_MY_ACCOUNT"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="characters"
                value={deletePhrase}
                onChangeText={setDeletePhrase}
              />
              <View style={styles.segmentedRow}>
                <ScalePressable
                  containerStyle={styles.flex1}
                  style={[styles.segBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
                  onPress={() => {
                    setShowDeleteConfirm(false);
                    setDeletePhrase('');
                  }}
                  accessibilityLabel={t.common.cancel}
                >
                  <AppText variant="caption" weight="semibold" bounded color={colors.text}>
                    {t.common.cancel}
                  </AppText>
                </ScalePressable>
                <ScalePressable
                  containerStyle={styles.flex1}
                  style={[styles.segBtn, { borderColor: colors.danger, backgroundColor: colors.danger }]}
                  onPress={() => void handleDeleteAccount()}
                  disabled={busyAction === 'delete'}
                  accessibilityLabel={t.profile.deleteConfirmBtn}
                >
                  <AppText variant="micro" bounded color={colors.onPrimary}>
                    {t.profile.deleteConfirmBtn}
                  </AppText>
                </ScalePressable>
              </View>
            </FadeInView>
          ) : null}
        </FadeInView>
      </View>
      <CouponsModal visible={showCoupons} onClose={() => setShowCoupons(false)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 118 },
  innerColumn: { width: '100%', maxWidth: MAX_WEB_WIDTH, alignSelf: 'center', gap: 18 },
  flex1: { flex: 1 },
  profileCard: { borderRadius: RADIUS.xl, borderWidth: 1, overflow: 'hidden' },
  profileTopRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  avatarTouch: { position: 'relative' },
  avatarCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: 62, height: 62, borderRadius: 31 },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  agePill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADIUS.pill },
  editPill: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  statRow: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 12 },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
  },
  statCellLast: { flex: 1.3, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 6 },
  editBox: { borderRadius: RADIUS.lg, borderWidth: 1, padding: 16, gap: 14 },
  fieldGap: { gap: 6 },
  input: { borderWidth: 1, borderRadius: RADIUS.sm, paddingHorizontal: 12, minHeight: 44, fontSize: 14 },
  swatchRow: { flexDirection: 'row', gap: 12, paddingVertical: 4 },
  swatchOuter: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchDot: { width: 26, height: 26, borderRadius: 13 },
  feedbackBox: { borderRadius: RADIUS.sm, padding: 12 },
  section: { gap: 10 },
  groupedCard: { borderRadius: RADIUS.lg, borderWidth: 1, overflow: 'hidden' },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  stepperWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepVal: { minWidth: 62, textAlign: 'center' },
  segmentedRow: { flexDirection: 'row', gap: 10 },
  segBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteConfirmBox: { gap: 10, padding: 14, borderRadius: RADIUS.md },
});
