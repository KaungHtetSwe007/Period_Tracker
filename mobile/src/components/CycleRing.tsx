import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { interpolate, useI18n } from '../i18n';
import { useTheme } from '../theme/ThemeContext';
import { RADIUS, type ColorTokens } from '../theme/tokens';
import type { CyclePhase, DashboardState } from '../types/api';
import { AppText } from './AppText';
import { BreathingAura, useReducedMotion } from './Motion';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function getPhasePalette(colors: ColorTokens, phase: CyclePhase) {
  switch (phase) {
    case 'menstrual':
      return {
        stroke: colors.menstrual,
        aura: colors.menstrualSoft,
        bg: colors.menstrualSoft,
        text: colors.primaryDark,
      };
    case 'follicular':
      return {
        stroke: colors.follicular,
        aura: colors.follicularSoft,
        bg: colors.follicularSoft,
        text: colors.follicular,
      };
    case 'ovulatory':
      return {
        stroke: colors.ovulatory,
        aura: colors.ovulatorySoft,
        bg: colors.ovulatorySoft,
        text: colors.ovulatory,
      };
    case 'luteal':
      return {
        stroke: colors.luteal,
        aura: colors.lutealSoft,
        bg: colors.lutealSoft,
        text: colors.luteal,
      };
    case 'paused':
      return {
        stroke: colors.paused,
        aura: colors.pausedSoft,
        bg: colors.pausedSoft,
        text: colors.paused,
      };
    default:
      return {
        stroke: colors.borderStrong,
        aura: colors.surfaceMuted,
        bg: colors.surfaceMuted,
        text: colors.textSecondary,
      };
  }
}

interface Props {
  dashboard: DashboardState;
}

export const CycleRing = React.memo(function CycleRing({ dashboard }: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const reduced = useReducedMotion();

  const size = 252;
  const strokeWidth = 10;
  const radius = (size - strokeWidth * 2 - 16) / 2;
  const outerTickRadius = radius + 12;
  const circumference = 2 * Math.PI * radius;

  const totalDays = dashboard.predictions.predicted_cycle_len ?? 28;
  const targetProgress =
    dashboard.cycle_day !== null && !dashboard.predictions.is_paused
      ? Math.min(1, Math.max(0.03, dashboard.cycle_day / Math.max(1, totalDays)))
      : 0;

  const sweepAnim = useRef(new Animated.Value(reduced ? targetProgress : 0)).current;
  const centerFade = useRef(new Animated.Value(reduced ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) {
      sweepAnim.setValue(targetProgress);
      centerFade.setValue(1);
      return;
    }

    sweepAnim.setValue(0);
    centerFade.setValue(0);

    const anim = Animated.parallel([
      // SVG strokeDashoffset requires JS-interpolated prop updates via AnimatedCircle
      Animated.timing(sweepAnim, {
        toValue: targetProgress,
        duration: 880,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(centerFade, {
        toValue: 1,
        duration: 460,
        delay: 100,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [targetProgress, dashboard.cycle_day, dashboard.current_phase, reduced, sweepAnim, centerFade]);

  const animatedDashOffset = sweepAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [circumference, 0],
  });

  const palette = getPhasePalette(colors, dashboard.current_phase);
  const ringStrokeColor = dashboard.is_late ? colors.danger : palette.stroke;
  const phaseLabel = t.phases[dashboard.current_phase];

  let subtitle: string = t.dashboard.noPeriodYet;
  if (dashboard.predictions.is_paused) {
    subtitle = t.dashboard.pausedTitle;
  } else if (dashboard.is_late) {
    subtitle = interpolate(t.dashboard.lateByDays, { days: dashboard.late_by_days });
  } else if (dashboard.days_until_next_period !== null) {
    subtitle =
      dashboard.days_until_next_period === 0
        ? t.dashboard.periodExpectedToday
        : interpolate(t.dashboard.daysUntilPeriod, { days: dashboard.days_until_next_period });
  }

  return (
    <View style={styles.wrapper}>
      <View style={styles.ringStage}>
        <BreathingAura color={dashboard.is_late ? colors.dangerSoft : palette.aura} size={236} />

        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={outerTickRadius}
            stroke={colors.border}
            strokeWidth={1.5}
            strokeDasharray="2 9"
            fill="none"
          />

          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={colors.surfaceMuted}
            strokeWidth={strokeWidth}
            fill={colors.surface}
          />

          {targetProgress > 0 && (
            <AnimatedCircle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={ringStrokeColor}
              strokeWidth={strokeWidth}
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={animatedDashOffset}
              strokeLinecap="round"
              fill="none"
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          )}
        </Svg>

        <Animated.View style={[styles.centerContent, { opacity: centerFade }]}>
          <View style={[styles.phasePill, { backgroundColor: palette.bg }]}>
            <View style={[styles.phaseDot, { backgroundColor: ringStrokeColor }]} />
            <AppText variant="micro" weight="semibold" bounded color={palette.text}>
              {phaseLabel}
            </AppText>
          </View>

          {dashboard.predictions.is_paused ? (
            <AppText
              variant="subheading"
              weight="bold"
              color={colors.paused}
              style={styles.centerText}
            >
              {t.modes[dashboard.mode]}
            </AppText>
          ) : dashboard.cycle_day !== null ? (
            <View style={styles.dayRow}>
              <AppText variant="number" numeric bounded color={colors.text}>
                {dashboard.cycle_day}
              </AppText>
              <AppText variant="caption" weight="semibold" bounded color={colors.textSecondary}>
                {t.dashboard.day}
              </AppText>
            </View>
          ) : (
            <AppText variant="display" numeric color={colors.textMuted}>
              --
            </AppText>
          )}

          <AppText
            variant="caption"
            weight={dashboard.is_late ? 'bold' : 'medium'}
            color={dashboard.is_late ? colors.danger : colors.textSecondary}
            style={styles.subtitle}
            numberOfLines={2}
          >
            {subtitle}
          </AppText>
        </Animated.View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  ringStage: {
    width: 252,
    height: 252,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerContent: {
    position: 'absolute',
    width: 180,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  phasePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  phaseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
    marginTop: 2,
  },
  centerText: {
    textAlign: 'center',
    marginTop: 4,
  },
  subtitle: {
    textAlign: 'center',
    paddingHorizontal: 6,
  },
});
