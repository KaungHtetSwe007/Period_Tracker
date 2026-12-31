export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export interface ColorTokens {
  bg: string;
  surface: string;
  surfaceMuted: string;
  surfaceSubtle: string;
  dockBg: string;
  border: string;
  borderStrong: string;

  text: string;
  textSecondary: string;
  textMuted: string;
  onPrimary: string;
  onDarkButton: string;
  ctaBg: string;

  primary: string;
  primarySoft: string;
  primaryBorder: string;
  primaryDark: string;

  menstrual: string;
  menstrualSoft: string;
  follicular: string;
  follicularSoft: string;
  ovulatory: string;
  ovulatorySoft: string;
  luteal: string;
  lutealSoft: string;
  paused: string;
  pausedSoft: string;

  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  skeleton: string;
  scrim: string;
  shadowColor: string;

  fertile: string;
  fertileSoft: string;
  ovulation: string;
  lavender: string;
  lavenderSoft: string;
}

export const LIGHT_COLORS: ColorTokens = {
  bg: '#FBF7F3',
  surface: '#FFFFFF',
  surfaceMuted: '#F3EFEA',
  surfaceSubtle: '#F8F5F1',
  dockBg: 'rgba(255, 255, 255, 0.96)',
  border: '#E9E3DC',
  borderStrong: '#D9D1C8',

  text: '#181516',
  textSecondary: '#645C60',
  textMuted: '#968D91',
  onPrimary: '#FFFFFF',
  onDarkButton: '#FFFFFF',
  ctaBg: '#181516',

  primary: '#C84B59',
  primarySoft: '#FBECEF',
  primaryBorder: '#F2CCD2',
  primaryDark: '#8F2D39',

  menstrual: '#C84B59',
  menstrualSoft: '#FBECEF',
  follicular: '#6D5CAE',
  follicularSoft: '#F2EFFB',
  ovulatory: '#1F7A70',
  ovulatorySoft: '#E7F4F2',
  luteal: '#B7792B',
  lutealSoft: '#FBF3E4',
  paused: '#52606D',
  pausedSoft: '#EEF2F6',

  success: '#1D7A5F',
  successSoft: '#E6F5F0',
  warning: '#B7792B',
  warningSoft: '#FBF3E4',
  danger: '#B93838',
  dangerSoft: '#FCEAEA',
  skeleton: '#EAE4DD',
  scrim: 'rgba(24, 21, 22, 0.48)',
  shadowColor: '#1E1418',

  fertile: '#1F7A70',
  fertileSoft: '#E4F3F0',
  ovulation: '#14635B',
  lavender: '#7C6FB0',
  lavenderSoft: '#F1EEF8',
};

export const DARK_COLORS: ColorTokens = {
  bg: '#121011',
  surface: '#1B181A',
  surfaceMuted: '#252023',
  surfaceSubtle: '#201C1E',
  dockBg: 'rgba(27, 24, 26, 0.96)',
  border: '#2E282B',
  borderStrong: '#3F373B',

  text: '#F5F1EF',
  textSecondary: '#ABA2A6',
  textMuted: '#786F73',
  onPrimary: '#FFFFFF',
  onDarkButton: '#121011',
  ctaBg: '#F5F1EF',

  primary: '#E06B78',
  primarySoft: '#351D22',
  primaryBorder: '#572C34',
  primaryDark: '#F6A5AE',

  menstrual: '#E06B78',
  menstrualSoft: '#351D22',
  follicular: '#9B8CE0',
  follicularSoft: '#252138',
  ovulatory: '#49B4A7',
  ovulatorySoft: '#162F2C',
  luteal: '#DFA355',
  lutealSoft: '#312617',
  paused: '#94A3B8',
  pausedSoft: '#21272E',

  success: '#4CC29E',
  successSoft: '#152F27',
  warning: '#DFA355',
  warningSoft: '#312617',
  danger: '#E86A6A',
  dangerSoft: '#361D1D',
  skeleton: '#2A2528',
  scrim: 'rgba(0, 0, 0, 0.68)',
  shadowColor: '#000000',

  fertile: '#49B4A7',
  fertileSoft: '#162F2C',
  ovulation: '#7DD6CA',
  lavender: '#A89BE0',
  lavenderSoft: '#252138',
};

export const COLORS = LIGHT_COLORS;

export const FONTS = {
  my: {
    regular: 'NotoSansMyanmar_400Regular',
    medium: 'NotoSansMyanmar_500Medium',
    semibold: 'NotoSansMyanmar_600SemiBold',
    bold: 'NotoSansMyanmar_700Bold',
  },
  en: {
    regular: 'PlusJakartaSans_400Regular',
    medium: 'PlusJakartaSans_500Medium',
    semibold: 'PlusJakartaSans_600SemiBold',
    bold: 'PlusJakartaSans_700Bold',
  },
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const RADIUS = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 26,
  pill: 999,
} as const;

export const MAX_WEB_WIDTH = 640;

export function getElevation(level: 'subtle' | 'card' | 'dock', isDark: boolean) {
  if (level === 'card') {
    return {
      shadowColor: isDark ? DARK_COLORS.shadowColor : LIGHT_COLORS.shadowColor,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: isDark ? 0.28 : 0.06,
      shadowRadius: 16,
      elevation: 3,
    };
  }
  if (isDark) {
    return {
      shadowColor: DARK_COLORS.shadowColor,
      shadowOffset: { width: 0, height: level === 'dock' ? 10 : 4 },
      shadowOpacity: level === 'dock' ? 0.35 : 0.16,
      shadowRadius: level === 'dock' ? 20 : 10,
      elevation: level === 'dock' ? 8 : 2,
    };
  }
  return {
    shadowColor: LIGHT_COLORS.shadowColor,
    shadowOffset: { width: 0, height: level === 'dock' ? 10 : 4 },
    shadowOpacity: level === 'dock' ? 0.08 : 0.035,
    shadowRadius: level === 'dock' ? 22 : 12,
    elevation: level === 'dock' ? 8 : 2,
  };
}

export const SHADOW = {
  card: getElevation('subtle', false),
  dock: getElevation('dock', false),
} as const;
