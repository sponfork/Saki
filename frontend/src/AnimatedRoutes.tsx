import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Route, Routes, useLocation } from 'react-router'
import App from './App.tsx'
import { Home } from './pages/Home.tsx'
import { HeroIndex } from './pages/HeroIndex.tsx'
import { HeroPage } from './pages/HeroPage.tsx'
import { NotFound } from './pages/NotFound.tsx'

/**
 * The router picks a page from the URL without reloading: / is the homepage, /draft is the
 * draft board, /heroes lists heroes, /hero/<slug> is one hero's page. AnimatePresence lets the old
 * page fade out before the new one rises in. The key is the first path segment, so moving
 * between two hero pages doesn't replay the transition (that page animates its own data).
 */
export function AnimatedRoutes() {
  const location = useLocation()
  const section = location.pathname.split('/')[1] || 'home'
  return (
    <AnimatePresence mode="wait" initial={false}>
      <m.div
        key={section}
        // Opacity only: a transform here would make the phone's fixed bottom bar move with the page.
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: 0.2, ease: 'easeOut' } }}
        exit={{ opacity: 0, transition: { duration: 0.12 } }}
      >
        <Routes location={location}>
          <Route path="/" element={<Home />} />
          <Route path="/draft" element={<App />} />
          <Route path="/heroes" element={<HeroIndex />} />
          <Route path="/hero/:slug" element={<HeroPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </m.div>
    </AnimatePresence>
  )
}
