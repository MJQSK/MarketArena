/* MarketArena Client Configuration
   - Local development (localhost / 127.0.0.1) talks to the local Node.js server ('').
   - Production (GitHub Pages & direct VPS URL) connects automatically to the live
     Hong Kong 24/7 multiplayer backend with automatic HTTPS. */
const _maIsLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
window.MA_CONFIG = {
  API_BASE: _maIsLocal ? '' : 'https://47-243-153-38.sslip.io',
};
