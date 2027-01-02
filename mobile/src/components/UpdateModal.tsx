import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { hapticConfirm, hapticSelection } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, RADIUS } from '../theme/tokens';
import type { AppReleaseInfo } from '../types/api';
import { AppText } from './AppText';
import { BreathingAura, ScalePressable } from './Motion';

interface Props {
  release: AppReleaseInfo | null;
  onDismiss: () => void;
}

export function UpdateModal({ release, onDismiss }: Props) {
  const { lang } = useI18n();
  const { colors, isDark } = useTheme();

  if (!release) return null;

  const canDismiss = !release.force_update;
  const title = lang === 'my' ? 'Update အသစ် ရရှိပါပြီ' : 'Update Available';
  const updateCta = lang === 'my' ? 'Update တင်မည်' : 'Update Now';
  const laterCta = lang === 'my' ? 'နောက်မှ' : 'Later';

  const handleUpdate = () => {
    hapticConfirm();
    void Linking.openURL(release.download_url);
  };

  return (
    <Modal
      visible={Boolean(release)}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (canDismiss) onDismiss();
      }}
    >
      <View style={[styles.backdrop, { backgroundColor: colors.scrim }]}>
        {canDismiss ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel={laterCta}
          />
        ) : null}

        <View
          style={[
            styles.card,
            getElevation('dock', isDark),
            { backgroundColor: colors.surface, borderColor: colors.primaryBorder },
          ]}
        >
          <View style={styles.emblemWrap}>
            <BreathingAura color={colors.primarySoft} size={82} />
            <View
              style={[
                styles.emblemCircle,
                { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
              ]}
            >
              <Ionicons name="cloud-download-outline" size={26} color={colors.primary} />
            </View>
          </View>

          <View style={[styles.verPill, { backgroundColor: colors.lavenderSoft }]}>
            <AppText variant="micro" numeric bounded color={colors.lavender}>
              v{release.latest_version}
            </AppText>
          </View>

          <AppText variant="title" style={styles.center}>
            {title}
          </AppText>

          {release.release_notes ? (
            <AppText variant="body" color={colors.textSecondary} style={styles.center}>
              {release.release_notes}
            </AppText>
          ) : null}

          <ScalePressable
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            onPress={handleUpdate}
            accessibilityLabel={updateCta}
          >
            <Ionicons name="download-outline" size={18} color={colors.onPrimary} />
            <AppText variant="subheading" weight="semibold" bounded color={colors.onPrimary}>
              {updateCta}
            </AppText>
          </ScalePressable>

          {canDismiss ? (
            <ScalePressable
              style={styles.laterBtn}
              onPress={() => {
                hapticSelection();
                onDismiss();
              }}
              accessibilityLabel={laterCta}
            >
              <AppText variant="caption" weight="semibold" bounded color={colors.textMuted}>
                {laterCta}
              </AppText>
            </ScalePressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 22,
    alignItems: 'center',
    gap: 10,
  },
  emblemWrap: {
    width: 82,
    height: 82,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  center: { textAlign: 'center' },
  primaryBtn: {
    width: '100%',
    minHeight: 48,
    borderRadius: RADIUS.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  laterBtn: {
    minHeight: 40,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
