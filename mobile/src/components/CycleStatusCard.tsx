import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, RADIUS } from '../theme/tokens';
import type { DashboardState } from '../types/api';
import { CycleRing } from './CycleRing';

interface Props {
  dashboard: DashboardState;
  /** Content under the ring (e.g. primary actions) */
  children?: React.ReactNode;
}

/** Hero card framing the animated CycleRing: the visual focus of Today. */
export const CycleStatusCard = React.memo(function CycleStatusCard({ dashboard, children }: Props) {
  const { colors, isDark } = useTheme();
  return (
    <View
      style={[
        styles.card,
        getElevation('card', isDark),
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <CycleRing dashboard={dashboard} />
      {children ? <View style={styles.footer}>{children}</View> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    paddingTop: 10,
    paddingBottom: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 8,
  },
  footer: { alignSelf: 'stretch', gap: 10 },
});
