import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, View } from 'react-native';
import { GIFT_DEDICATION } from '../config/gift';
import { useI18n } from '../i18n';
import { hapticConfirm } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, RADIUS } from '../theme/tokens';
import { AppText } from './AppText';
import { BreathingAura, ScalePressable, useReducedMotion } from './Motion';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export function GiftWelcomeModal({ visible, onClose }: Props) {
  const { lang, t } = useI18n();
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();

  const cardScale = useRef(new Animated.Value(reduced ? 1 : 0.94)).current;
  const cardOpacity = useRef(new Animated.Value(reduced ? 1 : 0)).current;

  useEffect(() => {
    if (!visible) return;
    if (reduced) {
      cardScale.setValue(1);
      cardOpacity.setValue(1);
      return;
    }

    cardScale.setValue(0.94);
    cardOpacity.setValue(0);
    Animated.parallel([
      Animated.spring(cardScale, {
        toValue: 1,
        useNativeDriver: true,
        speed: 18,
        bounciness: 5,
      }),
      Animated.timing(cardOpacity, {
        toValue: 1,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [visible, reduced, cardScale, cardOpacity]);

  const note = GIFT_DEDICATION[lang];
  const cardElevation = getElevation('dock', isDark);

  const handleConfirm = () => {
    hapticConfirm();
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.backdrop, { backgroundColor: colors.scrim }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={t.common.cancel}
          accessibilityRole="button"
        />

        <Animated.View
          style={[
            styles.card,
            cardElevation,
            {
              backgroundColor: colors.surface,
              borderColor: colors.primaryBorder,
              opacity: cardOpacity,
              transform: [{ scale: cardScale }],
            },
          ]}
        >
          <Pressable
            onPress={onClose}
            hitSlop={10}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={t.common.cancel}
          >
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>

          <View style={styles.emblemWrap}>
            <BreathingAura color={colors.primarySoft} size={88} />
            <View
              style={[
                styles.emblemCircle,
                { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
              ]}
            >
              <Ionicons name="heart-outline" size={26} color={colors.primary} />
            </View>
          </View>

          <AppText variant="micro" uppercase numeric bounded color={colors.primary}>
            {note.eyebrow}
          </AppText>

          <AppText variant="title" style={styles.title}>
            {note.title}
          </AppText>

          <View style={styles.bodyGroup}>
            {note.paragraphs.map((line, index) => (
              <AppText
                key={index}
                variant="body"
                color={colors.textSecondary}
                style={styles.paragraph}
              >
                {line}
              </AppText>
            ))}
          </View>

          <View style={[styles.rule, { backgroundColor: colors.border }]} />

          <AppText variant="caption" numeric weight="semibold" color={colors.primaryDark}>
            {note.signature}
          </AppText>

          <ScalePressable
            style={[styles.ctaBtn, { backgroundColor: colors.primary }]}
            onPress={handleConfirm}
            accessibilityLabel={note.cta}
          >
            <AppText variant="subheading" weight="semibold" bounded color={colors.onPrimary}>
              {note.cta}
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
    paddingTop: 28,
    paddingBottom: 24,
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
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emblemCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    textAlign: 'center',
  },
  bodyGroup: {
    gap: 10,
    paddingTop: 4,
  },
  paragraph: {
    textAlign: 'center',
  },
  rule: {
    width: 44,
    height: StyleSheet.hairlineWidth,
    marginVertical: 6,
  },
  ctaBtn: {
    width: '100%',
    minHeight: 48,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginTop: 8,
  },
});
