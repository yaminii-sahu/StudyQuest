import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { SplashScreen } from '@capacitor/splash-screen';

const TIMER_NOTIFICATION_ID = 7001;

export function isNativeMobile(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function hideNativeSplash(): Promise<void> {
  if (!isNativeMobile()) return;
  try {
    await SplashScreen.hide();
  } catch {
    // ignore if unavailable
  }
}

export async function registerAndroidBackHandler(onBack: () => boolean): Promise<() => void> {
  if (!isNativeMobile()) return () => {};
  try {
    const handle = await CapApp.addListener('backButton', ({ canGoBack }) => {
      const handled = onBack();
      if (handled) return;
      if (canGoBack) {
        window.history.back();
      } else {
        void CapApp.minimizeApp();
      }
    });
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function scheduleTimerEndNotification(endTimeMs: number, title: string, body: string): Promise<void> {
  if (isNativeMobile()) {
    try {
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') {
        const req = await LocalNotifications.requestPermissions();
        if (req.display !== 'granted') return;
      }
      await LocalNotifications.cancel({ notifications: [{ id: TIMER_NOTIFICATION_ID }] });
      await LocalNotifications.schedule({
        notifications: [
          {
            id: TIMER_NOTIFICATION_ID,
            title,
            body,
            schedule: { at: new Date(endTimeMs), allowWhileIdle: true },
          },
        ],
      });
    } catch {
      // ignore notification plugin errors
    }
    return;
  }

  // Request browser/desktop notification permission proactively when timer starts
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {
      // ignore
    }
  }
}

export async function cancelTimerEndNotification(): Promise<void> {
  if (!isNativeMobile()) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: TIMER_NOTIFICATION_ID }] });
  } catch {
    // ignore
  }
}

export function fireForegroundTimerNotification(title: string, body: string): void {
  if (isNativeMobile()) return; // Native OS delivers scheduled LocalNotification even if backgrounded
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification(title, { body, icon: '/icons/studyquest-icon-192.png' });
    } catch {
      // ignore
    }
  }
}
