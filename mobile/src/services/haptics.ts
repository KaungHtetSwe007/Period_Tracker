import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/**
 * Tactile haptics vocabulary (Mobile Taste 6.5):
 * - selection: pickers, switches, language/theme toggles, calendar day tap
 * - confirm: meaningful confirmation (save log, exclude cycle)
 * - success / error: async outcome feedback
 * NEVER call on plain tab navigation taps.
 */
export function hapticSelection(): void {
  if (Platform.OS === 'web') return;
  void Haptics.selectionAsync().catch(() => undefined);
}

export function hapticConfirm(): void {
  if (Platform.OS === 'web') return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

export function hapticSuccess(): void {
  if (Platform.OS === 'web') return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

export function hapticError(): void {
  if (Platform.OS === 'web') return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
}
