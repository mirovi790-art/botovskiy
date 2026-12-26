(() => {
  "use strict";

  // Minimal Telegram Mini App setup.
  // Game logic, balance updates and navigation will be added later.
  const webApp = window.Telegram && window.Telegram.WebApp
    ? window.Telegram.WebApp
    : null;

  if (!webApp) return;

  webApp.ready();
  webApp.expand();

  try {
    webApp.setHeaderColor("#fff1d2");
    webApp.setBackgroundColor("#fff1d2");
  } catch (error) {
    // Appearance methods are not available in every Telegram client.
  }
})();
