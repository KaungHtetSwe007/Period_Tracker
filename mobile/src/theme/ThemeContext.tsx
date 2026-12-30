import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import {
  DARK_COLORS,
  LIGHT_COLORS,
  type ColorTokens,
  type ResolvedTheme,
  type ThemePreference,
} from './tokens';

const THEME_STORAGE_KEY = 'lunaflow_theme_pref';

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  isDark: boolean;
  colors: ColorTokens;
  setPreference: (pref: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPrefState] = useState<ThemePreference>('system');

  useEffect(() => {
    void AsyncStorage.getItem(THEME_STORAGE_KEY).then((saved) => {
      if (saved === 'system' || saved === 'light' || saved === 'dark') {
        setPrefState(saved);
      }
    });
  }, []);

  const setPreference = (pref: ThemePreference) => {
    setPrefState(pref);
    void AsyncStorage.setItem(THEME_STORAGE_KEY, pref);
  };

  const resolved: ResolvedTheme =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      resolved,
      isDark: resolved === 'dark',
      colors: resolved === 'dark' ? DARK_COLORS : LIGHT_COLORS,
      setPreference,
    }),
    [preference, resolved],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      preference: 'light',
      resolved: 'light',
      isDark: false,
      colors: LIGHT_COLORS,
      setPreference: () => undefined,
    };
  }
  return ctx;
}
