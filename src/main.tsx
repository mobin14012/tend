import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource-variable/sora'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import './index.css'
import App from './App'

const cachedTheme = localStorage.getItem('tend:resolved-theme')
if (cachedTheme === 'light' || cachedTheme === 'dark') {
  document.documentElement.dataset.theme = cachedTheme
  document.documentElement.style.colorScheme = cachedTheme
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
