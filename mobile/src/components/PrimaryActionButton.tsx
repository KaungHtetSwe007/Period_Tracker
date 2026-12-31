import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADIUS } from '../theme/tokens';
import { AppText } from './AppText';
import { ScalePressable } from './Motion';

type Variant = 'primary' | 'secondary';

interface Props {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  /** Stretch inside a row */
  flex?: boolean;
}

export function PrimaryActionButton({
  label,
  icon,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  flex = false,
}: Props) {
  const { colors } = useTheme();
  const isPrimary = variant === 'primary';
  const fg = isPrimary ? colors.onPrimary : colors.primaryDark;

  return (
    <ScalePressable
      onPress={onPress}
      disabled={disabled || loading}
      containerStyle={flex ? styles.flex1 : undefined}
      accessibilityLabel={label}
      style={[
        styles.btn,
        {
          backgroundColor: isPrimary ? colors.primary : colors.primarySoft,
          borderColor: isPrimary ? colors.primary : colors.primaryBorder,
          opacity: disabled ? 0.55 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
          <AppText variant="subheading" weight="semibold" bounded color={fg} numberOfLines={1}>
            {label}
          </AppText>
        </>
      )}
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  btn: {
    minHeight: 50,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
