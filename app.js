(() => {
  "use strict";

  const webApp = window.Telegram && window.Telegram.WebApp
    ? window.Telegram.WebApp
    : null;

  if (webApp) {
    webApp.ready();
    webApp.expand();

    try {
      webApp.setHeaderColor("#fff3d9");
      webApp.setBackgroundColor("#fff3d9");
    } catch (error) {
      // Older Telegram clients may not support these appearance methods.
    }
  }

  const balanceNodes = [
    document.getElementById("top-balance"),
    document.getElementById("main-balance")
  ];
  const bonusButton = document.getElementById("claim-bonus");
  const toast = document.getElementById("toast");

  let balance = 1250;
  let toastTimer = null;
  let bonusClaimed = false;

  function formatNumber(value) {
    return new Intl.NumberFormat("ru-RU").format(value);
  }

  function renderBalance() {
    balanceNodes.forEach((node) => {
      if (node) node.textContent = formatNumber(balance);
    });
  }

  function showToast(message) {
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("is-visible");

    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("is-visible");
    }, 2400);
  }

  document.querySelectorAll("[data-game]").forEach((button) => {
    button.addEventListener("click", () => {
      const gameName = button.getAttribute("data-game") || "Игра";
      showToast(gameName + " — скоро появится!");
    });
  });

  if (bonusButton) {
    bonusButton.addEventListener("click", () => {
      if (bonusClaimed) {
        showToast("Ты уже забрал сегодняшний бонус!");
        return;
      }

      bonusClaimed = true;
      balance += 100;
      renderBalance();

      bonusButton.textContent = "Получено ✓";
      bonusButton.disabled = true;
      bonusButton.setAttribute("aria-label", "Ежедневный бонус уже получен");
      showToast("Подарок получен: +100 виртуальных монет!");
    });
  }

  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const tabName = button.getAttribute("data-tab") || "";

      if (tabName === "Главная") {
        document.querySelectorAll("[data-tab]").forEach((item) => {
          item.classList.toggle("is-active", item === button);
          if (item === button) {
            item.setAttribute("aria-current", "page");
          } else {
            item.removeAttribute("aria-current");
          }
        });
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      showToast("Раздел «" + tabName + "» добавим следующим этапом.");
    });
  });

  renderBalance();
})();