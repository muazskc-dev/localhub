// Applies the saved theme before first paint (no inline script: the CSP forbids it).
try {
  const theme = localStorage.getItem('localhub-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch { /* storage unavailable: follow the system */ }
