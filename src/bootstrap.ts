import AIWorker from './workers/ai-worker?worker'

/** 字体尚未就绪时的重试间隔 */
const FONT_RETRY_DELAY_MS = 200
/** 引擎预热失败时的重试间隔 */
const ENGINE_RETRY_DELAY_MS = 300

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function loadUnifontOnce(): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts) return true

  try {
    const faces = await document.fonts.load('16px "Unifont"')
    if (faces.length === 0) return false
    await document.fonts.ready
    return faces.every((face) => face.status === 'loaded')
  } catch {
    return false
  }
}

async function waitForFonts(): Promise<void> {
  while (!(await loadUnifontOnce())) {
    await delay(FONT_RETRY_DELAY_MS)
  }
}

/** 预热一次引擎：收到 readyok 才算成功，否则 reject 由外层重试 */
function warmUpEngineOnce(): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false
    let worker: Worker | null = null

    const cleanup = () => {
      worker?.terminate()
      worker = null
    }

    const succeed = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve()
    }

    const fail = (reason: string, err?: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err === undefined ? new Error(reason) : new Error(`${reason}: ${String(err)}`))
    }

    try {
      worker = new AIWorker()
    } catch (err) {
      fail('AI 引擎预热失败：无法创建 Worker', err)
      return
    }

    worker.onmessage = (event: MessageEvent<string>) => {
      if (event.data === 'readyok') succeed()
    }
    worker.onerror = (event) => {
      fail('AI 引擎预热失败：Worker 报错', event.message)
    }
    worker.onmessageerror = () => {
      fail('AI 引擎预热失败：Worker 消息无法反序列化')
    }

    try {
      worker.postMessage('uci')
      worker.postMessage('isready')
    } catch (err) {
      fail('AI 引擎预热失败：无法发送 UCI 命令', err)
    }
  })
}

async function waitForEngine(): Promise<void> {
  let ready = false
  while (!ready) {
    try {
      await warmUpEngineOnce()
      ready = true
    } catch (err) {
      console.warn('AI 引擎尚未就绪，稍后重试', err)
      await delay(ENGINE_RETRY_DELAY_MS)
    }
  }
}

export async function bootstrapApp(): Promise<void> {
  await Promise.all([waitForFonts(), waitForEngine()])
}
