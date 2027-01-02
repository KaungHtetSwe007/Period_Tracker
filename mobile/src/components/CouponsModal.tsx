import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LOVE_COUPONS, type LoveCoupon } from '../config/gift';
import { useI18n } from '../i18n';
import { trackerApi } from '../services/api';
import { hapticConfirm, hapticError, hapticSuccess } from '../services/haptics';
import { useTheme } from '../theme/ThemeContext';
import { RADIUS } from '../theme/tokens';
import { AppText } from './AppText';
import { BottomSheet } from './BottomSheet';
import { ScalePressable } from './Motion';

const REDEEMED_KEY = 'win_redeemed_coupons_v1';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export function CouponsModal({ visible, onClose }: Props) {
  const { lang, t } = useI18n();
  const { colors } = useTheme();
  const [redeemed, setRedeemed] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setNotice(null);
    void AsyncStorage.getItem(REDEEMED_KEY)
      .then((raw) => {
        if (raw) setRedeemed(JSON.parse(raw) as string[]);
      })
      .catch(() => undefined);
  }, [visible]);

  const handleRedeem = async (coupon: LoveCoupon) => {
    hapticConfirm();
    setBusyId(coupon.id);
    setNotice(null);
    try {
      const label = `Coupon: ${coupon.myTitle}`;
      await trackerApi.sendComfortRequest(coupon.id, label).catch(() => undefined);
      const next = [...new Set([...redeemed, coupon.id])];
      setRedeemed(next);
      await AsyncStorage.setItem(REDEEMED_KEY, JSON.stringify(next));
      hapticSuccess();
      setNotice(
        lang === 'my'
          ? 'Coupon သုံးပြီးပါပြီ။ Kaung ဆီ အကြောင်းကြားပြီးပါပြီ!'
          : 'Coupon redeemed and sent to Kaung!',
      );
    } catch {
      hapticError();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={lang === 'my' ? 'Win အတွက် Coupons' : 'Coupons for Win'}
      subtitle={lang === 'my' ? 'အချိန်မရွေး သုံးလို့ရတဲ့ လက်ဆောင်ကတ်လေးများ' : 'Redeemable anytime'}
      closeLabel={t.common.cancel}
    >
      {notice ? (
        <View style={[styles.noticeBox, { backgroundColor: colors.successSoft }]}>
          <AppText variant="caption" weight="semibold" color={colors.success}>
            {notice}
          </AppText>
        </View>
      ) : null}

      {LOVE_COUPONS.map((c) => {
        const isUsed = redeemed.includes(c.id);
        return (
          <View
            key={c.id}
            style={[
              styles.couponCard,
              {
                backgroundColor: isUsed ? colors.surfaceMuted : colors.surface,
                borderColor: isUsed ? colors.border : colors.primaryBorder,
              },
            ]}
          >
            <View style={[styles.ticketIcon, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="ticket-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.flex1}>
              <AppText variant="subheading" weight="bold">
                {lang === 'my' ? c.myTitle : c.enTitle}
              </AppText>
              <AppText variant="caption" color={colors.textSecondary}>
                {lang === 'my' ? c.myDesc : c.enDesc}
              </AppText>
            </View>
            <ScalePressable
              disabled={isUsed || busyId === c.id}
              onPress={() => void handleRedeem(c)}
              style={[
                styles.redeemBtn,
                {
                  backgroundColor: isUsed ? colors.surface : colors.primary,
                  borderColor: isUsed ? colors.border : colors.primary,
                },
              ]}
              accessibilityLabel={isUsed ? 'Redeemed' : 'Redeem coupon'}
            >
              <AppText
                variant="micro"
                bounded
                color={isUsed ? colors.textMuted : colors.onPrimary}
              >
                {isUsed
                  ? lang === 'my'
                    ? 'သုံးပြီး'
                    : 'Used'
                  : lang === 'my'
                    ? 'သုံးမည်'
                    : 'Use'}
              </AppText>
            </ScalePressable>
          </View>
        );
      })}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  noticeBox: { borderRadius: RADIUS.sm, padding: 12 },
  couponCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: 14,
  },
  ticketIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: { flex: 1, gap: 2 },
  redeemBtn: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
