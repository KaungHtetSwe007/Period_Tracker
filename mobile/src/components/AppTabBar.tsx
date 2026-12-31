import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, MAX_WEB_WIDTH, RADIUS } from '../theme/tokens';
import { AppText } from './AppText';
import { useReducedMotion } from './Motion';

export interface TabDef<K extends string> {
  key: K;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconActive: keyof typeof Ionicons.glyphMap;
}

interface Props<K extends string> {
  tabs: TabDef<K>[];
  active: K;
  onChange: (key: K) => void;
}

/** Floating pill tab bar with a spring-animated active indicator (safe-area aware). */
export function AppTabBar<K extends string>({ tabs, active, onChange }: Props<K>) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const indicatorX = useRef(new Animated.Value(0)).current;

  const activeIdx = Math.max(0, tabs.findIndex((t) => t.key === active));
  const slot = Math.max(0, width - 12) / tabs.length;

  useEffect(() => {
    if (slot <= 0) return;
    if (reduced) {
      indicatorX.setValue(activeIdx * slot);
      return;
    }
    Animated.spring(indicatorX, {
      toValue: activeIdx * slot,
      useNativeDriver: true,
      speed: 24,
      bounciness: 4,
    }).start();
  }, [activeIdx, slot, indicatorX, reduced]);

  return (
    <View pointerEvents="box-none" style={[styles.overlay, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View
        accessibilityRole="tablist"
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={[
          styles.pill,
          getElevation('dock', isDark),
          { backgroundColor: colors.dockBg, borderColor: colors.border },
        ]}
      >
        {slot > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.indicator,
              { width: slot, backgroundColor: colors.primarySoft, transform: [{ translateX: indicatorX }] },
            ]}
          />
        ) : null}

        {tabs.map((tab) => {
          const selected = tab.key === active;
          return (
            <Pressable
              key={tab.key}
              style={styles.item}
              onPress={() => onChange(tab.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={tab.label}
            >
              <Ionicons
                name={selected ? tab.iconActive : tab.icon}
                size={21}
                color={selected ? colors.primary : colors.textMuted}
              />
              <AppText
                variant="micro"
                weight={selected ? 'bold' : 'medium'}
                bounded
                numberOfLines={1}
                color={selected ? colors.primaryDark : colors.textMuted}
              >
                {tab.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingTop: 8,
    alignItems: 'center',
  },
  pill: {
    width: '100%',
    maxWidth: MAX_WEB_WIDTH,
    flexDirection: 'row',
    borderRadius: RADIUS.pill,
    padding: 6,
    borderWidth: 1,
    alignItems: 'center',
  },
  indicator: { position: 'absolute', left: 6, top: 6, bottom: 6, borderRadius: RADIUS.pill },
  item: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    gap: 2,
  },
});
