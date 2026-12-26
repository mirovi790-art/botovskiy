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
    webApp.setHeaderColor("#fff3d9");
    webApp.setBackgroundColor("#fff3d9");
  } catch (error) {
    // Appearance methods are not available in every Telegram client.
  }
})();
