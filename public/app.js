(() => {
  "use strict";

  // Start the Telegram Mini App and match its header and background to Hollow Caz.
  const webApp = window.Telegram && window.Telegram.WebApp
    ? window.Telegram.WebApp
    : null;

  if (!webApp) return;

  webApp.ready();
  webApp.expand();

  try {
    webApp.setHeaderColor("#9c431c");
    webApp.setBackgroundColor("#9c431c");
  } catch (error) {
    // Appearance methods are not available in every Telegram client.
  }
})();
