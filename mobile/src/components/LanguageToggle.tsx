import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { hapticSelection } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { RADIUS } from '../theme/tokens';
import { AppText } from './AppText';

const SEGMENT_WIDTH = 56;

export function LanguageToggle() {
  const { lang, setLang } = useI18n();
  const { colors } = useTheme();
  const slideX = useRef(new Animated.Value(lang === 'my' ? 0 : SEGMENT_WIDTH)).current;

  useEffect(() => {
    Animated.spring(slideX, {
      toValue: lang === 'my' ? 0 : SEGMENT_WIDTH,
      useNativeDriver: true,
      speed: 24,
      bounciness: 5,
    }).start();
  }, [lang, slideX]);

  const handleSelect = (next: 'my' | 'en') => {
    if (next === lang) return;
    hapticSelection();
    setLang(next);
  };

  return (
    <View
      style={[
        styles.track,
        { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
      ]}
      accessibilityRole="tablist"
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.thumb,
          {
            backgroundColor: colors.surface,
            shadowColor: colors.shadowColor,
            transform: [{ translateX: slideX }],
          },
        ]}
      />
      <Pressable
        style={styles.segment}
        onPress={() => handleSelect('my')}
        accessibilityRole="tab"
        accessibilityState={{ selected: lang === 'my' }}
      >
        <AppText
          variant="micro"
          weight="semibold"
          bounded
          color={lang === 'my' ? colors.text : colors.textMuted}
        >
          မြန်မာ
        </AppText>
      </Pressable>
      <Pressable
        style={styles.segment}
        onPress={() => handleSelect('en')}
        accessibilityRole="tab"
        accessibilityState={{ selected: lang === 'en' }}
      >
        <AppText
          variant="micro"
          weight="semibold"
          numeric
          bounded
          color={lang === 'en' ? colors.text : colors.textMuted}
        >
          EN
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.pill,
    padding: 3,
    borderWidth: 1,
    position: 'relative',
  },
  thumb: {
    position: 'absolute',
    left: 3,
    top: 3,
    bottom: 3,
    width: SEGMENT_WIDTH,
    borderRadius: RADIUS.pill,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  segment: {
    width: SEGMENT_WIDTH,
    minHeight: 30,
    paddingVertical: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
