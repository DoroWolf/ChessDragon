import AIWorker from './workers/ai-worker?worker'

/** 字体加载的最长等待时间 */
const FONT_READY_TIMEOUT_MS = 5000
/** 引擎就绪的最长等待时间 */
const ENGINE_READY_TIMEOUT_MS = 8000

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(undefined), timeoutMs)
    promise
      .then((value) => {
        window.clearTimeout(timer)
        resolve(value)
      })
      .catch(() => {
        window.clearTimeout(timer)
        resolve(undefined)
      })
  })
}

async function waitForFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return

  await withTimeout(
    document.fonts.load('16px "Unifont"').then(() => document.fonts.ready),
    FONT_READY_TIMEOUT_MS,
  )
}

function warmUpEngine(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    let worker: Worker | null = null

    const finish = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      worker?.terminate()
      worker = null
      resolve()
    }

    const timer = window.setTimeout(finish, ENGINE_READY_TIMEOUT_MS)

    try {
      worker = new AIWorker()
    } catch (err) {
      console.warn('AI 引擎预热失败：无法创建 Worker', err)
      finish()
      return
    }

    worker.onmessage = (event: MessageEvent<string>) => {
      if (event.data === 'readyok') {
        finish()
      }
    }
    worker.onerror = (event) => {
      console.warn('AI 引擎预热失败：Worker 报错', event)
      finish()
    }
    worker.onmessageerror = () => {
      finish()
    }

    try {
      worker.postMessage('uci')
      worker.postMessage('isready')
    } catch (err) {
      console.warn('AI 引擎预热失败：无法发送 UCI 命令', err)
      finish()
    }
  })
}

/** 准备好主界面所需的字体与引擎；并行等待，失败或超时都不会阻塞启动 */
export async function bootstrapApp(): Promise<void> {
  await Promise.all([waitForFonts(), warmUpEngine()])
}
