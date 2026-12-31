import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  type Insets,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

/**
 * Honors OS Reduced Motion accessibility preference (Mobile Taste 1.D / 7).
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduced(enabled);
      })
      .catch(() => undefined);

    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setReduced(enabled);
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  return reduced;
}

interface FadeInViewProps {
  children: React.ReactNode;
  delay?: number;
  duration?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Smooth UI-thread staggered entrance animation (collapses to instant under Reduce Motion).
 */
export function FadeInView({
  children,
  delay = 0,
  duration = 380,
  distance = 10,
  style,
}: FadeInViewProps) {
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const translateY = useRef(new Animated.Value(reduced ? 0 : distance)).current;

  useEffect(() => {
    if (reduced) {
      opacity.setValue(1);
      translateY.setValue(0);
      return;
    }
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [delay, distance, duration, opacity, reduced, translateY]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

interface ScalePressableProps {
  children: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  scaleTo?: number;
  hitSlop?: Insets | number;
  style?: StyleProp<ViewStyle>;
  /** Style for the outer Pressable (e.g. flex: 1 inside rows) */
  containerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean; disabled?: boolean; checked?: boolean };
}

/**
 * Tactile UI-thread spring press micro-interaction for buttons, chips, and tiles.
 */
export function ScalePressable({
  children,
  onPress,
  disabled = false,
  scaleTo = 0.965,
  hitSlop,
  style,
  containerStyle,
  accessibilityLabel,
  accessibilityState,
}: ScalePressableProps) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    if (disabled || reduced) return;
    Animated.spring(scale, {
      toValue: scaleTo,
      useNativeDriver: true,
      speed: 42,
      bounciness: 2,
    }).start();
  };

  const handlePressOut = () => {
    if (reduced) return;
    Animated.spring(scale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 30,
      bounciness: 5,
    }).start();
  };

  return (
    <Pressable
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState ?? (disabled ? { disabled: true } : undefined)}
      style={[styles.pressableReset, containerStyle]}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

interface AnimatedBarProps {
  percentage: number;
  color: string;
  trackColor: string;
  delay?: number;
  height?: number;
}

/**
 * 100% UI-thread (`useNativeDriver: true`) animated progress bar using left-anchored `scaleX`.
 */
export function AnimatedBar({
  percentage,
  color,
  trackColor,
  delay = 0,
  height = 6,
}: AnimatedBarProps) {
  const reduced = useReducedMotion();
  const ratio = Math.min(1, Math.max(0.04, percentage / 100));
  const [trackWidth, setTrackWidth] = useState(0);
  const progress = useRef(new Animated.Value(reduced ? ratio : 0)).current;

  useEffect(() => {
    if (reduced) {
      progress.setValue(ratio);
      return;
    }
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: ratio,
      duration: 620,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [delay, progress, ratio, reduced]);

  const handleLayout = (e: LayoutChangeEvent) => {
    setTrackWidth(e.nativeEvent.layout.width);
  };

  // Keep left edge fixed at x=0 while scaling width on the UI thread
  const halfWidth = trackWidth / 2;
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-halfWidth, 0],
  });

  return (
    <View
      onLayout={handleLayout}
      style={{
        height,
        borderRadius: height / 2,
        backgroundColor: trackColor,
        overflow: 'hidden',
      }}
    >
      {trackWidth > 0 ? (
        <Animated.View
          style={{
            height: '100%',
            width: trackWidth,
            borderRadius: height / 2,
            backgroundColor: color,
            transform: [{ translateX }, { scaleX: progress }],
          }}
        />
      ) : null}
    </View>
  );
}

interface BreathingAuraProps {
  color: string;
  size: number;
}

/**
 * Calm ambient breathing halo behind the primary Cycle Ring (pauses under Reduce Motion).
 */
export function BreathingAura({ color, size }: BreathingAuraProps) {
  const reduced = useReducedMotion();
  const pulse = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    if (reduced) {
      pulse.setValue(0.4);
      return;
    }
    pulse.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduced]);

  const scale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1.045],
  });
  const opacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.22, 0.52],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        opacity,
        transform: [{ scale }],
      }}
    />
  );
}

const styles = StyleSheet.create({
  pressableReset: {
    flexShrink: 1,
  },
});
