// ============================================================
// 远程对局浏览器通知
//   - 仅在窗口失焦 / 页面切到后台时弹出，避免打扰正在对局的玩家
//   - 权限需要在用户手势中申请（建房 / 加入房间时调用 requestNotificationPermission）
//   - 浏览器不支持或用户拒绝时静默跳过，不影响对局流程
// ============================================================
import { i18n } from '../i18n'
import type { MessageKey } from '../data/i18n'

export type RemoteNotificationKind =
  | 'connected'
  | 'opponent-left'
  | 'undo-request'
  | 'draw-offer'
  | 'rematch-request'
  | 'opponent-resigned'
  | 'low-time'

interface NotificationCopy {
  title: MessageKey
  body: MessageKey
  /** 相同 tag 的通知会互相替换，避免同一事件堆积多条 */
  tag: string
  /** 需要玩家处理的事件：通知常驻（不自动消失）直到点击或回到页面 */
  urgent: boolean
}

const NOTIFICATION_COPY: Record<RemoteNotificationKind, NotificationCopy> = {
  connected: {
    title: 'remote.notifyConnectedTitle',
    body: 'remote.notifyConnectedBody',
    tag: 'remote-connected',
    urgent: false,
  },
  'opponent-left': {
    title: 'remote.notifyOpponentLeftTitle',
    body: 'remote.notifyOpponentLeftBody',
    tag: 'remote-opponent-left',
    urgent: true,
  },
  'undo-request': {
    title: 'remote.notifyUndoRequestTitle',
    body: 'remote.notifyRequestBody',
    tag: 'remote-undo-request',
    urgent: true,
  },
  'draw-offer': {
    title: 'remote.notifyDrawOfferTitle',
    body: 'remote.notifyRequestBody',
    tag: 'remote-draw-offer',
    urgent: true,
  },
  'rematch-request': {
    title: 'remote.notifyRematchRequestTitle',
    body: 'remote.notifyRequestBody',
    tag: 'remote-rematch-request',
    urgent: true,
  },
  'opponent-resigned': {
    title: 'remote.notifyOpponentResignedTitle',
    body: 'remote.notifyOpponentResignedBody',
    tag: 'remote-opponent-resigned',
    urgent: true,
  },
  'low-time': {
    title: 'remote.notifyLowTimeTitle',
    body: 'remote.notifyLowTimeBody',
    tag: 'remote-low-time',
    urgent: true,
  },
}

/** lib.dom 尚未收录 renotify，这里补充类型 */
type ExtendedNotificationOptions = NotificationOptions & { renotify?: boolean }

const ICON_URL = `${import.meta.env.BASE_URL}notice_icon.png`

/** 当前仍显示的通知；玩家回到页面后统一关闭，避免残留 */
const activeNotifications = new Set<Notification>()
let clearListenersBound = false

const closeAllNotifications = (): void => {
  if (!shouldNotify()) {
    for (const item of activeNotifications) item.close()
    activeNotifications.clear()
  }
}

const bindClearListeners = (): void => {
  if (clearListenersBound) return
  clearListenersBound = true
  window.addEventListener('focus', closeAllNotifications)
  document.addEventListener('visibilitychange', closeAllNotifications)
}

const translate = (key: MessageKey): string => String(i18n.global.t(key))

const isNotificationSupported = (): boolean =>
  typeof window !== 'undefined' && 'Notification' in window

/** 窗口失焦或页面不可见时才需要提醒 */
const shouldNotify = (): boolean =>
  typeof document !== 'undefined' && (document.hidden || !document.hasFocus())

/**
 * 申请浏览器通知权限。
 * 必须在用户手势（例如点击「创建房间」/「加入房间」）中调用，否则会被浏览器拒绝。
 * 用户已授权或已明确拒绝时直接返回。
 */
export const requestNotificationPermission = (): void => {
  if (!isNotificationSupported() || Notification.permission !== 'default') return

  try {
    const result = Notification.requestPermission()
    if (result && typeof result.then === 'function') {
      void result.catch(() => {
        // 用户拒绝或浏览器不支持 Promise 版本时忽略
      })
    }
  } catch {
    // 非安全上下文等场景下会抛错，静默忽略
  }
}

/** 远程对局事件通知：仅在窗口失焦时弹出 */
export const notifyRemote = (kind: RemoteNotificationKind): void => {
  if (!isNotificationSupported() || !shouldNotify()) return
  if (Notification.permission !== 'granted') return

  const { title, body, tag, urgent } = NOTIFICATION_COPY[kind]

  try {
    const options: ExtendedNotificationOptions = {
      body: translate(body),
      tag,
      icon: ICON_URL,
      // 同 tag 再次触发时仍然重新弹出并提示，而不是静默替换
      renotify: true,
      // 需要处理的请求常驻在系统通知区（如右下角），直到点击或回到页面
      requireInteraction: urgent,
    }
    const notification = new Notification(translate(title), options)
    activeNotifications.add(notification)
    bindClearListeners()
    notification.onclose = () => activeNotifications.delete(notification)
    notification.onclick = () => {
      window.focus()
      notification.close()
    }
  } catch {
    // 部分平台（如移动端）不允许直接使用 Notification 构造器，静默失败
  }
}
