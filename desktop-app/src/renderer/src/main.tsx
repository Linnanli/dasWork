import './assets/styles/globals.css'
import 'katex/dist/katex.min.css'
import 'streamdown/styles.css'

import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { EnterpriseEntry } from './enterprise/EnterpriseEntry'
import { watchSystemTheme } from './lib/systemTheme'

const App = lazy(() => import('./App'))

const desktopPlatform = window.desktopApp.environment.platform
document.documentElement.dataset.desktopPlatform = desktopPlatform ?? 'unknown'
if (desktopPlatform === 'darwin') {
  document.documentElement.dataset.nativeBackdrop = 'true'
}

watchSystemTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EnterpriseEntry>
      <Suspense fallback={<div role="status">正在打开应用…</div>}>
        <App />
      </Suspense>
    </EnterpriseEntry>
  </StrictMode>
)
