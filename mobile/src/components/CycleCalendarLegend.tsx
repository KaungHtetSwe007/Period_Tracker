import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { AppText } from './AppText';

export type DayMarkerKind = 'period' | 'predicted' | 'fertile' | 'ovulation' | 'today';

/**
 * Single visual source for calendar day markers so the grid, week strip,
 * and legend always agree.
 */
export function DayMarkerSwatch({ kind, size = 14 }: { kind: DayMarkerKind; size?: number }) {
  const { colors } = useTheme();
  const base = { width: size, height: size, borderRadius: size / 2 };
  switch (kind) {
    case 'period':
      return <View style={[base, { backgroundColor: colors.primary }]} />;
    case 'predicted':
      return (
        <View
          style={[base, { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.primary }]}
        />
      );
    case 'fertile':
      return <View style={[base, { backgroundColor: colors.fertileSoft, borderWidth: 1, borderColor: colors.fertile }]} />;
    case 'ovulation':
      return (
        <View style={[base, styles.center, { borderWidth: 1.5, borderColor: colors.ovulation }]}>
          <View style={{ width: size / 3, height: size / 3, borderRadius: size / 6, backgroundColor: colors.ovulation }} />
        </View>
      );
    default:
      return <View style={[base, { borderWidth: 1.5, borderColor: colors.text }]} />;
  }
}

interface Props {
  labels: Record<DayMarkerKind, string>;
}

const ORDER: DayMarkerKind[] = ['period', 'predicted', 'fertile', 'ovulation', 'today'];

export function CycleCalendarLegend({ labels }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap} accessibilityRole="summary">
      {ORDER.map((kind) => (
        <View key={kind} style={styles.item}>
          <DayMarkerSwatch kind={kind} />
          <AppText variant="micro" bounded color={colors.textSecondary}>
            {labels[kind]}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  center: { alignItems: 'center', justifyContent: 'center' },
});
