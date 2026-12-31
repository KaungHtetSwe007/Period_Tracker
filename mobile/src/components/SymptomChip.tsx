import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADIUS } from '../theme/tokens';
import { AppText } from './AppText';
import { ScalePressable } from './Motion';

export type ChipTone = 'rose' | 'teal' | 'lavender';

interface Props {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: ChipTone;
  disabled?: boolean;
}

export const SymptomChip = React.memo(function SymptomChip({
  label,
  selected,
  onPress,
  icon,
  tone = 'rose',
  disabled = false,
}: Props) {
  const { colors } = useTheme();
  const accent = {
    rose: { solid: colors.primary, soft: colors.primarySoft },
    teal: { solid: colors.fertile, soft: colors.fertileSoft },
    lavender: { solid: colors.lavender, soft: colors.lavenderSoft },
  }[tone];

  const fg = selected ? colors.onPrimary : colors.text;

  return (
    <ScalePressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? accent.solid : colors.surface,
          borderColor: selected ? accent.solid : colors.border,
        },
      ]}
    >
      {selected ? (
        <Ionicons name="checkmark" size={14} color={fg} />
      ) : icon ? (
        <Ionicons name={icon} size={14} color={accent.solid} />
      ) : null}
      <AppText variant="caption" weight="semibold" bounded color={fg}>
        {label}
      </AppText>
    </ScalePressable>
  );
});

const styles = StyleSheet.create({
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
