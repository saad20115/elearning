// Push notifications through Firebase Cloud Messaging (APNs on iPhone).
// The service-account file stays on the server and out of git (see .gitignore).
import { readFile } from 'node:fs/promises';
import { cert, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import type { Pusher } from './reminders.ts';

const GONE = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

export class FcmPusher implements Pusher {
  private readonly messaging: Messaging;

  private constructor(messaging: Messaging) {
    this.messaging = messaging;
  }

  static async fromFile(path: string): Promise<FcmPusher> {
    const account = JSON.parse(await readFile(path, 'utf8')) as ServiceAccount;
    const app = initializeApp({ credential: cert(account) }, 'elearning');
    return new FcmPusher(getMessaging(app));
  }

  async send(token: string, title: string, body: string): Promise<boolean> {
    try {
      await this.messaging.send({
        token,
        notification: { title, body },
        apns: { payload: { aps: { sound: 'default' } } },
        android: { priority: 'normal' },
      });
      return true;
    } catch (err) {
      if (GONE.has((err as { code?: string }).code ?? '')) return false;
      throw err;
    }
  }
}
