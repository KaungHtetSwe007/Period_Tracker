import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, RADIUS } from '../theme/tokens';
import { AppText } from './AppText';

export interface WeekDay {
  iso: string;
  dayNum: number;
  label: string;
  isToday: boolean;
  isSelected?: boolean;
  hasFlow: boolean;
  isPredicted: boolean;
  isFertile: boolean;
  isOvulation: boolean;
}

interface Props {
  days: WeekDay[];
  onSelect: (iso: string) => void;
}

/**
 * Horizontal 7-day strip. Markers mirror CycleCalendarLegend:
 * solid = logged period, dashed ring = predicted, teal = fertile / ovulation.
 */
export const WeekCalendarStrip = React.memo(function WeekCalendarStrip({ days, onSelect }: Props) {
  const { colors, isDark } = useTheme();

  return (
    <View
      style={[
        styles.strip,
        getElevation('card', isDark),
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {days.map((day) => {
        const circleStyle = day.hasFlow
          ? { backgroundColor: colors.primary, borderColor: colors.primary }
          : day.isPredicted
            ? { borderColor: colors.primary, borderStyle: 'dashed' as const }
            : day.isOvulation
              ? { borderColor: colors.ovulation, backgroundColor: colors.fertileSoft }
              : day.isFertile
                ? { borderColor: colors.fertileSoft, backgroundColor: colors.fertileSoft }
                : { borderColor: 'transparent' };

        const numColor = day.hasFlow
          ? colors.onPrimary
          : day.isFertile || day.isOvulation
            ? colors.fertile
            : colors.text;

        return (
          <TouchableOpacity
            key={day.iso}
            onPress={() => onSelect(day.iso)}
            activeOpacity={0.75}
            style={styles.cell}
            accessibilityRole="button"
            accessibilityState={{ selected: day.isToday || day.isSelected }}
            accessibilityLabel={day.iso}
          >
            <AppText
              variant="micro"
              bounded
              weight={day.isToday ? 'bold' : 'semibold'}
              color={day.isToday ? colors.primary : colors.textMuted}
            >
              {day.label}
            </AppText>
            <View style={[styles.circle, circleStyle]}>
              <AppText
                variant="caption"
                numeric
                bounded
                weight={day.isToday ? 'bold' : 'semibold'}
                color={numColor}
              >
                {day.dayNum}
              </AppText>
            </View>
            <View
              style={[
                styles.todayBar,
                { backgroundColor: day.isToday ? colors.text : 'transparent' },
              ]}
            />
          </TouchableOpacity>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
  },
  cell: { flex: 1, alignItems: 'center', gap: 5, minHeight: 44 },
  circle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayBar: { width: 14, height: 3, borderRadius: 2 },
});
