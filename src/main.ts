import { createApp } from 'vue'
import App from './App.vue'
import { i18n } from './i18n'
import './assets/styles.css'
import { bootstrapApp } from './bootstrap'

const RETRY_DELAY_MS = 500

const start = async () => {
  let ready = false
  while (!ready) {
    try {
      await bootstrapApp()
      ready = true
    } catch (err) {
      await new Promise((resolve) => window.setTimeout(resolve, RETRY_DELAY_MS))
    }
  }
  createApp(App).use(i18n).mount('#app')
}

void start()
