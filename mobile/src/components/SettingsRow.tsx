import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { AppText } from './AppText';
import { ScalePressable } from './Motion';

interface Props {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint?: string;
  value?: string;
  onPress?: () => void;
  toggle?: { value: boolean; onChange: (v: boolean) => void };
  destructive?: boolean;
  isFirst?: boolean;
  /** Custom trailing control (e.g. stepper) */
  trailing?: React.ReactNode;
}

/** Inset-grouped settings row. Wrap several in a rounded `View` container. */
export function SettingsRow({
  icon,
  label,
  hint,
  value,
  onPress,
  toggle,
  destructive = false,
  isFirst = false,
  trailing,
}: Props) {
  const { colors } = useTheme();
  const fg = destructive ? colors.danger : colors.text;

  const inner = (
    <View
      style={[
        styles.row,
        !isFirst && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: destructive ? colors.dangerSoft : colors.surfaceMuted }]}>
        <Ionicons name={icon} size={16} color={destructive ? colors.danger : colors.textSecondary} />
      </View>
      <View style={styles.flex1}>
        <AppText variant="body" weight="medium" color={fg}>
          {label}
        </AppText>
        {hint ? (
          <AppText variant="caption" color={colors.textMuted}>
            {hint}
          </AppText>
        ) : null}
      </View>
      {trailing}
      {value ? (
        <AppText variant="caption" weight="semibold" color={colors.textSecondary} bounded>
          {value}
        </AppText>
      ) : null}
      {toggle ? (
        <Switch
          value={toggle.value}
          onValueChange={toggle.onChange}
          trackColor={{ false: colors.borderStrong, true: colors.primaryBorder }}
          thumbColor={toggle.value ? colors.primary : colors.surface}
          accessibilityLabel={label}
        />
      ) : null}
      {onPress && !toggle ? (
        <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
      ) : null}
    </View>
  );

  if (!onPress) return inner;
  return (
    <ScalePressable onPress={onPress} scaleTo={0.99} accessibilityLabel={label}>
      {inner}
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: { flex: 1 },
});
