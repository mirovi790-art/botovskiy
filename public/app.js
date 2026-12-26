(() => {
  "use strict";

  const webApp = window.Telegram && window.Telegram.WebApp
    ? window.Telegram.WebApp
    : null;

  if (webApp) {
    webApp.ready();
    webApp.expand();
    try {
      webApp.setHeaderColor("#9c431c");
      webApp.setBackgroundColor("#9c431c");
    } catch (error) {
      // The visual shell still works in Telegram clients without these methods.
    }
  }

  const numberFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
  const formatNumber = (value) => numberFormat.format(Number(value) || 0);
  const initData = webApp && typeof webApp.initData === "string" ? webApp.initData : "";
  const currentUserId = webApp && webApp.initDataUnsafe && webApp.initDataUnsafe.user
    ? String(webApp.initDataUnsafe.user.id)
    : "";

  const views = Array.from(document.querySelectorAll("[data-view]"));
  const navButtons = Array.from(document.querySelectorAll(".nav-item"));
  const toast = document.getElementById("toast");
  let currentProfile = null;
  let leaderboardData = null;
  let toastTimer = null;

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2400);
  }

  function showView(name) {
    views.forEach((view) => {
      const active = view.dataset.view === name;
      view.hidden = !active;
      view.classList.toggle("is-active", active);
    });
    navButtons.forEach((button) => {
      const active = button.dataset.tab === name;
      button.classList.toggle("is-active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    window.scrollTo({ top: 0, behavior: "smooth" });

    if (name === "Рейтинг" && !leaderboardData) loadLeaderboard();
    if (name === "Профиль" && !currentProfile) loadProfile();
  }

  navButtons.forEach((button) => {
    button.addEventListener("click", () => showView(button.dataset.tab));
  });

  document.querySelectorAll("[data-home-link]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      showView("Главная");
    });
  });

  document.querySelectorAll("[data-game]").forEach((button) => {
    button.addEventListener("click", () => showToast("Игровой режим скоро появится."));
  });

  const bonusButton = document.getElementById("claim-bonus");
  if (bonusButton) {
    bonusButton.addEventListener("click", () => showToast("Система бонусов скоро появится."));
  }

  function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  }

  function getInitials(user) {
    const first = String(user.firstName || "").trim();
    const last = String(user.lastName || "").trim();
    const initials = (first.slice(0, 1) + last.slice(0, 1)).toUpperCase();
    return initials || "HC";
  }

  async function apiGet(endpoint) {
    if (!initData) {
      throw new Error("Откройте Mini App через Telegram, чтобы загрузить данные аккаунта.");
    }
    const response = await fetch(endpoint, {
      method: "GET",
      headers: { "X-Telegram-Init-Data": initData },
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Не удалось загрузить данные.");
    return data;
  }

  function renderProfile(user) {
    currentProfile = user;
    const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || "Игрок Hollow Caz";
    setText("profile-name", fullName);
    setText("profile-username", user.username ? "@" + user.username : "Игрок Hollow Caz");
    setText("profile-id", user.id);
    setText("profile-initials", getInitials(user));
    setText("profile-balance", formatNumber(user.balance));
    setText("stat-games", formatNumber(user.gamesPlayed));
    setText("stat-won", formatNumber(user.totalWon));
    setText("stat-lost", formatNumber(user.totalLost));
    setText("stat-biggest-win", formatNumber(user.biggestWin));
    setText("stat-max-balance", formatNumber(user.maxBalance));
    setText("stat-max-multiplier", formatNumber(user.maxMultiplier) + "×");
    setText("profile-handle", user.username ? "@" + user.username : "Не указан");

    const created = user.createdAt ? new Date(user.createdAt) : null;
    setText("profile-created", created && !Number.isNaN(created.getTime())
      ? created.toLocaleDateString("ru-RU", { month: "short", year: "numeric" })
      : "—");

    const photo = document.getElementById("profile-photo");
    if (photo && user.photoUrl && /^https:\/\//i.test(user.photoUrl)) {
      photo.src = user.photoUrl;
      photo.hidden = false;
      photo.onerror = () => { photo.hidden = true; };
    }

    const mainBalance = document.getElementById("main-balance");
    if (mainBalance) mainBalance.textContent = formatNumber(user.balance);
  }

  function renderLeaderboard(data) {
    leaderboardData = data;
    setText("leaderboard-count", "Игроков в рейтинге: " + formatNumber(data.totalPlayers || 0));
    if (currentProfile) {
      setText("profile-rank", data.currentUserRank ? "#" + data.currentUserRank : "—");
    }

    const list = document.getElementById("leaderboard-list");
    if (!list) return;
    list.replaceChildren();

    if (!Array.isArray(data.players) || data.players.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-card";
      empty.textContent = "Пока нет игроков в рейтинге. Ты можешь стать первым!";
      list.appendChild(empty);
      return;
    }

    data.players.forEach((player, index) => {
      const row = document.createElement("article");
      row.className = "leaderboard-row" + (String(player.id) === currentUserId ? " is-current" : "");

      const rank = document.createElement("span");
      rank.className = "leaderboard-rank" + (index < 3 ? " is-" + ["first", "second", "third"][index] : "");
      rank.textContent = String(index + 1);

      const nameBlock = document.createElement("span");
      nameBlock.className = "leaderboard-player";
      const name = document.createElement("strong");
      name.textContent = player.firstName || "Игрок";
      const handle = document.createElement("small");
      handle.textContent = player.username ? "@" + player.username : (String(player.id) === currentUserId ? "Это ты" : "Участник клуба");
      nameBlock.append(name, handle);

      const balance = document.createElement("span");
      balance.className = "leaderboard-balance";
      const coin = document.createElement("img");
      coin.src = "./assets/hollow-coin.svg";
      coin.alt = "";
      const amount = document.createElement("span");
      amount.textContent = formatNumber(player.balance);
      balance.append(coin, amount);

      row.append(rank, nameBlock, balance);
      list.appendChild(row);
    });
  }

  async function loadProfile() {
    try {
      const data = await apiGet("/api/me");
      renderProfile(data.user);
      const note = document.getElementById("profile-note");
      if (note && Number(data.user.gamesPlayed) === 0) {
        note.textContent = "Счётчики готовы. Победы, проигрыши и рекорды начнут записываться после подключения игровых режимов.";
      }
      if (!leaderboardData) await loadLeaderboard();
    } catch (error) {
      setText("profile-name", "Профиль пока недоступен");
      setText("profile-username", error.message);
      setText("profile-id", currentUserId || "—");
      showToast(error.message);
    }
  }

  async function loadLeaderboard() {
    try {
      const data = await apiGet("/api/leaderboard?limit=50");
      renderLeaderboard(data);
    } catch (error) {
      const list = document.getElementById("leaderboard-list");
      if (list) {
        list.replaceChildren();
        const empty = document.createElement("div");
        empty.className = "empty-card";
        empty.textContent = error.message;
        list.appendChild(empty);
      }
      setText("leaderboard-count", "Рейтинг временно недоступен");
    }
  }

  // Load the account immediately, so the home balance and personal data are ready.
  if (initData) {
    loadProfile();
  } else {
    setText("profile-name", "Открой Hollow Caz в Telegram");
    setText("profile-username", "Данные профиля появятся после авторизации");
    setText("profile-id", "—");
    setText("leaderboard-count", "Открой приложение через Telegram");
  }
})();
