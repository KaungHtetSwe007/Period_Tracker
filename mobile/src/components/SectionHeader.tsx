import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { AppText } from './AppText';

interface Props {
  title: string;
  /** Optional trailing action, e.g. a "See all" link */
  action?: React.ReactNode;
}

export function SectionHeader({ title, action }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <AppText variant="subheading" weight="semibold" color={colors.text} style={styles.flex1}>
        {title}
      </AppText>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 },
  flex1: { flex: 1 },
});
