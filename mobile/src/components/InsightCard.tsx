import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, RADIUS } from '../theme/tokens';
import { AppText } from './AppText';
import { ScalePressable } from './Motion';

export type InsightTone = 'rose' | 'teal' | 'lavender' | 'neutral';

interface Props {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  tone?: InsightTone;
  /** Small label such as "Estimate" */
  badge?: string;
  onPress?: () => void;
  width?: number;
}

export function InsightCard({ icon, title, body, tone = 'neutral', badge, onPress, width }: Props) {
  const { colors, isDark } = useTheme();
  const palette = {
    rose: { bg: colors.primarySoft, fg: colors.primary, border: colors.primaryBorder },
    teal: { bg: colors.fertileSoft, fg: colors.fertile, border: colors.border },
    lavender: { bg: colors.lavenderSoft, fg: colors.lavender, border: colors.border },
    neutral: { bg: colors.surface, fg: colors.textSecondary, border: colors.border },
  }[tone];

  const content = (
    <View
      style={[
        styles.card,
        getElevation('card', isDark),
        { backgroundColor: palette.bg, borderColor: palette.border },
        width ? { width } : null,
      ]}
    >
      <View style={styles.head}>
        <Ionicons name={icon} size={17} color={palette.fg} />
        <AppText variant="caption" weight="bold" color={colors.text} style={styles.flex1} numberOfLines={2}>
          {title}
        </AppText>
        {badge ? (
          <View style={[styles.badge, { backgroundColor: colors.surface }]}>
            <AppText variant="micro" bounded color={colors.textSecondary}>
              {badge}
            </AppText>
          </View>
        ) : null}
      </View>
      <AppText variant="caption" color={colors.textSecondary}>
        {body}
      </AppText>
    </View>
  );

  if (!onPress) return content;
  return (
    <ScalePressable onPress={onPress} accessibilityLabel={title} scaleTo={0.98}>
      {content}
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    padding: 15,
    gap: 8,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex1: { flex: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADIUS.pill },
});
