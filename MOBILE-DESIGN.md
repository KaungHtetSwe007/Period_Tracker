# MOBILE-DESIGN.md - Win (Personal Gift Edition)

Standing design source of truth for the **Win** React Native / Expo mobile application (`mobile/`).
Every screen, component, and future redesign pass inherits these commitments.

## App Read

```
APP READ: Intimate, privacy-first menstrual health & cycle tracking gift app crafted
specially for Win (bilingual Myanmar + English); calm editorial minimalism with warm stone
neutrals, dusty rose-clay accent, first-open keepsake welcome card, and phase-aware daily
care notes.
platforms: Android first-class · iOS first-class · web best-effort (max-width 640px)
posture: unified-brand
offline: graceful error + retry banner (network-backed Supabase RLS + Fastify API)
```

## Nav Read

```
NAV READ
platforms: Android + iOS (web: best-effort, centered 640px shell)
tabs (4): Today · Calendar · Insights · Profile
auth: root session gate (AuthScreen ↔ AuthenticatedShell), never nested inside tabs
entry points:
  - Today (DashboardScreen): Personal greeting, Cycle Ring hero, 1-tap Primary CTA & Quick Start, daily phase tip, human-formatted WMA forecast
  - Calendar (CalendarScreen): Localized month grid + Today jump, 1-tap multi-day period logger, collapsible BBT/LH biomarkers, AES-256-GCM notes
  - Insights (InsightsScreen): KPI strip, phase & day symptom correlations, cycle history with exclude toggle
  - Profile (ProfileScreen): Avatar monogram & color tone, Display Name, Birth Year/Age, Life-Stage goal, +/- stepper controls, Language/Theme, Reminders, Export & Delete, Sign Out
sheets: none (inline editors keep context visible without modal depth)
max taps to any core screen: 1
```

## The Three Dials

| Dial | Value | Rationale |
| --- | --- | --- |
| `DESIGN_EXPRESSION` | `7` | Soft Flo-inspired editorial minimalism (`Noto Sans Myanmar` + `Plus Jakarta Sans`), warm cream `#FBF7F3`, dusty rose-clay, teal fertile & muted lavender accents |
| `MOTION_INTENSITY` | `5` | UI-thread spring press feedback (`0.96`), 920ms cycle-ring arc sweep, serene ambient halo, staggered first-mount entrances, full Reduce Motion fallback |
| `VISUAL_DENSITY` | `4` | Calm consumer health spacing (`20pt` horizontal margins, generous Burmese line heights, `>= 44pt` touch targets) |

**Category Bias Applied (Health / Fitness)**:
- Prefer: One hero metric per screen (Cycle Day Ring on Today), generous typography, encouraging-but-plain non-alarmist copy, explicit non-contraception statistical disclaimer.
- Avoid: Stat-triplet card clutter, aggressive saturated red progress bars, streak-guilt copy, card-stack repetition, indigo/violet gradients.

**Signature Element Budget**:
- Today: Animated SVG Cycle Ring with subtle dial ticks and breathing aura.
- Calendar: Clean menstrual/fertile/predicted calendar grid with tactile selection.
- Insights: UI-thread `scaleX` animated symptom correlation bars + flat cycle history rows.
- Settings: Inset-grouped minimalist preference rows with Light/Dark/System theme control.

## Design System & SAFE/RISK Register

### SAFE Choices
- Single warm neutral gray ramp in both Light (`#FAF9F7` / `#FFFFFF` / `#EAE5DF`) and Dark (`#121011` / `#1B1719` / `#2B2528`) modes; never mixing cool and warm grays.
- Single icon family (`@expo/vector-icons` Ionicons outline/filled pairs) across the entire app; zero emoji icons.
- One radius scale (`8 / 12 / 18 / 24 / 999`) applied consistently by component role.
- `>= 44pt` touch targets, `maxFontSizeMultiplier={1.35}` on chrome/buttons/tabs, unbounded body scaling, and full `AccessibilityInfo.isReduceMotionEnabled()` support.
- `expo-haptics` strictly scoped to selection toggles, meaningful confirmations, and async success/error outcomes (never on plain tab switches).

### Named RISKS
1. **RISK**: Custom `Noto Sans Myanmar` + `Plus Jakarta Sans` font pair (loaded via `expo-font` pre-render) with automatic script detection and `letterSpacing: 0` for Burmese.
   - *gain*: Crisp modern Myanmar Unicode legibility without vertical vowel clipping or broken conjunct clusters, paired with tabular numerals for dates and cycle counts.
   - *cost*: Small asset bundle addition and explicit splash/boot gating before first render.
2. **RISK**: Dusty Rose-Clay (`#C84B59` light / `#E06B78` dark) primary accent with muted botanical phase accents (Sage Teal, Muted Iris, Warm Ochre) instead of generic healthcare blue or hot pink.
   - *gain*: Calm, mature editorial health identity with high contrast in both light and dark modes.
   - *cost*: Strict discipline required to keep phase tints muted so the primary accent stays unmistakable.
3. **RISK**: Floating pill bottom dock with spring-animated active pill (`App.tsx`).
   - *gain*: Cohesive minimalist signature navigation across Android, iOS, and Web.
   - *cost*: App owns safe-area bottom insets (`useSafeAreaInsets`), `accessibilityRole="tab"`, and `maxFontSizeMultiplier` directly.

## Token & Component Locations
- Semantic Light/Dark palette, typography map, spacing, radii, elevation: `mobile/src/theme/tokens.ts`
- Script-aware bilingual typography component: `mobile/src/components/AppText.tsx`
- UI-thread motion primitives & Reduced Motion hook: `mobile/src/components/Motion.tsx`
- Layout-mirrored skeleton loaders: `mobile/src/components/Skeleton.tsx`
- Reusable Flo-inspired UI primitives: `AppHeader`, `WeekCalendarStrip`, `CycleStatusCard`, `PrimaryActionButton`, `InsightCard`, `SymptomCategoryCard`, `SymptomChip`, `CycleCalendarLegend`, `SectionHeader`, `EmptyState`, `BottomSheet`, `DayLogSheet`, `SettingsRow`, `AppTabBar`
- Personal gift configuration & daily care notes: `mobile/src/config/gift.ts`
- First-open keepsake welcome modal: `mobile/src/components/GiftWelcomeModal.tsx`
- Haptics vocabulary wrapper: `mobile/src/services/haptics.ts`
