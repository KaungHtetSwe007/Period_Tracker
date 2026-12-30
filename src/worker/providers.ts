import type { AppConfig } from '../config/env.js';
import type { PushPlatform } from '../types/domain.js';

export interface PushNotificationPayload {
  token: string;
  platform: PushPlatform;
  title: string;
  body: string;
  data: Record<string, string>;
}

export interface PushDeliveryResult {
  success: boolean;
  providerMessageId?: string;
  error?: string;
}

export interface NotificationProvider {
  send(payload: PushNotificationPayload): Promise<PushDeliveryResult>;
}

/**
 * Local development / dry-run provider that logs sanitized dispatch metadata
 * without printing private tokens or health data.
 */
export class ConsoleNotificationProvider implements NotificationProvider {
  async send(payload: PushNotificationPayload): Promise<PushDeliveryResult> {
    const maskedToken =
      payload.token.length > 8
        ? `${payload.token.slice(0, 4)}...${payload.token.slice(-4)}`
        : '***';
    console.info(
      `[ReminderWorker:console] platform=${payload.platform} token=${maskedToken} title="${payload.title}" body="${payload.body}"`,
    );
    return {
      success: true,
      providerMessageId: `console-${Date.now()}`,
    };
  }
}

/**
 * Firebase Cloud Messaging (HTTP v1 API) provider.
 * Supports iOS (via APNs bridge), Android, and Web Push tokens.
 */
export class FcmHttpV1NotificationProvider implements NotificationProvider {
  constructor(
    private readonly projectId: string,
    private readonly accessToken: string,
  ) {}

  async send(payload: PushNotificationPayload): Promise<PushDeliveryResult> {
    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/messages:send`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token: payload.token,
          notification: {
            title: payload.title,
            body: payload.body,
          },
          data: payload.data,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => 'Unknown FCM error');
      return {
        success: false,
        error: `FCM HTTP ${response.status}: ${errText.slice(0, 200)}`,
      };
    }

    const json = (await response.json()) as { name?: string };
    return {
      success: true,
      providerMessageId: json.name,
    };
  }
}

/**
 * Generic signed HTTP webhook provider (for APNs gateway, OneSignal, Expo Push, etc.).
 */
export class WebhookNotificationProvider implements NotificationProvider {
  constructor(
    private readonly webhookUrl: string,
    private readonly webhookSecret?: string,
  ) {}

  async send(payload: PushNotificationPayload): Promise<PushDeliveryResult> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.webhookSecret) {
      headers.Authorization = `Bearer ${this.webhookSecret}`;
    }

    const response = await fetch(this.webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      return {
        success: false,
        error: `Webhook HTTP ${response.status}`,
      };
    }

    return { success: true };
  }
}

export function createNotificationProvider(config: AppConfig): NotificationProvider {
  if (config.NOTIFICATION_PROVIDER === 'fcm') {
    if (!config.FCM_PROJECT_ID || !config.FCM_ACCESS_TOKEN) {
      throw new Error(
        'FCM_PROJECT_ID and FCM_ACCESS_TOKEN must be set when NOTIFICATION_PROVIDER=fcm',
      );
    }
    return new FcmHttpV1NotificationProvider(config.FCM_PROJECT_ID, config.FCM_ACCESS_TOKEN);
  }

  if (config.NOTIFICATION_PROVIDER === 'webhook') {
    if (!config.NOTIFICATION_WEBHOOK_URL) {
      throw new Error('NOTIFICATION_WEBHOOK_URL must be set when NOTIFICATION_PROVIDER=webhook');
    }
    return new WebhookNotificationProvider(
      config.NOTIFICATION_WEBHOOK_URL,
      config.NOTIFICATION_WEBHOOK_SECRET,
    );
  }

  return new ConsoleNotificationProvider();
}
