import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADIUS } from '../theme/tokens';
import { AppText } from './AppText';

interface Props {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  /** Short hint, e.g. "Select one" */
  hint?: string;
  children: React.ReactNode;
}

export function SymptomCategoryCard({ icon, title, hint, children }: Props) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.head}>
        <View style={[styles.iconWrap, { backgroundColor: colors.surfaceMuted }]}>
          <Ionicons name={icon} size={15} color={colors.textSecondary} />
        </View>
        <AppText variant="subheading" weight="semibold" style={styles.flex1}>
          {title}
        </AppText>
        {hint ? (
          <AppText variant="micro" bounded color={colors.textMuted}>
            {hint}
          </AppText>
        ) : null}
      </View>
      <View style={styles.body}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.lg, borderWidth: 1, padding: 14, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: { flex: 1 },
  body: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
