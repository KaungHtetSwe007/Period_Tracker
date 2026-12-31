import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { hapticConfirm } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, RADIUS } from '../theme/tokens';
import type { GiftMessage } from '../types/api';
import { AppText } from './AppText';
import { BreathingAura, ScalePressable, useReducedMotion } from './Motion';

interface Props {
  message: GiftMessage | null;
  onDismiss: (id: string) => void;
}

export function AdminMessageModal({ message, onDismiss }: Props) {
  const { lang } = useI18n();
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();

  const scale = useRef(new Animated.Value(reduced ? 1 : 0.94)).current;
  const opacity = useRef(new Animated.Value(reduced ? 1 : 0)).current;

  useEffect(() => {
    if (!message) return;
    if (reduced) {
      scale.setValue(1);
      opacity.setValue(1);
      return;
    }

    scale.setValue(0.94);
    opacity.setValue(0);
    Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        useNativeDriver: true,
        speed: 18,
        bounciness: 5,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [message, reduced, scale, opacity]);

  if (!message) return null;

  const cardElevation = getElevation('dock', isDark);
  const closeLabel = lang === 'my' ? 'သိရှိပါပြီ' : 'Got it';
  const badgeLabel = lang === 'my' ? 'WIN အတွက် စာတို' : 'NOTE FOR WIN';

  const handleClose = () => {
    hapticConfirm();
    onDismiss(message.id);
  };

  return (
    <Modal
      visible={Boolean(message)}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <View style={[styles.backdrop, { backgroundColor: colors.scrim }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
        />

        <Animated.View
          style={[
            styles.card,
            cardElevation,
            {
              backgroundColor: colors.surface,
              borderColor: colors.primaryBorder,
              opacity,
              transform: [{ scale }],
            },
          ]}
        >
          <Pressable
            onPress={handleClose}
            hitSlop={10}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
          >
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>

          <View style={styles.emblemWrap}>
            <BreathingAura color={colors.primarySoft} size={80} />
            <View
              style={[
                styles.emblemCircle,
                { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
              ]}
            >
              <Ionicons name="mail-open-outline" size={24} color={colors.primary} />
            </View>
          </View>

          <AppText variant="micro" uppercase bounded color={colors.primary}>
            {badgeLabel}
          </AppText>

          <AppText variant="title" style={styles.title}>
            {message.title}
          </AppText>

          <AppText variant="body" color={colors.textSecondary} style={styles.body}>
            {message.body}
          </AppText>

          <ScalePressable
            style={[styles.ctaBtn, { backgroundColor: colors.primary }]}
            onPress={handleClose}
            accessibilityLabel={closeLabel}
          >
            <AppText variant="subheading" weight="semibold" bounded color={colors.onPrimary}>
              {closeLabel}
            </AppText>
          </ScalePressable>
        </Animated.View>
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
    position: 'relative',
  },
  closeBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemWrap: {
    width: 80,
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    textAlign: 'center',
  },
  body: {
    textAlign: 'center',
    paddingVertical: 4,
  },
  ctaBtn: {
    width: '100%',
    minHeight: 46,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginTop: 8,
  },
});
