import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, getInputFontStyle } from '../components/AppText';
import { LanguageToggle } from '../components/LanguageToggle';
import { BreathingAura, FadeInView, ScalePressable } from '../components/Motion';
import { useI18n } from '../i18n';
import { API_BASE_URL } from '../services/api';
import { hapticConfirm, hapticError, hapticSelection, hapticSuccess } from '../services/haptics';
import { supabase } from '../services/supabase';
import { useTheme } from '../theme/ThemeContext';
import { MAX_WEB_WIDTH, RADIUS } from '../theme/tokens';

export function AuthScreen() {
  const { lang, t } = useI18n();
  const { colors } = useTheme();
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const inputFont = getInputFontStyle(lang);

  const handleSubmit = async () => {
    setErrorMsg(null);
    setInfoMsg(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || password.length < 6) {
      hapticError();
      setErrorMsg(t.auth.password);
      return;
    }

    hapticConfirm();
    setLoading(true);
    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: `${API_BASE_URL}/auth/confirmed`,
          },
        });
        if (error) throw error;
        hapticSuccess();
        if (!data.session) {
          setInfoMsg(t.auth.checkEmail);
          setIsSignUp(false);
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) throw error;
        hapticSuccess();
      }
    } catch (err) {
      hapticError();
      setErrorMsg(err instanceof Error ? err.message : t.common.error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.innerColumn}>
            <FadeInView delay={0} distance={8} style={styles.topRow}>
              <AppText variant="micro" uppercase numeric bounded color={colors.textMuted}>
                LUNAFLOW
              </AppText>
              <LanguageToggle />
            </FadeInView>

            <FadeInView delay={70} style={styles.hero}>
              <View style={styles.logoWrap}>
                <BreathingAura color={colors.primarySoft} size={90} />
                <View
                  style={[
                    styles.logoCircle,
                    { backgroundColor: colors.surface, borderColor: colors.primaryBorder },
                  ]}
                >
                  <Ionicons name="water-outline" size={30} color={colors.primary} />
                </View>
              </View>
              <AppText variant="display" numeric style={styles.appTitle}>
                {t.appName}
              </AppText>
              <AppText variant="body" color={colors.textSecondary} style={styles.tagline}>
                {t.tagline}
              </AppText>
            </FadeInView>

            {/* Clean flat minimalist form container */}
            <FadeInView
              delay={140}
              style={[
                styles.formBox,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <AppText variant="heading" weight="bold">
                {isSignUp ? t.auth.signUp : t.auth.signIn}
              </AppText>

              <View style={styles.field}>
                <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
                  {t.auth.email}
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
                  placeholder="name@example.com"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  autoComplete="email"
                  value={email}
                  onChangeText={setEmail}
                />
              </View>

              <View style={styles.field}>
                <AppText variant="caption" weight="semibold" color={colors.textSecondary}>
                  {t.auth.password}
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
                  placeholder="••••••••"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry
                  textContentType={isSignUp ? 'newPassword' : 'password'}
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                  value={password}
                  onChangeText={setPassword}
                  onSubmitEditing={() => void handleSubmit()}
                />
              </View>

              {errorMsg ? (
                <FadeInView
                  duration={200}
                  distance={4}
                  style={[styles.msgBox, { backgroundColor: colors.dangerSoft }]}
                >
                  <AppText variant="caption" color={colors.danger}>
                    {errorMsg}
                  </AppText>
                </FadeInView>
              ) : null}

              {infoMsg ? (
                <FadeInView
                  duration={200}
                  distance={4}
                  style={[styles.msgBox, { backgroundColor: colors.successSoft }]}
                >
                  <AppText variant="caption" color={colors.success}>
                    {infoMsg}
                  </AppText>
                </FadeInView>
              ) : null}

              <ScalePressable
                style={[
                  styles.primaryBtn,
                  { backgroundColor: colors.ctaBg },
                  loading && styles.disabledBtn,
                ]}
                onPress={() => void handleSubmit()}
                disabled={loading}
                accessibilityLabel={isSignUp ? t.auth.signUp : t.auth.signIn}
              >
                {loading ? (
                  <ActivityIndicator color={colors.onDarkButton} />
                ) : (
                  <AppText
                    variant="subheading"
                    weight="semibold"
                    bounded
                    color={colors.onDarkButton}
                  >
                    {isSignUp ? t.auth.signUp : t.auth.signIn}
                  </AppText>
                )}
              </ScalePressable>

              <TouchableOpacity
                style={styles.switchBtn}
                activeOpacity={0.7}
                hitSlop={8}
                onPress={() => {
                  hapticSelection();
                  setIsSignUp((v) => !v);
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
              >
                <AppText variant="caption" weight="semibold" color={colors.primary}>
                  {isSignUp ? t.auth.switchToSignIn : t.auth.switchToSignUp}
                </AppText>
              </TouchableOpacity>
            </FadeInView>

            <FadeInView delay={210} style={styles.privacyRow}>
              <Ionicons name="shield-checkmark-outline" size={16} color={colors.success} />
              <AppText variant="caption" color={colors.textSecondary} style={styles.privacyText}>
                {t.auth.privacyNote}
              </AppText>
            </FadeInView>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  container: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingVertical: 16,
    justifyContent: 'center',
  },
  innerColumn: {
    width: '100%',
    maxWidth: MAX_WEB_WIDTH,
    alignSelf: 'center',
    flexGrow: 1,
    justifyContent: 'space-between',
    gap: 20,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  hero: {
    alignItems: 'center',
    gap: 6,
  },
  logoWrap: {
    width: 92,
    height: 92,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  logoCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appTitle: { textAlign: 'center' },
  tagline: { textAlign: 'center', maxWidth: 280 },
  formBox: {
    borderRadius: RADIUS.lg,
    padding: 20,
    borderWidth: 1,
    gap: 14,
  },
  field: { gap: 6 },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 14,
    minHeight: 46,
    paddingVertical: 11,
    fontSize: 14.5,
  },
  primaryBtn: {
    borderRadius: RADIUS.sm,
    minHeight: 48,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  disabledBtn: { opacity: 0.6 },
  switchBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  msgBox: {
    borderRadius: RADIUS.xs,
    padding: 11,
  },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 10,
    marginBottom: 4,
  },
  privacyText: {
    flexShrink: 1,
    textAlign: 'center',
  },
});
