const pages = Boolean(process.env.GITHUB_ACTIONS)

export const previewOrigin = 'http://127.0.0.1:4173'
export const harnessOrigin = 'http://127.0.0.1:4174'
export const appBase = pages ? '/kdcut/' : '/'
export const previewUrl = `${previewOrigin}${appBase}`
export const goldenUrl = `${harnessOrigin}${appBase}golden.html`
export const benchUrl = `${harnessOrigin}${appBase}bench.html`
