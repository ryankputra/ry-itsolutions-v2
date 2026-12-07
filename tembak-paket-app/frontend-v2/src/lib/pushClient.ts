"use client";

/**
 * Robust Web Push Client for Browser / Mobile Devices
 * Handles explicit Service Worker registration, VAPID subscription, auto-sync, and test pushes.
 */

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Bandingkan Application Server Key milik subscription lama dengan kunci VAPID server.
 * Kalau kunci server sudah berganti, subscription lama TIDAK akan pernah bisa dikirimi push
 * (server push menolak dengan "Received unexpected response code"), jadi harus dibuat ulang.
 */
function subscriptionMatchesKey(sub: PushSubscription | null, publicKey: string): boolean {
  if (!sub) return false;
  try {
    const current = (sub.options as any)?.applicationServerKey;
    if (!current) return false;
    const a = new Uint8Array(current as ArrayBuffer);
    const b = urlBase64ToUint8Array(publicKey);
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Ambil subscription yang valid untuk kunci VAPID aktif.
 * Subscription dengan kunci lama dibuang lalu didaftarkan ulang, agar error push hilang sendiri.
 */
async function ensureSubscription(
  reg: ServiceWorkerRegistration,
  publicKey: string
): Promise<PushSubscription> {
  let sub = await reg.pushManager.getSubscription();
  if (sub && !subscriptionMatchesKey(sub, publicKey)) {
    try {
      await sub.unsubscribe();
      console.warn('[PushClient] Subscription lama memakai VAPID key berbeda, didaftarkan ulang.');
    } catch (e) {}
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey)
    });
  }
  return sub;
}

async function postSubscription(sub: PushSubscription): Promise<{ ok: boolean; message?: string }> {
  const saveRes = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ subscription: sub })
  });
  const saveData = await saveRes.json().catch(() => null);
  return { ok: !!(saveRes.ok && saveData?.status), message: saveData?.message };
}

export function isPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

/**
 * Explicitly register /sw.js to guarantee the service worker is active and ready.
 */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    await reg.update().catch(() => {});
    const readyReg = await navigator.serviceWorker.ready;
    console.log('Service Worker registered and ready:', readyReg);
    return readyReg;
  } catch (err) {
    console.error('Service Worker registration failed:', err);
    return null;
  }
}

/**
 * Subscribe current device to Web Push Notification
 */
export async function subscribeToPushNotifications(): Promise<{
  success: boolean;
  message: string;
  subscription?: PushSubscription;
}> {
  if (!isPushSupported()) {
    return {
      success: false,
      message: 'Browser perangkat ini belum mendukung Web Push Notifications (misal: iOS memerlukan Add to Home Screen).'
    };
  }

  try {
    if (Notification.permission === 'denied') {
      return {
        success: false,
        message: 'Izin notifikasi diblokir di browser. Ketuk ikon gembok 🔒 di sebelah alamat web browser Anda -> Izin -> Izinkan Notifikasi.'
      };
    }

    // 1. Request user permission
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      return {
        success: false,
        message: perm === 'denied'
          ? 'Izin notifikasi diblokir di browser. Ketuk ikon gembok 🔒 di sebelah alamat web browser Anda -> Izin -> Izinkan Notifikasi.'
          : 'Izin notifikasi belum diberikan. Silakan izinkan notifikasi pada pop-up browser.'
      };
    }

    // 2. Ensure Service Worker is registered and active
    const reg = await registerServiceWorker();
    if (!reg) {
      return {
        success: false,
        message: 'Gagal mengaktifkan Service Worker notifikasi di browser Anda. Muat ulang halaman lalu coba lagi.'
      };
    }

    // 3. Fetch VAPID public key
    const keyRes = await fetch('/api/push/vapid-public-key');
    const keyData = await keyRes.json().catch(() => null);
    if (!keyRes.ok || !keyData?.status || !keyData.publicKey) {
      return {
        success: false,
        message: keyData?.message || 'Kunci VAPID push notifikasi server tidak tersedia.'
      };
    }

    // 4. Get existing or subscribe new (buang subscription dengan kunci VAPID lama)
    const subscription = await ensureSubscription(reg, keyData.publicKey);

    // 5. Send subscription to server
    const saved = await postSubscription(subscription);
    if (saved.ok) {
      return {
        success: true,
        message: 'Notifikasi status bar HP berhasil diaktifkan!',
        subscription
      };
    }
    return {
      success: false,
      message: saved.message || 'Gagal mendaftarkan perangkat ke server.'
    };
  } catch (err: any) {
    console.error('[PushClient] Error subscribing:', err);
    return {
      success: false,
      message: err?.message || 'Terjadi gangguan saat mendaftarkan notifikasi.'
    };
  }
}

/**
 * Automatically sync and register if permission is already granted
 */
export async function autoSyncPushIfGranted(): Promise<boolean> {
  if (typeof window === 'undefined' || !isPushSupported()) return false;
  if (Notification.permission !== 'granted') return false;

  try {
    const reg = await registerServiceWorker();
    if (!reg) return false;

    const keyRes = await fetch('/api/push/vapid-public-key');
    const keyData = await keyRes.json();
    if (!keyData?.status || !keyData.publicKey) return false;

    const subscription = await ensureSubscription(reg, keyData.publicKey);
    const saved = await postSubscription(subscription);
    return saved.ok;
  } catch (err) {
    console.warn('[PushClient] Auto-sync skipped:', err);
    return false;
  }
}

/**
 * Send an instant test push notification to this device
 */
async function sendTestPush(): Promise<{ success: boolean; message: string }> {
  const reg = await registerServiceWorker();
  const sub = reg ? await reg.pushManager.getSubscription() : null;

  const res = await fetch('/api/push/test-me', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ endpoint: sub?.endpoint })
  });
  const data = await res.json().catch(() => null);
  return {
    success: !!(res.ok && data?.status),
    message: data?.message || (res.ok && data?.status ? 'Notifikasi tes terkirim!' : 'Gagal mengirim notifikasi uji coba.')
  };
}

/**
 * Kirim notifikasi uji ke perangkat ini.
 * Kalau gagal karena endpoint lama sudah ditolak layanan push, daftarkan ulang perangkat
 * sekali lalu coba lagi, supaya pengguna tidak terus melihat error yang tidak bisa ia perbaiki.
 */
export async function testPushNotification(): Promise<{ success: boolean; message: string }> {
  try {
    const first = await sendTestPush();
    if (first.success) return first;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return first;

    const keyRes = await fetch('/api/push/vapid-public-key');
    const keyData = await keyRes.json().catch(() => null);
    if (!keyData?.status || !keyData.publicKey) return first;

    const reg = await registerServiceWorker();
    if (!reg) return first;

    const old = await reg.pushManager.getSubscription();
    if (old) await old.unsubscribe().catch(() => {});
    const fresh = await ensureSubscription(reg, keyData.publicKey);
    const saved = await postSubscription(fresh);
    if (!saved.ok) return first;

    return await sendTestPush();
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Gagal menghubungi server untuk uji notifikasi.'
    };
  }
}
