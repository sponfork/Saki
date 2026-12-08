import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router'
import App from './App.tsx'
import { HeroIndex } from './pages/HeroIndex.tsx'
import { HeroPage } from './pages/HeroPage.tsx'
import { NotFound } from './pages/NotFound.tsx'
import { ScrollToTop } from './components/ScrollToTop.tsx'
import './styles.css'

// The router picks a page from the URL without reloading: / is the draft board,
// /heroes lists heroes, /hero/<slug> is one hero's page.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/heroes" element={<HeroIndex />} />
        <Route path="/hero/:slug" element={<HeroPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
