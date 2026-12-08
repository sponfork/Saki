import { LazyMotion, MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { AnimatedRoutes } from './AnimatedRoutes.tsx'
import { ScrollToTop } from './components/ScrollToTop.tsx'
import './styles.css'

// MotionConfig reducedMotion="user": if the visitor's system asks for less motion,
// Motion turns movement (x, y, scale, layout) into instant changes everywhere.
// LazyMotion: components use the tiny `m.*` elements; the animation engine itself downloads
// as a separate file right after the page shows (smaller first load). `strict` stops anyone
// accidentally importing the full `motion.*` components, which would undo the saving.
const loadFeatures = () => import('./motionFeatures').then((mod) => mod.default)
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">
        <BrowserRouter>
          <ScrollToTop />
          <AnimatedRoutes />
        </BrowserRouter>
      </MotionConfig>
    </LazyMotion>
  </StrictMode>,
)
