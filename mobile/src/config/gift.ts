import type { Language } from '../i18n';
import type { CyclePhase } from '../types/api';

/**
 * Personal gift configuration crafted specially for Win.
 * Edit the dedication paragraphs or signature anytime to personalize further.
 */
export const GIFT_APP_NAME = 'Win';
export const GIFT_RECIPIENT_NAME = 'Win';
export const GIFT_WELCOME_SEEN_KEY = 'win_gift_welcome_seen_v1';

export const GIFT_DEDICATION: Record<
  Language,
  {
    eyebrow: string;
    title: string;
    paragraphs: readonly [string, string];
    signature: string;
    cta: string;
    keepsakeTitle: string;
    keepsakeSubtitle: string;
  }
> = {
  my: {
    eyebrow: 'FOR WIN',
    title: 'Win အတွက် အထူးလက်ဆောင်',
    paragraphs: [
      'နေ့စဉ် ကျန်းမာရေးနဲ့ စက်ဝန်းလေးတွေကို စိတ်အေးလက်အေး ဂရုစိုက်နိုင်ဖို့ Win တစ်ယောက်တည်းအတွက် သီးသန့်ဖန်တီးပေးထားတဲ့ App လေးပါ။',
      'ပင်ပန်းတဲ့ရက်တွေမှာ ကိုယ့်ကိုယ်ကိုယ် ပိုဂရုစိုက်ပြီး အမြဲတမ်း ကျန်းမာပျော်ရွှင်နေဖို့ ဆုတောင်းပေးပါတယ်။',
    ],
    signature: 'With care, always',
    cta: 'စတင်အသုံးပြုမည်',
    keepsakeTitle: 'Win အတွက် အမှတ်တရစာ',
    keepsakeSubtitle: 'သီးသန့်လက်ဆောင် မှတ်စုလေး ပြန်ဖတ်ရန်',
  },
  en: {
    eyebrow: 'MADE FOR WIN',
    title: 'Crafted specially for Win',
    paragraphs: [
      'A quiet, private space built just for you so caring for your health and monthly rhythm feels calm, effortless, and completely yours.',
      'On tender days, rest gently without rush, stay warm, and always take good care of yourself.',
    ],
    signature: 'With care, always',
    cta: 'Open Win',
    keepsakeTitle: 'A Note for Win',
    keepsakeSubtitle: 'Read your personal gift note anytime',
  },
};

const DAILY_CARE_NOTES: Record<Language, Record<CyclePhase, readonly string[]>> = {
  my: {
    menstrual: [
      'ယနေ့ ရေနွေးနွေးလေးသောက်ပြီး ခဏအနားယူပါနော်။ ဗိုက်အောင့်ရင် ရေနွေးအိတ်ကပ်ပြီး သက်သာသလို နေပေးပါ။',
      'ဒီရက်တွေမှာ ကိုယ့်ကိုယ်ကိုယ် ဖိအားမပေးဘဲ ဖြည်းဖြည်းချင်းပဲ သွားပါနော်။ ကြိုက်တဲ့ အစားအစာနွေးနွေးလေး စားပြီး နားနားနေနေ နေပါ။',
      'ပင်ပန်းနေရင် အပြည့်အဝ အနားယူဖို့ မမေ့နဲ့နော်။ Win အတွက် ဂရုစိုက်မှုတွေ အမြဲရှိနေပါတယ်။',
    ],
    follicular: [
      'စွမ်းအင်တွေ ပြန်တက်လာတဲ့ကာလလေးပါ။ ရေများများသောက်ပြီး ပေါ့ပေါ့ပါးပါး ပျော်ရွှင်တဲ့နေ့လေး ဖြစ်ပါစေနော်။',
      'လန်းဆန်းတက်ကြွနေမယ့် ရက်လေးတွေပါ။ ကိုယ်လုပ်ချင်တာလေးတွေကို စိတ်အေးလက်အေး ပျော်ပျော်ရွှင်ရွှင် လုပ်ပါနော်။',
      'မနက်စာကောင်းကောင်းစားပြီး နေ့သစ်လေးကို အပြုံးလေးနဲ့ စတင်လိုက်ပါနော်။',
    ],
    ovulatory: [
      'စက်ဝန်းရဲ့ အလန်းဆန်းဆုံး ကာလလေးထဲ ရောက်နေပါတယ်။ ရေဓာတ်ပြည့်ဝအောင် ဂရုစိုက်ပြီး နေ့ရက်လေးကို ပျော်ရွှင်စွာ ဖြတ်သန်းပါနော်။',
      'ကိုယ်ခန္ဓာရဲ့ ပြောင်းလဲမှုလေးတွေကို မှတ်တမ်းတင်ထားရင် Win အတွက် ခန့်မှန်းချက်တွေ ပိုပြီးတိကျလာပါလိမ့်မယ်။',
      'အလုပ်များနေရင်တောင် ခဏနားပြီး ရေသောက်ဖို့ မမေ့နဲ့နော်။',
    ],
    luteal: [
      'ရာသီမလာမီ ရက်ပိုင်းလေးဖြစ်လို့ စိတ်ပင်ပန်းလွယ်နိုင်ပါတယ်။ ညဘက် စောစောအိပ်ပြီး ကိုယ့်ကိုယ်ကိုယ် ပိုချစ်ပေးပါနော်။',
      'ဒီရက်တွေမှာ အချိုလေးတစ်ခုခု စားချင်တာ၊ နားချင်တာ ပုံမှန်ပါပဲ။ စိတ်အေးအေးထားပြီး သက်သောင့်သက်သာ နေပေးပါနော်။',
      'ပခုံးနဲ့ ခါးညောင်းနေရင် ခဏအကြောလျှော့ပြီး ရေနွေးလေးနဲ့ ချိုးပေးရင် အိပ်ပျော်လွယ်စေပါတယ်နော်။',
    ],
    paused: [
      'လက်ရှိဘဝအဆင့်အရ ခန့်မှန်းချက်ကို ခေတ္တရပ်ထားပါတယ်။ နေ့စဉ်ခံစားချက်နဲ့ မှတ်စုလေးတွေကို အချိန်မရွေး မှတ်ထားနိုင်ပါတယ်။',
    ],
    uninitialized: [
      'Win ရဲ့ ကိုယ်ပိုင်စက်ဝန်းလေးကို စတင်တွက်ချက်ပေးနိုင်ဖို့ နောက်ဆုံးရာသီလာရက်ကို တစ်ချက်မှတ်တမ်းတင်ပေးပါနော်။',
    ],
  },
  en: {
    menstrual: [
      'Take things gently today. Warm tea, a cozy blanket, and unhurried rest can soothe cramps and fatigue.',
      'Be extra kind to yourself today. Eat something warm you love and let yourself slow down without guilt.',
      'Listen to your body and rest whenever you feel tired. You deserve softness and care every day.',
    ],
    follicular: [
      'Energy and focus naturally lift during this phase. Stay hydrated and enjoy a bright, steady day.',
      'A fresh stretch of your cycle. Lean into what inspires you while keeping your pace calm and balanced.',
      'Start softly with a nourishing meal and carry a quiet smile through your day.',
    ],
    ovulatory: [
      'You are near your peak energy window. Keep water close and enjoy feeling radiant and grounded.',
      'Logging subtle body cues now helps Win tailor your future forecasts with even higher accuracy.',
      'Even on busy days, remember to pause for a breath and a glass of water.',
    ],
    luteal: [
      'Your body is winding down before your next period. Prioritize early rest, warm foods, and gentle boundaries.',
      'Cravings or lower energy are completely natural right now. Move softly and give yourself extra comfort.',
      'A warm shower and light stretching before bed can ease tension and bring deeper sleep tonight.',
    ],
    paused: [
      'Forecasts are gently paused for your current life stage. You can still log daily notes and symptoms anytime.',
    ],
    uninitialized: [
      'Log your last period start date once so Win can personalize your cycle rhythm and forecasts.',
    ],
  },
};

/**
 * Time-of-day warm greeting personalized for Win (or her custom profile display name).
 */
export function getPersonalizedGreeting(lang: Language, customName?: string | null): string {
  const name = customName?.trim() || GIFT_RECIPIENT_NAME;
  const hour = new Date().getHours();

  if (lang === 'my') {
    if (hour >= 5 && hour < 12) return `မင်္ဂလာနံနက်ခင်းပါ၊ ${name}`;
    if (hour >= 12 && hour < 17) return `မင်္ဂလာနေ့လယ်ခင်းပါ၊ ${name}`;
    if (hour >= 17 && hour < 21) return `မင်္ဂလာညနေခင်းပါ၊ ${name}`;
    return `ကောင်းသောညပါ၊ ${name}`;
  }

  if (hour >= 5 && hour < 12) return `Good morning, ${name}`;
  if (hour >= 12 && hour < 17) return `Good afternoon, ${name}`;
  if (hour >= 17 && hour < 21) return `Good evening, ${name}`;
  return `Rest well, ${name}`;
}

/**
 * Deterministically selects a fresh caring note per calendar day and cycle phase.
 */
export function getDailyCareNote(phase: CyclePhase, dateIso: string, lang: Language): string {
  const notes = DAILY_CARE_NOTES[lang][phase];
  if (notes.length <= 1) return notes[0] ?? '';

  const numericDay = dateIso
    .split('-')
    .reduce((acc, part) => acc * 31 + (Number(part) || 0), 7);
  const idx = Math.abs(numericDay) % notes.length;
  return notes[idx] ?? notes[0] ?? '';
}
