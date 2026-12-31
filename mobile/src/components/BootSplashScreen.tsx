import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { AppText } from './AppText';
import { BreathingAura, useReducedMotion } from './Motion';

/**
 * Serene, UI-thread animated launch loading screen dedicated to Kaung & Win.
 */
export function BootSplashScreen() {
  const { colors } = useTheme();
  const reduced = useReducedMotion();

  const fade = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const lift = useRef(new Animated.Value(reduced ? 0 : 10)).current;
  const heartPulse = useRef(new Animated.Value(1)).current;
  const dot1 = useRef(new Animated.Value(0.35)).current;
  const dot2 = useRef(new Animated.Value(0.35)).current;
  const dot3 = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    if (reduced) return;

    Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(lift, {
        toValue: 0,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(heartPulse, {
          toValue: 1.09,
          duration: 900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(heartPulse, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );

    const makeDotLoop = (val: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, {
            toValue: 1,
            duration: 380,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0.3,
            duration: 380,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.delay(Math.max(0, 420 - delay)),
        ]),
      );

    const d1 = makeDotLoop(dot1, 0);
    const d2 = makeDotLoop(dot2, 160);
    const d3 = makeDotLoop(dot3, 320);

    pulseLoop.start();
    d1.start();
    d2.start();
    d3.start();

    return () => {
      pulseLoop.stop();
      d1.stop();
      d2.stop();
      d3.stop();
    };
  }, [reduced, fade, lift, heartPulse, dot1, dot2, dot3]);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <Animated.View
        style={[
          styles.center,
          { opacity: fade, transform: [{ translateY: lift }] },
        ]}
      >
        <View style={styles.emblemWrap}>
          <BreathingAura color={colors.primarySoft} size={112} />
          <Animated.View
            style={[
              styles.emblemCircle,
              {
                backgroundColor: colors.surface,
                borderColor: colors.primaryBorder,
                transform: [{ scale: heartPulse }],
              },
            ]}
          >
            <Ionicons name="heart" size={28} color={colors.primary} />
          </Animated.View>
        </View>

        <AppText variant="display" numeric color={colors.text} style={styles.names}>
          Kaung &amp; Win
        </AppText>

        <View style={styles.dotsRow} accessibilityLabel="Loading">
          {[dot1, dot2, dot3].map((dot, idx) => (
            <Animated.View
              key={idx}
              style={[
                styles.dot,
                {
                  backgroundColor: colors.primary,
                  opacity: dot,
                  transform: [
                    {
                      scale: dot.interpolate({
                        inputRange: [0.3, 1],
                        outputRange: [0.82, 1.18],
                      }),
                    },
                  ],
                },
              ]}
            />
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  center: {
    alignItems: 'center',
    gap: 14,
  },
  emblemWrap: {
    width: 112,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  names: {
    textAlign: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
});
