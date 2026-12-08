import { createApp } from 'vue'
import App from './App.vue'
import { i18n } from './i18n'
import './assets/styles.css'
import { bootstrapApp } from './bootstrap'

const start = async () => {
  try {
    await bootstrapApp()
  } catch (err) {
    console.error('应用初始化失败，直接挂载主界面', err)
  }
  createApp(App).use(i18n).mount('#app')
}

void start()
