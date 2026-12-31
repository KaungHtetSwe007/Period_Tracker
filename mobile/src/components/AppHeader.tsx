import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { AppText } from './AppText';

interface Props {
  title: string;
  subtitle?: string;
  avatarUrl?: string | null;
  initial: string;
  onPressAvatar: () => void;
  avatarLabel: string;
  right?: React.ReactNode;
}

export function AppHeader({ title, subtitle, avatarUrl, initial, onPressAvatar, avatarLabel, right }: Props) {
  const { colors } = useTheme();
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [avatarUrl]);

  return (
    <View style={styles.row}>
      <TouchableOpacity
        onPress={onPressAvatar}
        activeOpacity={0.75}
        style={styles.identity}
        accessibilityRole="button"
        accessibilityLabel={avatarLabel}
      >
        <View style={[styles.avatar, { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder }]}>
          {avatarUrl && !imgErr ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatarImg} onError={() => setImgErr(true)} />
          ) : initial ? (
            <AppText variant="subheading" weight="bold" bounded color={colors.primary}>
              {initial}
            </AppText>
          ) : (
            <Ionicons name="person-outline" size={18} color={colors.primary} />
          )}
        </View>
        <View style={styles.flex1}>
          <AppText variant="heading" weight="bold" numberOfLines={1}>
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
              {subtitle}
            </AppText>
          ) : null}
        </View>
      </TouchableOpacity>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  identity: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: 44, height: 44 },
  flex1: { flex: 1 },
});
