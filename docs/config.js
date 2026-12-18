/* MarketArena Client Configuration
   - GitHub Pages static mirror (mjqsk.github.io) connects automatically to the live
     Hong Kong 24/7 multiplayer backend with automatic HTTPS.
   - Local development and any self-hosted server talk to their own same-origin API (''). */
const _maIsGhPages = window.location.hostname === 'mjqsk.github.io';
window.MA_CONFIG = {
  API_BASE: _maIsGhPages ? 'https://47-243-153-38.sslip.io' : '',
};
