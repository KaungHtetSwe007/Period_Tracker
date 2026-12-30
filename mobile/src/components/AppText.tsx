import React from 'react';
import { Platform, Text, type TextProps, type TextStyle } from 'react-native';
import { useI18n } from '../i18n';
import { useTheme } from '../theme/ThemeContext';
import { FONTS } from '../theme/tokens';

export type FontWeightKey = 'regular' | 'medium' | 'semibold' | 'bold';

export type TextVariant =
  | 'display'
  | 'title'
  | 'heading'
  | 'subheading'
  | 'body'
  | 'caption'
  | 'micro'
  | 'number';

const MYANMAR_CHAR_RE = /[\u1000-\u109F\uAA60-\uAA7F]/;

function extractTextContent(children: React.ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(extractTextContent).join('');
  }
  return '';
}

const VARIANT_METRICS: Record<
  TextVariant,
  { size: number; weight: FontWeightKey; enLineHeight: number; myLineHeight: number; tracking?: number }
> = {
  display: { size: 30, weight: 'bold', enLineHeight: 38, myLineHeight: 48, tracking: -0.6 },
  title: { size: 23, weight: 'bold', enLineHeight: 30, myLineHeight: 38, tracking: -0.4 },
  heading: { size: 17, weight: 'semibold', enLineHeight: 23, myLineHeight: 30, tracking: -0.2 },
  subheading: { size: 15, weight: 'semibold', enLineHeight: 21, myLineHeight: 27 },
  body: { size: 14, weight: 'regular', enLineHeight: 21, myLineHeight: 25 },
  caption: { size: 12.5, weight: 'medium', enLineHeight: 18, myLineHeight: 22 },
  micro: { size: 11, weight: 'semibold', enLineHeight: 15, myLineHeight: 19, tracking: 0.5 },
  number: { size: 46, weight: 'bold', enLineHeight: 52, myLineHeight: 52, tracking: -1.2 },
};

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  weight?: FontWeightKey;
  color?: string;
  /** Forces Latin tabular numerals (Plus Jakarta Sans) for crisp dates & metrics */
  numeric?: boolean;
  /** Uppercase micro-label (English only; Myanmar has no uppercase) */
  uppercase?: boolean;
  /** Bounds Dynamic Type scaling for custom chrome/buttons/badges (Mobile Taste 6.1) */
  bounded?: boolean;
}

export function AppText({
  variant = 'body',
  weight,
  color,
  numeric = false,
  uppercase = false,
  bounded = false,
  maxFontSizeMultiplier,
  style,
  children,
  ...rest
}: AppTextProps) {
  const { lang } = useI18n();
  const { colors } = useTheme();
  const metric = VARIANT_METRICS[variant];
  const resolvedWeight = weight ?? metric.weight;
  const resolvedColor = color ?? colors.text;

  const rawText = extractTextContent(children);
  const containsMyanmar = MYANMAR_CHAR_RE.test(rawText);
  const useMyanmarFont = !numeric && (containsMyanmar || lang === 'my');

  const computedStyle: TextStyle = {
    fontFamily: useMyanmarFont ? FONTS.my[resolvedWeight] : FONTS.en[resolvedWeight],
    fontSize: metric.size,
    lineHeight: useMyanmarFont ? metric.myLineHeight : metric.enLineHeight,
    color: resolvedColor,
    letterSpacing: useMyanmarFont ? 0 : (metric.tracking ?? 0),
    ...(numeric ? { fontVariant: ['tabular-nums'] } : {}),
    ...(uppercase && !useMyanmarFont ? { textTransform: 'uppercase' } : {}),
    ...(Platform.OS === 'android' ? { includeFontPadding: false } : {}),
  };

  const resolvedMaxScale =
    maxFontSizeMultiplier ?? (bounded || variant === 'micro' ? 1.35 : undefined);

  return (
    <Text
      style={[computedStyle, style]}
      maxFontSizeMultiplier={resolvedMaxScale}
      {...rest}
    >
      {children}
    </Text>
  );
}

export function getInputFontStyle(lang: 'my' | 'en'): TextStyle {
  return {
    fontFamily: lang === 'my' ? FONTS.my.regular : FONTS.en.regular,
    lineHeight: lang === 'my' ? 24 : 20,
    ...(Platform.OS === 'android' ? { includeFontPadding: false } : {}),
  };
}
