import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View, type DimensionValue } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADIUS } from '../theme/tokens';
import { useReducedMotion } from './Motion';

interface BlockProps {
  width: DimensionValue;
  height: number;
  radius?: number;
}

export function SkeletonBlock({ width, height, radius = RADIUS.xs }: BlockProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(0.6)).current;

  useEffect(() => {
    if (reduced) {
      opacity.setValue(0.6);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 750,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.45,
          duration: 750,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reduced]);

  return (
    <Animated.View
      style={{
        width,
        height,
        borderRadius: radius,
        backgroundColor: colors.skeleton,
        opacity,
      }}
    />
  );
}

export function DashboardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.headerRow}>
        <View style={styles.colGap}>
          <SkeletonBlock width={120} height={24} />
          <SkeletonBlock width={84} height={14} />
        </View>
        <SkeletonBlock width={116} height={32} radius={RADIUS.pill} />
      </View>

      <View style={styles.ringHolder}>
        <SkeletonBlock width={220} height={220} radius={110} />
      </View>

      <View style={styles.colGap}>
        <SkeletonBlock width={140} height={16} />
        <View style={styles.pillRow}>
          <SkeletonBlock width={64} height={36} radius={RADIUS.pill} />
          <SkeletonBlock width={76} height={36} radius={RADIUS.pill} />
          <SkeletonBlock width={64} height={36} radius={RADIUS.pill} />
          <SkeletonBlock width={78} height={36} radius={RADIUS.pill} />
        </View>
      </View>

      <View style={styles.gridRow}>
        <SkeletonBlock width="48%" height={68} radius={RADIUS.md} />
        <SkeletonBlock width="48%" height={68} radius={RADIUS.md} />
      </View>
    </View>
  );
}

export function InsightsSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <SkeletonBlock width={180} height={24} />
      <SkeletonBlock width="100%" height={78} radius={RADIUS.md} />
      <View style={styles.colGap}>
        <SkeletonBlock width={160} height={16} />
        <SkeletonBlock width="100%" height={28} />
        <SkeletonBlock width="90%" height={28} />
        <SkeletonBlock width="78%" height={28} />
      </View>
      <View style={styles.colGap}>
        <SkeletonBlock width={150} height={16} />
        <SkeletonBlock width="100%" height={56} radius={RADIUS.sm} />
        <SkeletonBlock width="100%" height={56} radius={RADIUS.sm} />
      </View>
    </View>
  );
}

export function SettingsSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <SkeletonBlock width={170} height={24} />
      <SkeletonBlock width="100%" height={56} radius={RADIUS.md} />
      <SkeletonBlock width="100%" height={180} radius={RADIUS.md} />
      <SkeletonBlock width="100%" height={160} radius={RADIUS.md} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 14, gap: 22 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  colGap: { gap: 10 },
  ringHolder: { alignItems: 'center', paddingVertical: 14 },
  pillRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  gridRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
});
