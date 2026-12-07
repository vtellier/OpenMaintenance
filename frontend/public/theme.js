// Sets data-theme on <html> before the first paint, so there is no flash.
// It is an external file, loaded without defer or async in <head>, so the page
// needs no inline script (doc/server.md, "Security headers"). The key and the
// rule match src/theme.ts.
(function () {
  var t = localStorage.getItem('openmaintenance:theme')
  if (!t || t === 'auto') {
    t = window.matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'
  }
  document.documentElement.setAttribute('data-theme', t)
})()
