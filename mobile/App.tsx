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
import Constants from 'expo-constants';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Easing,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AdminMessageModal } from './src/components/AdminMessageModal';
import { AppTabBar } from './src/components/AppTabBar';
import { BootSplashScreen } from './src/components/BootSplashScreen';
import { GiftWelcomeModal } from './src/components/GiftWelcomeModal';
import { useReducedMotion } from './src/components/Motion';
import { UpdateModal } from './src/components/UpdateModal';
import { GIFT_WELCOME_SEEN_KEY } from './src/config/gift';
import { I18nProvider, useI18n } from './src/i18n';
import { AuthScreen } from './src/screens/AuthScreen';
import { CalendarScreen } from './src/screens/CalendarScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { InsightsScreen } from './src/screens/InsightsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { trackerApi } from './src/services/api';
import {
  registerExpoPushTokenSilently,
  showLocalNotificationBar,
} from './src/services/reminders';
import { supabase } from './src/services/supabase';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import type { AppReleaseInfo, GiftMessage } from './src/types/api';

type TabKey = 'today' | 'calendar' | 'insights' | 'profile';

const TAB_ICONS: Record<
  TabKey,
  { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap }
> = {
  today: { active: 'water', inactive: 'water-outline' },
  calendar: { active: 'calendar', inactive: 'calendar-outline' },
  insights: { active: 'stats-chart', inactive: 'stats-chart-outline' },
  profile: { active: 'person', inactive: 'person-outline' },
};
const TAB_ORDER: TabKey[] = ['today', 'calendar', 'insights', 'profile'];

function AuthenticatedShell({ onOpenGiftNote }: { onOpenGiftNote: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [unreadQueue, setUnreadQueue] = useState<GiftMessage[]>([]);

  useEffect(() => {
    let mounted = true;
    void registerExpoPushTokenSilently();

    const fetchUnread = () => {
      void trackerApi
        .listUnreadMessages()
        .then(({ messages }) => {
          if (mounted && messages.length > 0) {
            // Fire real notification-bar alert for the newest unread message
            const newest = messages[0];
            if (newest) {
              void showLocalNotificationBar(newest.title, newest.body);
            }
            setUnreadQueue(messages);
          }
        })
        .catch(() => undefined);
    };

    fetchUnread();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') fetchUnread();
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  const handleDismissAdminMessage = (id: string) => {
    setUnreadQueue((prev) => prev.filter((m) => m.id !== id));
    void trackerApi.markMessageRead(id).catch(() => undefined);
  };

  const screenFade = useRef(new Animated.Value(1)).current;
  const screenLift = useRef(new Animated.Value(0)).current;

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

  const notifyMutated = () => setRefreshSignal((n) => n + 1);
  const tabs = TAB_ORDER.map((key) => ({
    key,
    label: t.tabs[key],
    icon: TAB_ICONS[key].inactive,
    iconActive: TAB_ICONS[key].active,
  }));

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

      <AdminMessageModal
        message={unreadQueue[0] ?? null}
        onDismiss={handleDismissAdminMessage}
      />

      <AppTabBar tabs={tabs} active={activeTab} onChange={setActiveTab} />
    </SafeAreaView>
  );
}

function RootRouter() {
  const { isDark } = useTheme();
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [minSplashDone, setMinSplashDone] = useState(false);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<AppReleaseInfo | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setMinSplashDone(true), 1200);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let mounted = true;
    const currentCode = Constants.expoConfig?.android?.versionCode ?? 1;
    const checkUpdate = () => {
      void trackerApi
        .getAppVersion()
        .then((rel) => {
          if (mounted && rel && rel.latest_version_code > currentCode) {
            setAvailableUpdate(rel);
          }
        })
        .catch(() => undefined);
    };
    checkUpdate();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkUpdate();
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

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

  const showLoading = booting || !minSplashDone;

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {showLoading ? (
        <BootSplashScreen />
      ) : session ? (
        <AuthenticatedShell onOpenGiftNote={() => setShowGiftModal(true)} />
      ) : (
        <AuthScreen />
      )}
      {!showLoading ? (
        <GiftWelcomeModal visible={showGiftModal} onClose={handleCloseGiftModal} />
      ) : null}
      {!showLoading ? (
        <UpdateModal
          release={availableUpdate}
          onDismiss={() => setAvailableUpdate(null)}
        />
      ) : null}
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
          {!fontsLoaded && !fontError ? <BootSplashScreen /> : <RootRouter />}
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
});
