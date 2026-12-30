(function () {
  var key = 'kdcut.theme'
  var stored = null
  try {
    stored = localStorage.getItem(key)
  } catch {
    stored = null
  }
  var choice =
    stored === 'light' || stored === 'dark' || stored === 'contrast' || stored === 'system'
      ? stored
      : 'system'
  var theme = choice
  if (choice === 'system') {
    var contrast = false
    var light = false
    try {
      contrast = window.matchMedia('(prefers-contrast: more)').matches
      light = window.matchMedia('(prefers-color-scheme: light)').matches
    } catch {
      contrast = false
      light = false
    }
    theme = contrast ? 'contrast' : light ? 'light' : 'dark'
  }
  document.documentElement.setAttribute('data-theme', theme)
  document.documentElement.style.colorScheme = theme === 'light' ? 'light' : 'dark'
})()
