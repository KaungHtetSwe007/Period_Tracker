import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useI18n } from '../i18n';
import { hapticSelection } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { getElevation, RADIUS } from '../theme/tokens';
import { AppText, getInputFontStyle } from './AppText';
import { ScalePressable } from './Motion';

const BMI_STORAGE_KEY = 'win_bmi_metrics_v1';

type UnitSystem = 'imperial' | 'metric';
type GenderOption = 'female' | 'male';

interface StoredBmi {
  unit: UnitSystem;
  gender: GenderOption;
  cm: string;
  kg: string;
  ft: string;
  inch: string;
  lb: string;
}

interface Props {
  age?: number | null;
}

type BmiCategory = 'underweight' | 'healthy' | 'overweight' | 'obese';

function classifyBmi(bmi: number): BmiCategory {
  if (bmi < 18.5) return 'underweight';
  if (bmi < 25) return 'healthy';
  if (bmi < 30) return 'overweight';
  return 'obese';
}

/**
 * Flo-matched BMI Calculator card supporting both ft/in + lb (popular in Myanmar)
 * and cm + kg, with a 4-zone visual spectrum bar and AsyncStorage persistence.
 */
export function BmiCard({ age }: Props) {
  const { lang } = useI18n();
  const { colors, isDark } = useTheme();
  const inputFont = getInputFontStyle(lang);

  const [unit, setUnit] = useState<UnitSystem>('imperial');
  const [gender, setGender] = useState<GenderOption>('female');
  const [cm, setCm] = useState('');
  const [kg, setKg] = useState('');
  const [ft, setFt] = useState('');
  const [inch, setInch] = useState('');
  const [lb, setLb] = useState('');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    void AsyncStorage.getItem(BMI_STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<StoredBmi>;
        if (parsed.unit === 'metric' || parsed.unit === 'imperial') setUnit(parsed.unit);
        if (parsed.gender === 'female' || parsed.gender === 'male') setGender(parsed.gender);
        if (typeof parsed.cm === 'string') setCm(parsed.cm);
        if (typeof parsed.kg === 'string') setKg(parsed.kg);
        if (typeof parsed.ft === 'string') setFt(parsed.ft);
        if (typeof parsed.inch === 'string') setInch(parsed.inch);
        if (typeof parsed.lb === 'string') setLb(parsed.lb);
      })
      .catch(() => undefined)
      .finally(() => setHydrated(true));
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const payload: StoredBmi = { unit, gender, cm, kg, ft, inch, lb };
    void AsyncStorage.setItem(BMI_STORAGE_KEY, JSON.stringify(payload)).catch(() => undefined);
  }, [hydrated, unit, gender, cm, kg, ft, inch, lb]);

  const metrics = useMemo(() => {
    let heightMeters: number | null = null;
    let weightKg: number | null = null;

    if (unit === 'metric') {
      const h = Number(cm);
      const w = Number(kg);
      if (Number.isFinite(h) && Number.isFinite(w) && h >= 80 && h <= 250 && w >= 20 && w <= 300) {
        heightMeters = h / 100;
        weightKg = w;
      }
    } else {
      const f = Number(ft);
      const i = inch.trim() === '' ? 0 : Number(inch);
      const wLb = Number(lb);
      if (
        Number.isFinite(f) &&
        Number.isFinite(i) &&
        Number.isFinite(wLb) &&
        f >= 3 &&
        f <= 8 &&
        i >= 0 &&
        i < 12 &&
        wLb >= 45 &&
        wLb <= 600
      ) {
        const totalInches = f * 12 + i;
        if (totalInches > 0) {
          heightMeters = totalInches * 0.0254;
          weightKg = wLb * 0.45359237;
        }
      }
    }

    if (!heightMeters || !weightKg) return null;

    const bmi = Math.round((weightKg / (heightMeters * heightMeters)) * 10) / 10;

    // Gender-adjusted healthy weight range (female leans slightly lower within 18.5-24.9)
    const minBmi = gender === 'female' ? 18.5 : 19.0;
    const maxBmi = gender === 'female' ? 24.0 : 24.9;
    const minKg = minBmi * heightMeters * heightMeters;
    const maxKg = maxBmi * heightMeters * heightMeters;

    const idealRange =
      unit === 'metric'
        ? `${Math.round(minKg)} - ${Math.round(maxKg)} kg`
        : `${Math.round(minKg * 2.20462)} - ${Math.round(maxKg * 2.20462)} lb`;

    // Deurenberg adult body-fat estimate (sex = 1 for male, 0 for female)
    const effectiveAge = age && age >= 15 && age <= 85 ? age : 25;
    const sexFactor = gender === 'male' ? 1 : 0;
    const rawBf = 1.2 * bmi + 0.23 * effectiveAge - 10.8 * sexFactor - 5.4;
    const bodyFatPct = Math.max(5, Math.min(60, Math.round(rawBf * 10) / 10));

    return { bmi, idealRange, bodyFatPct };
  }, [unit, gender, cm, kg, ft, inch, lb, age]);

  const bmiValue = metrics?.bmi ?? null;

  const category = bmiValue !== null ? classifyBmi(bmiValue) : null;

  const badgeStyle = useMemo(() => {
    switch (category) {
      case 'underweight':
        return {
          bg: colors.lavenderSoft,
          fg: colors.lavender,
          label: lang === 'my' ? 'Underweight (ပိန်)' : 'Underweight',
          tip:
            lang === 'my'
              ? 'အာဟာရပြည့်ဝတဲ့ အစားအစာလေးတွေ ပုံမှန်စားပေးပါနော်။'
              : 'Focus on nourishing, balanced meals and steady rest.',
        };
      case 'healthy':
        return {
          bg: colors.fertileSoft,
          fg: colors.fertile,
          label: lang === 'my' ? 'Healthy (ပုံမှန်)' : 'Healthy Range',
          tip:
            lang === 'my'
              ? 'ကျန်းမာတဲ့ ပုံမှန် BMI အတွင်းမှာ ရှိနေပါတယ်။'
              : 'Within the standard healthy BMI range.',
        };
      case 'overweight':
        return {
          bg: colors.warningSoft,
          fg: colors.warning,
          label: lang === 'my' ? 'Overweight' : 'Overweight',
          tip:
            lang === 'my'
              ? 'ပေါ့ပေါ့ပါးပါး လမ်းလျှောက်ခြင်းနဲ့ ရေများများသောက်ပေးပါနော်။'
              : 'Light daily movement and hydration support steady energy.',
        };
      case 'obese':
        return {
          bg: colors.primarySoft,
          fg: colors.primaryDark,
          label: 'Higher BMI',
          tip:
            lang === 'my'
              ? 'ကျန်းမာရေးစစ်ဆေးမှုအတွက် ဆရာဝန်နဲ့ တိုင်ပင်နိုင်ပါတယ်။'
              : 'Consider discussing personalized health goals with a clinician.',
        };
      default:
        return null;
    }
  }, [category, colors, lang]);

  // Map BMI 15..35 onto 0%..100% along the spectrum bar
  const markerLeftPct = useMemo(() => {
    if (bmiValue === null) return null;
    const clamped = Math.max(15, Math.min(35, bmiValue));
    return ((clamped - 15) / 20) * 100;
  }, [bmiValue]);

  return (
    <View
      style={[
        styles.card,
        getElevation('card', isDark),
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {/* Card Header + Unit Switcher */}
      <View style={styles.headRow}>
        <View style={styles.titleRow}>
          <View style={[styles.iconWrap, { backgroundColor: colors.primarySoft }]}>
            <Ionicons name="body-outline" size={16} color={colors.primary} />
          </View>
          <View style={styles.titleTextWrap}>
            <AppText variant="subheading" weight="bold" numberOfLines={1}>
              BMI Calculator
            </AppText>
            <AppText variant="micro" color={colors.textMuted} numberOfLines={2}>
              {lang === 'my' ? 'အရပ်နဲ့ အလေးချိန် တွက်ရန်' : 'Body Mass Index estimate'}
            </AppText>
          </View>
        </View>

        <View style={[styles.unitToggle, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
          <ScalePressable
            onPress={() => {
              hapticSelection();
              setUnit('imperial');
            }}
            style={[
              styles.unitBtn,
              unit === 'imperial' && { backgroundColor: colors.surface },
            ]}
            accessibilityLabel="Feet and pounds"
          >
            <AppText
              variant="micro"
              numeric
              bounded
              color={unit === 'imperial' ? colors.primaryDark : colors.textMuted}
            >
              ft / lb
            </AppText>
          </ScalePressable>
          <ScalePressable
            onPress={() => {
              hapticSelection();
              setUnit('metric');
            }}
            style={[
              styles.unitBtn,
              unit === 'metric' && { backgroundColor: colors.surface },
            ]}
            accessibilityLabel="Centimeters and kilograms"
          >
            <AppText
              variant="micro"
              numeric
              bounded
              color={unit === 'metric' ? colors.primaryDark : colors.textMuted}
            >
              cm / kg
            </AppText>
          </ScalePressable>
        </View>
      </View>

      {/* Gender Toggle (Female / Male) */}
      <View style={styles.genderRow}>
        {(['female', 'male'] as const).map((g) => {
          const active = gender === g;
          return (
            <ScalePressable
              key={g}
              containerStyle={styles.flex1}
              onPress={() => {
                hapticSelection();
                setGender(g);
              }}
              accessibilityLabel={g === 'female' ? 'Female' : 'Male'}
              style={[
                styles.genderBtn,
                {
                  backgroundColor: active ? colors.primarySoft : colors.surfaceSubtle,
                  borderColor: active ? colors.primaryBorder : colors.border,
                },
              ]}
            >
              <Ionicons
                name={g === 'female' ? 'female-outline' : 'male-outline'}
                size={15}
                color={active ? colors.primary : colors.textMuted}
              />
              <AppText
                variant="caption"
                weight="semibold"
                bounded
                color={active ? colors.primaryDark : colors.textSecondary}
              >
                {g === 'female' ? 'Female' : 'Male'}
              </AppText>
            </ScalePressable>
          );
        })}
      </View>

      {/* Inputs */}
      {unit === 'imperial' ? (
        <View style={styles.inputRow}>
          <View style={styles.inputCol}>
            <AppText variant="micro" color={colors.textSecondary}>
              {lang === 'my' ? 'အရပ် (ft)' : 'Height (ft)'}
            </AppText>
            <TextInput
              style={[
                styles.input,
                inputFont,
                { borderColor: colors.border, backgroundColor: colors.surfaceSubtle, color: colors.text },
              ]}
              placeholder="5"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              maxLength={1}
              value={ft}
              onChangeText={setFt}
            />
          </View>
          <View style={styles.inputCol}>
            <AppText variant="micro" color={colors.textSecondary}>
              {lang === 'my' ? 'လက်မ (in)' : 'Inches (in)'}
            </AppText>
            <TextInput
              style={[
                styles.input,
                inputFont,
                { borderColor: colors.border, backgroundColor: colors.surfaceSubtle, color: colors.text },
              ]}
              placeholder="3"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              maxLength={4}
              value={inch}
              onChangeText={setInch}
            />
          </View>
          <View style={styles.inputColWide}>
            <AppText variant="micro" color={colors.textSecondary}>
              {lang === 'my' ? 'အလေးချိန် (lb)' : 'Weight (lb)'}
            </AppText>
            <TextInput
              style={[
                styles.input,
                inputFont,
                { borderColor: colors.border, backgroundColor: colors.surfaceSubtle, color: colors.text },
              ]}
              placeholder="110"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              maxLength={5}
              value={lb}
              onChangeText={setLb}
            />
          </View>
        </View>
      ) : (
        <View style={styles.inputRow}>
          <View style={styles.inputColWide}>
            <AppText variant="micro" color={colors.textSecondary}>
              {lang === 'my' ? 'အရပ် (cm)' : 'Height (cm)'}
            </AppText>
            <TextInput
              style={[
                styles.input,
                inputFont,
                { borderColor: colors.border, backgroundColor: colors.surfaceSubtle, color: colors.text },
              ]}
              placeholder="160"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              maxLength={5}
              value={cm}
              onChangeText={setCm}
            />
          </View>
          <View style={styles.inputColWide}>
            <AppText variant="micro" color={colors.textSecondary}>
              {lang === 'my' ? 'အလေးချိန် (kg)' : 'Weight (kg)'}
            </AppText>
            <TextInput
              style={[
                styles.input,
                inputFont,
                { borderColor: colors.border, backgroundColor: colors.surfaceSubtle, color: colors.text },
              ]}
              placeholder="50"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              maxLength={5}
              value={kg}
              onChangeText={setKg}
            />
          </View>
        </View>
      )}

      {/* Live Result + 4-Zone Spectrum Bar */}
      <View style={[styles.resultBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
        <View style={styles.resultTop}>
          <View style={styles.bmiNumRow}>
            <AppText variant="title" numeric weight="bold" color={colors.text}>
              {bmiValue !== null ? bmiValue.toFixed(1) : '--'}
            </AppText>
            <AppText variant="micro" numeric color={colors.textMuted}>
              BMI
            </AppText>
          </View>

          {badgeStyle ? (
            <View style={[styles.statusPill, { backgroundColor: badgeStyle.bg }]}>
              <AppText variant="micro" bounded color={badgeStyle.fg}>
                {badgeStyle.label}
              </AppText>
            </View>
          ) : (
            <AppText variant="caption" color={colors.textMuted}>
              {lang === 'my' ? 'အရပ်နဲ့ အလေးချိန် ထည့်ပါ' : 'Enter height & weight'}
            </AppText>
          )}
        </View>

        {/* Spectrum track */}
        <View style={styles.spectrumWrap}>
          <View style={styles.spectrumTrack}>
            <View style={[styles.seg, { flex: 3.5, backgroundColor: colors.lavender }]} />
            <View style={[styles.seg, { flex: 6.5, backgroundColor: colors.fertile }]} />
            <View style={[styles.seg, { flex: 5, backgroundColor: colors.warning }]} />
            <View style={[styles.seg, { flex: 5, backgroundColor: colors.primary }]} />
          </View>
          {markerLeftPct !== null ? (
            <View
              style={[
                styles.markerDot,
                {
                  left: `${markerLeftPct}%`,
                  backgroundColor: colors.surface,
                  borderColor: colors.text,
                },
              ]}
            />
          ) : null}
        </View>

        <View style={styles.scaleLabels}>
          <AppText variant="micro" numeric color={colors.textMuted}>18.5</AppText>
          <AppText variant="micro" numeric color={colors.textMuted}>25.0</AppText>
          <AppText variant="micro" numeric color={colors.textMuted}>30.0</AppText>
        </View>

        {metrics ? (
          <View style={[styles.extraMetricsRow, { borderTopColor: colors.border }]}>
            <View style={styles.extraMetricCell}>
              <AppText variant="micro" color={colors.textMuted}>
                Ideal Weight
              </AppText>
              <AppText variant="caption" numeric weight="bold" color={colors.text}>
                {metrics.idealRange}
              </AppText>
            </View>
            <View style={[styles.extraMetricDivider, { backgroundColor: colors.border }]} />
            <View style={styles.extraMetricCell}>
              <AppText variant="micro" color={colors.textMuted}>
                Est. Body Fat
              </AppText>
              <AppText variant="caption" numeric weight="bold" color={colors.text}>
                ~{metrics.bodyFatPct}%
              </AppText>
            </View>
          </View>
        ) : null}

        {badgeStyle ? (
          <AppText variant="caption" color={colors.textSecondary}>
            {badgeStyle.tip}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  titleTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  unitToggle: {
    flexDirection: 'row',
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    padding: 3,
    gap: 2,
    flexShrink: 0,
  },
  unitBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  flex1: { flex: 1 },
  genderRow: {
    flexDirection: 'row',
    gap: 10,
  },
  genderBtn: {
    minHeight: 40,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  extraMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    marginTop: 2,
  },
  extraMetricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  extraMetricDivider: {
    width: StyleSheet.hairlineWidth,
    height: 26,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  inputCol: {
    flex: 1,
    gap: 5,
  },
  inputColWide: {
    flex: 1.4,
    gap: 5,
  },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    minHeight: 44,
    fontSize: 15,
  },
  resultBox: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  resultTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bmiNumRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  spectrumWrap: {
    position: 'relative',
    justifyContent: 'center',
    height: 16,
  },
  spectrumTrack: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    gap: 2,
  },
  seg: {
    height: '100%',
  },
  markerDot: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2.5,
    marginLeft: -8,
  },
  scaleLabels: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: -4,
  },
});
