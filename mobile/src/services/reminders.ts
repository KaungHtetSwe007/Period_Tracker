import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { Prediction, Profile } from '../types/api';
import { trackerApi } from './api';

let handlerConfigured = false;

function ensureNotificationHandler() {
  if (handlerConfigured || Platform.OS === 'web') return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('reminders', {
    name: 'Win Notifications',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 150, 100, 150],
  });
}

function getEasProjectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/**
 * Displays an immediate native notification in the phone's notification bar.
 */
export async function showLocalNotificationBar(title: string, body: string): Promise<void> {
  if (Platform.OS === 'web') return;
  ensureNotificationHandler();
  await ensureAndroidChannel();
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return;

  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      sound: 'default',
      ...(Platform.OS === 'android' ? { channelId: 'reminders' } : {}),
    },
    trigger: null,
  });
}

/**
 * Silently refreshes the Expo Push Token with the backend when permission is already granted.
 */
export async function registerExpoPushTokenSilently(daysBefore = 2): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    ensureNotificationHandler();
    await ensureAndroidChannel();
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return;

    const projectId = getEasProjectId();
    if (!projectId) return;
    const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
    if (tokenRes.data && tokenRes.data.length >= 10) {
      await trackerApi.registerPushToken({
        token: tokenRes.data,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        reminder_days_before: daysBefore,
      });
    }
  } catch {
    // Expected in Expo Go SDK 53+ or when FCM credentials are not yet linked
  }
}

function buildReminderTimestamp(
  nextPeriodIso: string,
  daysBefore: number,
  notificationHour: number,
): Date | null {
  const parts = nextPeriodIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [y, m, d] = parts as [number, number, number];
  const triggerDate = new Date(y, m - 1, d - daysBefore, notificationHour, 0, 0, 0);
  return triggerDate.getTime() > Date.now() ? triggerDate : null;
}

export interface EnableRemindersResult {
  mode: 'remote_and_local' | 'local_only';
  scheduledForDate: string | null;
}

/**
 * Enables discreet period reminders cleanly in BOTH:
 * - Expo Go (Android SDK 53+ / iOS): schedules native on-device local notifications
 *   (plus a 2-second confirmation notification) without crashing on removed Expo Go remote push.
 * - Development / Production Builds: ALSO registers the FCM/APNs device token with POST /v1/push-tokens.
 */
export async function enableDiscreetReminders(
  profile: Profile | null,
  prediction: Prediction | null,
  daysBefore = 2,
): Promise<EnableRemindersResult> {
  if (Platform.OS === 'web') {
    throw new Error('Reminders require an iOS or Android device.');
  }

  ensureNotificationHandler();
  await ensureAndroidChannel();

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') {
    throw new Error('Notification permission denied.');
  }

  const discreet = profile?.discreet_notifications ?? true;
  const hour = profile?.notification_hour ?? 9;

  // 1. Always schedule on-device local reminder (works in Expo Go AND offline!)
  await Notifications.cancelAllScheduledNotificationsAsync();

  let scheduledForDate: string | null = null;
  if (prediction && !prediction.is_paused && prediction.next_period_start) {
    const triggerDate = buildReminderTimestamp(prediction.next_period_start, daysBefore, hour);
    if (triggerDate) {
      scheduledForDate = triggerDate.toISOString().slice(0, 10);
      await Notifications.scheduleNotificationAsync({
        content: {
          title: discreet ? 'Calendar Reminder' : 'Cycle Forecast',
          body: discreet
            ? `Upcoming event in ${daysBefore} days.`
            : `Your predicted cycle is expected to begin in ${daysBefore} days.`,
          ...(Platform.OS === 'android' ? { channelId: 'reminders' } : {}),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
        },
      });
    }
  }

  // Send a brief discreet confirmation ping in 2 seconds so the user knows alerts work
  await Notifications.scheduleNotificationAsync({
    content: {
      title: discreet ? 'Calendar Reminder' : 'Win',
      body: discreet
        ? 'Discreet reminders are now enabled on this device.'
        : 'Cycle reminders are now enabled on this device.',
      ...(Platform.OS === 'android' ? { channelId: 'reminders' } : {}),
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 2,
    },
  });

  // 2. Register Expo Push Token (for real notification-bar push from /admin & reminders)
  try {
    const projectId = getEasProjectId();
    if (projectId) {
      const expoToken = await Notifications.getExpoPushTokenAsync({ projectId });
      if (expoToken.data && expoToken.data.length >= 10) {
        await trackerApi.registerPushToken({
          token: expoToken.data,
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          reminder_days_before: daysBefore,
        });
        return { mode: 'remote_and_local', scheduledForDate };
      }
    }
  } catch {
    // Expected in Android Expo Go SDK 53+ where remote push requires a standalone APK + FCM.
    // On-device local reminders above are already active and scheduled cleanly.
  }

  return { mode: 'local_only', scheduledForDate };
}
