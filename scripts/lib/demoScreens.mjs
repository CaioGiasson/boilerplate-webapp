/**
 * Telas do `npm run demo:screenshots`. Para incluir uma tela, acrescente uma linha.
 * `as` é a conta da demo que entra antes (`user` ou `admin`); sem ele, a tela abre deslogada.
 */
export const DEMO_SCREENS = [
	{ name: 'home', path: '/' },
	{ name: 'login', path: '/login' },
	{ name: 'register', path: '/register' },
	{ name: 'forgot-password', path: '/forgot-password' },
	{ name: 'terms', path: '/terms' },
	{ name: 'privacy', path: '/privacy' },
	{ name: 'home-user', path: '/', as: 'user' },
	{ name: 'profile', path: '/profile', as: 'user' },
	{ name: 'notifications', path: '/notifications', as: 'user' },
	{ name: 'config', path: '/config', as: 'user' },
	{ name: 'store', path: '/store', as: 'user' },
	{ name: 'admin', path: '/admin', as: 'admin' },
	{ name: 'admin-moderation', path: '/admin?tab=moderation', as: 'admin' },
	{ name: 'admin-purchases', path: '/admin?tab=purchases', as: 'admin' },
	{ name: 'ds-components', path: '/ds-components' },
]

export const DEMO_VIEWPORTS = {
	desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
	mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}

export const DEMO_THEMES = ['light', 'dark']
