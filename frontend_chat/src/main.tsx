import React from 'react'
import type { ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './theme.css'
import './styles.css'

// Small app init to ensure a server session/token is provisioned before React mounts.
// This avoids forcing a hard reload when localStorage lacks the session id.
async function ensureSession() {
	try {
		const existing = typeof localStorage !== 'undefined' ? localStorage.getItem('ringmini_session') : null
		if (existing) return
		// request token endpoint; server may respond with { session, token }
		const res = await fetch('/api/public/chat/token')
		if (!res.ok) return
		const jd = await res.json().catch(() => null)
		if (jd?.session) {
			try { localStorage.setItem('ringmini_session', String(jd.session)) } catch {}
		}
	} catch (e) {
		// ignore - we will mount app anyway
	}
}

// Inject Google Fonts (Rubik) for consistent typography and lottie-player script
if (typeof document !== 'undefined') {
	const fontLinkId = 'gf-rubik'
	if (!document.getElementById(fontLinkId)) {
		const l = document.createElement('link')
		l.id = fontLinkId
		l.rel = 'stylesheet'
		l.href = 'https://fonts.googleapis.com/css2?family=Rubik:wght@300;400;500;700;900&display=swap'
		document.head.appendChild(l)
	}

	const scriptId = 'lottie-player-script'
	if (!document.getElementById(scriptId)) {
		const s = document.createElement('script')
		s.id = scriptId
		s.src = 'https://unpkg.com/@lottiefiles/lottie-player@latest/dist/lottie-player.js'
		s.async = true
		document.head.appendChild(s)
	}
}

;(async () => {
	await ensureSession()
	if (typeof document !== 'undefined' && document.readyState === 'loading') {
		await new Promise<void>(resolve => document.addEventListener('DOMContentLoaded', () => resolve(), { once: true }))
	}
	const mountEl = typeof document !== 'undefined' ? document.getElementById('root') : null
	if (!mountEl) {
		// fail gracefully if root not present
		// eslint-disable-next-line no-console
		console.error('Could not find #root element to mount React app')
		return
	}
	const root = createRoot(mountEl as Element)
	// render: suppress a known type-mismatch between installed `@types/react` and editor resolution
	// @ts-expect-error Type mismatch between react/react-dom types (safe to ignore)
	root.render(React.createElement(App) as unknown as ReactElement)
})()
