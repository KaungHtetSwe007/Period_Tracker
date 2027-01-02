import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type {
  AppReleaseInfo,
  Cycle,
  DailyLog,
  DashboardState,
  FlowLevel,
  GiftMessage,
  LhResult,
  LifeStageMode,
  Prediction,
  Profile,
  PushToken,
  SymptomInsights,
} from '../types/api';
import { supabase } from './supabase';

function extractMetroHost(): string | null {
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants as unknown as { manifest2?: { extra?: { expoClient?: { hostUri?: string } } } })
      .manifest2?.extra?.expoClient?.hostUri ??
    null;

  if (!hostUri) return null;
  const host = hostUri.split(':')[0]?.trim();
  if (!host || host === 'localhost' || host === '127.0.0.1') return null;
  return host;
}

function resolveApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  // Always honor production HTTPS endpoints verbatim
  if (configured && configured.startsWith('https://')) {
    return configured.replace(/\/+$/, '');
  }

  // In Expo Go on a physical phone, auto-detect the laptop's current Wi-Fi IP from Metro
  // so switching Wi-Fi networks never requires manually editing mobile/.env
  if (Platform.OS !== 'web') {
    const metroHost = extractMetroHost();
    if (metroHost) {
      return `http://${metroHost}:3000`;
    }
  }

  if (configured) return configured.replace(/\/+$/, '');
  return Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';
}

export const API_BASE_URL = resolveApiBaseUrl();

export class ApiClientError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
  }
}

async function getAccessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new ApiClientError('Not authenticated. Please sign in again.', 401);
  }
  return token;
}

const IS_REMOTE_HTTPS = API_BASE_URL.startsWith('https://');
// Remote free-tier hosts (e.g. Render) can cold-start in 25-40s after idle; LAN stays fast at 10s.
const REQUEST_TIMEOUT_MS = IS_REMOTE_HTTPS ? 45_000 : 10_000;

async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    responseType?: 'json' | 'text';
  } = {},
): Promise<T> {
  const token = await getAccessToken();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiClientError(
        IS_REMOTE_HTTPS
          ? `Server is waking up or timed out (${API_BASE_URL}). Please try again in a few seconds.`
          : `API timeout (${API_BASE_URL}). Check Wi-Fi LAN IP, backend server, or firewall (port 3000).`,
        408,
      );
    }
    throw new ApiClientError(
      IS_REMOTE_HTTPS
        ? `Cannot connect to server (${API_BASE_URL}). Check your internet connection and try again.`
        : `Cannot connect to API (${API_BASE_URL}). Make sure backend is running and phone is on the same Wi-Fi.`,
      0,
    );
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errJson = (await response.json()) as { message?: string };
      if (errJson.message) message = errJson.message;
    } catch {
      // keep fallback message
    }
    throw new ApiClientError(message, response.status);
  }

  if (options.responseType === 'text') {
    return (await response.text()) as unknown as T;
  }
  return (await response.json()) as T;
}

export function getTodayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const trackerApi = {
  getDashboard(date: string = getTodayLocalIso()): Promise<DashboardState> {
    return apiRequest<DashboardState>(`/v1/dashboard?date=${encodeURIComponent(date)}`);
  },

  upsertLog(payload: {
    date: string;
    flow_level: FlowLevel;
    symptoms: string[];
    mood: string | null;
    bbt_c: number | null;
    lh_result: LhResult | null;
    notes?: string | null;
    reference_date?: string;
  }): Promise<{ log: DailyLog; dashboard: DashboardState }> {
    return apiRequest('/v1/logs', {
      method: 'POST',
      body: {
        ...payload,
        reference_date: payload.reference_date ?? getTodayLocalIso(),
      },
    });
  },

  patchLog(
    date: string,
    payload: {
      flow_level?: FlowLevel;
      symptoms?: string[];
      mood?: string | null;
      bbt_c?: number | null;
      lh_result?: LhResult | null;
      notes?: string | null;
      reference_date?: string;
    },
  ): Promise<{ log: DailyLog; dashboard: DashboardState }> {
    return apiRequest(`/v1/logs/${encodeURIComponent(date)}`, {
      method: 'PATCH',
      body: {
        ...payload,
        reference_date: payload.reference_date ?? getTodayLocalIso(),
      },
    });
  },

  deleteLog(date: string): Promise<{ deleted: boolean; dashboard: DashboardState }> {
    const ref = encodeURIComponent(getTodayLocalIso());
    return apiRequest(`/v1/logs/${encodeURIComponent(date)}?reference_date=${ref}`, {
      method: 'DELETE',
    });
  },

  listLogs(from: string, to: string): Promise<{ logs: DailyLog[] }> {
    return apiRequest(
      `/v1/logs?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    );
  },

  listCycles(): Promise<{ cycles: Cycle[] }> {
    return apiRequest('/v1/cycles');
  },

  setCycleExcluded(
    cycleId: string,
    isExcluded: boolean,
  ): Promise<{ cycle: Cycle; prediction: Prediction }> {
    return apiRequest(`/v1/cycles/${encodeURIComponent(cycleId)}`, {
      method: 'PATCH',
      body: { is_excluded: isExcluded },
    });
  },

  getInsights(lookbackCycles = 12): Promise<SymptomInsights> {
    return apiRequest(`/v1/insights?lookback_cycles=${lookbackCycles}`);
  },

  getProfile(): Promise<{ profile: Profile }> {
    return apiRequest('/v1/profile');
  },

  updateProfile(patch: Partial<Omit<Profile, 'user_id'>>): Promise<{
    profile: Profile;
    prediction: Prediction;
  }> {
    return apiRequest('/v1/profile', {
      method: 'PATCH',
      body: patch,
    });
  },

  registerPushToken(input: {
    token: string;
    platform: 'ios' | 'android' | 'web';
    reminder_days_before: number;
    custom_message?: string | null;
  }): Promise<{ push_token: PushToken }> {
    return apiRequest('/v1/push-tokens', {
      method: 'POST',
      body: input,
    });
  },

  exportData(format: 'json' | 'csv'): Promise<string> {
    return apiRequest<string>(`/v1/export?format=${format}`, {
      responseType: 'text',
    });
  },

  deleteAccount(): Promise<{ deleted: boolean; message: string }> {
    return apiRequest('/v1/account', {
      method: 'DELETE',
      body: { confirm: 'DELETE_MY_ACCOUNT' },
    });
  },

  listUnreadMessages(): Promise<{ messages: GiftMessage[] }> {
    return apiRequest('/v1/messages/unread');
  },

  markMessageRead(id: string): Promise<{ read: boolean }> {
    return apiRequest(`/v1/messages/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    });
  },

  sendComfortRequest(request_type: string, label: string): Promise<{ comfort: { id: string } }> {
    return apiRequest('/v1/comfort', {
      method: 'POST',
      body: { request_type, label },
    });
  },

  async uploadAvatar(
    localUri: string,
    mimeType = 'image/jpeg',
    base64Data?: string | null,
  ): Promise<string> {
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id;
    if (!userId) {
      throw new ApiClientError('Not authenticated. Please sign in again.', 401);
    }

    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
    const path = `${userId}/avatar.${ext}`;

    let body: Blob | Uint8Array;
    if (base64Data && base64Data.length > 0) {
      // Pure RFC 4648 base64 -> Uint8Array (avoids RN FormData & fetch().arrayBuffer() bugs)
      const cleaned = base64Data.replace(/[^A-Za-z0-9+/=]/g, '');
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      const pad = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
      const out = new Uint8Array((cleaned.length * 3) / 4 - pad);
      let p = 0;
      for (let i = 0; i < cleaned.length; i += 4) {
        const a = chars.indexOf(cleaned[i] ?? 'A');
        const b = chars.indexOf(cleaned[i + 1] ?? 'A');
        const c = chars.indexOf(cleaned[i + 2] ?? 'A');
        const d = chars.indexOf(cleaned[i + 3] ?? 'A');
        const n = (a << 18) | (b << 12) | ((c & 63) << 6) | (d & 63);
        out[p++] = (n >> 16) & 255;
        if (p < out.length) out[p++] = (n >> 8) & 255;
        if (p < out.length) out[p++] = n & 255;
      }
      body = out;
    } else {
      const response = await fetch(localUri);
      body = await response.blob();
    }

    const { error } = await supabase.storage.from('avatars').upload(path, body, {
      contentType: mimeType,
      upsert: true,
    });
    if (error) throw new ApiClientError(error.message, 500);

    const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
    return `${urlData.publicUrl}?v=${Date.now()}`;
  },

  async getAppVersion(): Promise<AppReleaseInfo | null> {
    if (Platform.OS === 'web') return null;
    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    const res = await fetch(`${API_BASE_URL}/v1/app-version?platform=${platform}`);
    if (!res.ok) return null;
    const json = (await res.json()) as { release?: AppReleaseInfo | null };
    return json.release ?? null;
  },
};
