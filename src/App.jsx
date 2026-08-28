import { Suspense } from 'react'
import Starfield from './components/Starfield.jsx'
import Earth from './components/Earth.jsx'
import Clock from './components/Clock.jsx'
import SunInfo from './components/SunInfo.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import './App.css'

function GlobeFallback() {
  return <div className="globe-fallback">Loading Earth…</div>
}

export default function App() {
  return (
    <div className="app">
      <div className="space-bg" aria-hidden="true" />
      <Starfield />
      <Clock />
      <main className="stage">
        <ErrorBoundary fallback={<div className="globe-fallback">Earth unavailable</div>}>
          <Suspense fallback={<GlobeFallback />}>
            <Earth />
          </Suspense>
        </ErrorBoundary>
      </main>
      <SunInfo />
    </div>
  )
}
