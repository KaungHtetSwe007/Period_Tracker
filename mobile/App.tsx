import {
  NotoSansMyanmar_400Regular,
  NotoSansMyanmar_500Medium,
  NotoSansMyanmar_600SemiBold,
  NotoSansMyanmar_700Bold,
} from '@expo-google-fonts/noto-sans-myanmar';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Ionicons } from '@expo/vector-icons';
import type { Session } from '@supabase/supabase-js';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppText } from './src/components/AppText';
import { GiftWelcomeModal } from './src/components/GiftWelcomeModal';
import { useReducedMotion } from './src/components/Motion';
import { GIFT_WELCOME_SEEN_KEY } from './src/config/gift';
import { I18nProvider, useI18n } from './src/i18n';
import { AuthScreen } from './src/screens/AuthScreen';
import { CalendarScreen } from './src/screens/CalendarScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { InsightsScreen } from './src/screens/InsightsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { supabase } from './src/services/supabase';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { getElevation, MAX_WEB_WIDTH, RADIUS } from './src/theme/tokens';

type TabKey = 'today' | 'calendar' | 'insights' | 'profile';
const TAB_ORDER: TabKey[] = ['today', 'calendar', 'insights', 'profile'];

const TAB_ICONS: Record<
  TabKey,
  { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap }
> = {
  today: { active: 'water', inactive: 'water-outline' },
  calendar: { active: 'calendar', inactive: 'calendar-outline' },
  insights: { active: 'stats-chart', inactive: 'stats-chart-outline' },
  profile: { active: 'person', inactive: 'person-outline' },
};

function AuthenticatedShell({ onOpenGiftNote }: { onOpenGiftNote: () => void }) {
  const { t } = useI18n();
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [dockWidth, setDockWidth] = useState(0);

  const indicatorX = useRef(new Animated.Value(0)).current;
  const screenFade = useRef(new Animated.Value(1)).current;
  const screenLift = useRef(new Animated.Value(0)).current;

  const activeIdx = TAB_ORDER.indexOf(activeTab);
  const innerWidth = Math.max(0, dockWidth - 12);
  const tabSlotWidth = innerWidth / TAB_ORDER.length;

  useEffect(() => {
    if (tabSlotWidth <= 0) return;
    if (reduced) {
      indicatorX.setValue(activeIdx * tabSlotWidth);
      return;
    }
    Animated.spring(indicatorX, {
      toValue: activeIdx * tabSlotWidth,
      useNativeDriver: true,
      speed: 24,
      bounciness: 4,
    }).start();
  }, [activeIdx, tabSlotWidth, indicatorX, reduced]);

  useEffect(() => {
    if (reduced) {
      screenFade.setValue(1);
      screenLift.setValue(0);
      return;
    }
    screenFade.setValue(0.4);
    screenLift.setValue(5);
    Animated.parallel([
      Animated.timing(screenFade, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(screenLift, {
        toValue: 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [activeTab, screenFade, screenLift, reduced]);

  const handleDockLayout = (e: LayoutChangeEvent) => {
    setDockWidth(e.nativeEvent.layout.width);
  };

  const notifyMutated = () => setRefreshSignal((n) => n + 1);
  const dockElevation = getElevation('dock', isDark);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top', 'left', 'right']}>
      <Animated.View
        style={[
          styles.screenHost,
          { opacity: screenFade, transform: [{ translateY: screenLift }] },
        ]}
      >
        {activeTab === 'today' ? (
          <DashboardScreen
            refreshSignal={refreshSignal}
            onDataMutated={notifyMutated}
            onOpenCalendarForToday={() => setActiveTab('calendar')}
            onOpenProfile={() => setActiveTab('profile')}
          />
        ) : null}
        {activeTab === 'calendar' ? (
          <CalendarScreen refreshSignal={refreshSignal} onDataMutated={notifyMutated} />
        ) : null}
        {activeTab === 'insights' ? (
          <InsightsScreen refreshSignal={refreshSignal} onDataMutated={notifyMutated} />
        ) : null}
        {activeTab === 'profile' ? (
          <ProfileScreen onDataMutated={notifyMutated} onOpenGiftNote={onOpenGiftNote} />
        ) : null}
      </Animated.View>

      {/* Dark/Light-aware Floating Pill Dock (centered at 640px max on Web) */}
      <View
        pointerEvents="box-none"
        style={[styles.dockOverlay, { paddingBottom: Math.max(insets.bottom, 12) }]}
      >
        <View
          style={[
            styles.dockPill,
            dockElevation,
            { backgroundColor: colors.dockBg, borderColor: colors.border },
          ]}
          onLayout={handleDockLayout}
        >
          {tabSlotWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.slidingPill,
                {
                  width: tabSlotWidth,
                  backgroundColor: colors.primarySoft,
                  transform: [{ translateX: indicatorX }],
                },
              ]}
            />
          ) : null}

          {TAB_ORDER.map((tab) => {
            const selected = activeTab === tab;
            const iconName = selected ? TAB_ICONS[tab].active : TAB_ICONS[tab].inactive;
            return (
              <Pressable
                key={tab}
                style={styles.tabItem}
                onPress={() => setActiveTab(tab)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={t.tabs[tab]}
              >
                <Ionicons
                  name={iconName}
                  size={20}
                  color={selected ? colors.primary : colors.textMuted}
                />
                <AppText
                  variant="micro"
                  weight={selected ? 'bold' : 'medium'}
                  bounded
                  color={selected ? colors.primaryDark : colors.textMuted}
                  numberOfLines={1}
                >
                  {t.tabs[tab]}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}

function RootRouter() {
  const { colors, isDark } = useTheme();
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [showGiftModal, setShowGiftModal] = useState(false);

  useEffect(() => {
    let mounted = true;
    void AsyncStorage.getItem(GIFT_WELCOME_SEEN_KEY)
      .then((seen) => {
        if (mounted && seen !== '1') {
          setShowGiftModal(true);
        }
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const handleCloseGiftModal = () => {
    setShowGiftModal(false);
    void AsyncStorage.setItem(GIFT_WELCOME_SEEN_KEY, '1').catch(() => undefined);
  };

  useEffect(() => {
    let mounted = true;
    const bootTimer = setTimeout(() => {
      if (mounted) setBooting(false);
    }, 4000);

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) {
          setSession(data.session ?? null);
          setBooting(false);
        }
      })
      .catch(() => {
        if (mounted) setBooting(false);
      })
      .finally(() => clearTimeout(bootTimer));

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
    });

    return () => {
      mounted = false;
      clearTimeout(bootTimer);
      sub.subscription.unsubscribe();
    };
  }, []);

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {booting ? (
        <View style={[styles.bootCenter, { backgroundColor: colors.bg }]}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : session ? (
        <AuthenticatedShell onOpenGiftNote={() => setShowGiftModal(true)} />
      ) : (
        <AuthScreen />
      )}
      <GiftWelcomeModal visible={showGiftModal} onClose={handleCloseGiftModal} />
    </>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    NotoSansMyanmar_400Regular,
    NotoSansMyanmar_500Medium,
    NotoSansMyanmar_600SemiBold,
    NotoSansMyanmar_700Bold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <I18nProvider>
          {!fontsLoaded && !fontError ? (
            <View style={styles.bootCenter}>
              <ActivityIndicator size="large" />
            </View>
          ) : (
            <RootRouter />
          )}
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  screenHost: { flex: 1 },
  bootCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingTop: 8,
    alignItems: 'center',
  },
  dockPill: {
    width: '100%',
    maxWidth: MAX_WEB_WIDTH,
    flexDirection: 'row',
    borderRadius: RADIUS.pill,
    padding: 6,
    borderWidth: 1,
    position: 'relative',
    alignItems: 'center',
  },
  slidingPill: {
    position: 'absolute',
    left: 6,
    top: 6,
    bottom: 6,
    borderRadius: RADIUS.pill,
  },
  tabItem: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    gap: 2,
  },
});
