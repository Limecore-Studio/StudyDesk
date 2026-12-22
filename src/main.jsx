import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { i18nReady } from './i18n'
import './index.css'
import App from './App.jsx'
import { ConfirmProvider } from './lib/ConfirmDialog.jsx'
import { initWebAnalytics } from './lib/webAnalytics.js'
import { supabase } from './lib/supabase.js'
import { watchForRecovery } from './lib/passwordRecovery.js'
import ErrorBoundary from './features/errors/ErrorBoundary.jsx'
import { notePolicyBaseline } from './lib/policyNotice.js'
import { installGlobalErrorHandlers } from './lib/errorReports.js'
import { installStaleChunkReload } from './lib/staleChunkReload.js'

// No-op unless this bundle was built by Vercel — see webAnalytics.js.
// v1.24 polish kit: a gallery of the shared pieces at #kit, in dev builds only.
// import.meta.env.DEV is false in a production build, so this and the gallery
// chunk drop out of it entirely.
const KitGallery = import.meta.env.DEV && location.hash === '#kit' ? lazy(() => import('./dev/KitGallery.jsx')) : null

initWebAnalytics()

// #52 — before render, not in an effect. On web, supabase-js reads the
// recovery token out of the URL while the client is being constructed, so
// PASSWORD_RECOVERY can be emitted before React mounts; a listener added later
// misses it and the user lands in the app with the password they came to
// change. See lib/passwordRecovery.js.
watchForRecovery(supabase)

// v1.16 (limecore#16) — errors outside render (handlers, timers, promises),
// reported only while the Settings switch is on; see lib/errorReports.js.
installGlobalErrorHandlers()
// Before onboarding can run: a fresh install starts on the current policy.
notePolicyBaseline()
// Web only: a tab older than the current deploy reloads instead of failing to
// load a view or language chunk (limecore#13).
installStaleChunkReload()
// Desktop only: the tray and the browser sign-in page speak the app's language.
if (window.studydeskDesktop) void import('./lib/desktopLabels.js').then((m) => m.sendDesktopLabels(), () => {})

// v1.17 (limecore#18): the active language is its own chunk now. Render once it
// has loaded, so the first paint is not English for a frame.
void i18nReady.then(() => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      {/* Outermost, so a throw anywhere below lands on the recovery screen
          instead of a blank page (limecore#16). */}
      <ErrorBoundary>
        {/* Outside <App> so any view can call useConfirm(), including the auth
            gate that renders before the app shell. */}
        <ConfirmProvider>
          {KitGallery ? <Suspense fallback={null}><KitGallery /></Suspense> : <App />}
        </ConfirmProvider>
      </ErrorBoundary>
    </StrictMode>,
  )
})
