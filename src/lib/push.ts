export function iosNeedsHomeScreen() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (!ios) return false
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  return !standalone
}

export function pushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (!pushSupported()) return 'unsupported'
  return Notification.permission
}

function decodeBase64(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index)
  return bytes
}

async function registration() {
  await navigator.serviceWorker.register('/sw.js')
  return navigator.serviceWorker.ready
}

export async function currentPushSubscription(): Promise<PushSubscriptionJSON | null> {
  if (!pushSupported()) return null
  const ready = await navigator.serviceWorker.getRegistration('/')
  if (!ready) return null
  const subscription = await ready.pushManager.getSubscription()
  return subscription ? subscription.toJSON() : null
}

export async function subscribeToPush(publicKey: string): Promise<PushSubscriptionJSON> {
  if (!pushSupported()) throw new Error('This browser does not support push notifications.')
  // Keep the permission request directly in the click gesture; Safari is
  // stricter than Chrome about prompts that happen after an await.
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notifications are blocked in this browser.')
  const ready = await registration()
  const existing = await ready.pushManager.getSubscription()
  const applicationServerKey = decodeBase64(publicKey)
  if (existing) {
    const currentKey = existing.options.applicationServerKey
      ? new Uint8Array(existing.options.applicationServerKey)
      : null
    const matches =
      currentKey &&
      currentKey.length === applicationServerKey.length &&
      currentKey.every((byte, index) => byte === applicationServerKey[index])
    if (matches) return existing.toJSON()
    await existing.unsubscribe()
  }
  const subscription = await ready.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  })
  return subscription.toJSON()
}

export async function unsubscribeFromPush() {
  if (!pushSupported()) return null
  const ready = await navigator.serviceWorker.getRegistration('/')
  const subscription = await ready?.pushManager.getSubscription()
  const endpoint = subscription?.endpoint ?? null
  if (subscription) await subscription.unsubscribe()
  return endpoint
}
