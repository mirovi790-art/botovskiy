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
    if (name === "Игры") showGamesCatalog();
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
    button.addEventListener("click", () => {
      if (button.dataset.game === "Другие игры") { showView("Игры"); showGamesCatalog(); }
      else showToast("Слоты подключим следующим этапом.");
    });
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
      row.className = "leaderboard-row" + (player.isCurrentUser ? " is-current" : "");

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
        note.textContent = "Статистика обновляется автоматически после каждого игрового раунда.";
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


  // Roulette client: the server decides every outcome and settles virtual coins.
  const wheelOrder = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
  const wheelRed = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
  let wheelMode = "Wheel";
  let wheelBalance = 0;
  let wheelRound = 0;
  let wheelBets = new Map();
  let wheelBusy = false;
  let wheelHistory = [];

  const wheelDisc = document.getElementById("wheel-disc");
  const wheelNumbers = document.getElementById("wheel-numbers");
  const wheelBall = document.getElementById("wheel-ball");
  const wheelSpinButton = document.getElementById("wheel-spin");
  const wheelStakeInput = document.getElementById("wheel-stake");

  function wheelColor(number) {
    return number === 0 ? "green" : wheelRed.has(number) ? "red" : "black";
  }

  function buildWheel() {
    if (!wheelNumbers || !wheelDisc) return;
    const step = 360 / wheelOrder.length;
    wheelNumbers.replaceChildren();
    wheelOrder.forEach((number, index) => {
      const pocket = document.createElement("span");
      pocket.className = "wheel-pocket";
      pocket.textContent = String(number);
      const angle = (index + 0.5) * step - 90;
      const radius = 39;
      const radians = angle * Math.PI / 180;
      pocket.style.left = (50 + Math.cos(radians) * radius) + "%";
      pocket.style.top = (50 + Math.sin(radians) * radius) + "%";
      pocket.style.transform = "translate(-50%,-50%)";
      pocket.classList.add(wheelColor(number));
      pocket.style.transform = "translate(-50%,-50%) rotate(" + (angle + 90) + "deg)";
      wheelNumbers.appendChild(pocket);
    });
    const segments = wheelOrder.map((number, index) => {
      const color = number === 0 ? "#176d4c" : wheelRed.has(number) ? "#b3313c" : "#28252b";
      const start = index * step;
      const end = (index + 1) * step;
      const seam = Math.min(0.55, step * 0.07);
      return "rgba(255,224,153,.95) " + start + "deg " + (start + seam) + "deg, " +
        color + " " + (start + seam) + "deg " + (end - seam) + "deg";
    });
    wheelDisc.style.background = "conic-gradient(" + segments.join(",") + ")";
    const grid = document.getElementById("wheel-number-grid");
    if (grid) {
      grid.replaceChildren();
      for (let n = 1; n <= 36; n++) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "wheel-number " + wheelColor(n);
        button.textContent = String(n);
        button.dataset.betType = "number";
        button.dataset.betValue = String(n);
        grid.appendChild(button);
      }
      const zero = document.createElement("button");
      zero.type = "button";
      zero.className = "wheel-number green zero";
      zero.textContent = "0";
      zero.dataset.betType = "number";
      zero.dataset.betValue = "0";
      grid.prepend(zero);
    }
  }

  function wheelKey(type, value) { return type + ":" + value; }

  function renderWheelBets() {
    document.querySelectorAll("[data-bet-type]").forEach((button) => {
      const key = wheelKey(button.dataset.betType, button.dataset.betValue);
      button.classList.toggle("is-selected", wheelBets.has(key));
    });
    const total = Array.from(wheelBets.values()).reduce((sum, amount) => sum + amount, 0);
    const betList=document.getElementById("wheel-my-bets-list");
    const betCount=document.getElementById("wheel-my-bets-count");
    const betTotal=document.getElementById("wheel-my-bets-total");
    if (betList) {
      betList.replaceChildren();
      if (!wheelBets.size) {
        const empty=document.createElement("span");
        empty.textContent="Вы ещё не делали ставок";
        betList.append(empty);
      } else {
        const labels={red:"Красное",black:"Чёрное",even:"Чётное",odd:"Нечётное",low:"1–18",high:"19–36","1":"1–12","2":"13–24","3":"25–36"};
        wheelBets.forEach((amount,key)=>{
          const split=key.indexOf(":");
          const type=key.slice(0,split), value=key.slice(split+1);
          const row=document.createElement("div");
          row.className="wheel-my-bet-row";
          const name=document.createElement("span");
          name.textContent=type==="number"?"Число "+value:(labels[value]||value);
          const stake=document.createElement("strong");
          stake.textContent=formatNumber(amount);
          row.append(name,stake);
          betList.append(row);
        });
      }
    }
    if (betCount) betCount.textContent=wheelBets.size+" выбрано";
    if (betTotal) betTotal.textContent=formatNumber(total)+" монет";
    const selected = document.getElementById("wheel-selected");
    if (selected) {
      selected.textContent = wheelBets.size
        ? "Выбрано полей: " + wheelBets.size
        : "Выбери поля ставки на игровом столе";
    }
    const totalLabel = document.getElementById("wheel-total-stake");
    if (totalLabel) totalLabel.textContent = formatNumber(total) + " монет";
    const balance = document.getElementById("wheel-balance");
    if (balance) balance.textContent = formatNumber(wheelBalance);
    const prompt = document.getElementById("wheel-result");
    if (prompt) prompt.hidden = wheelBets.size > 0 || wheelBusy;
    if (wheelSpinButton) wheelSpinButton.disabled = wheelBusy || wheelBets.size === 0;
    const emptyPrompt = document.getElementById("wheel-result");
    if (emptyPrompt) emptyPrompt.hidden = wheelBets.size > 0 || wheelBusy;
  }

  function renderWheelHistory(items) {
    wheelHistory = Array.isArray(items) ? items : [];
    const root = document.querySelector(".wheel-history-items");
    if (!root) return;
    root.replaceChildren();
    if (!wheelHistory.length) {
      const empty = document.createElement("span");
      empty.className = "wheel-history-empty";
      empty.textContent = "Пока нет раундов";
      root.appendChild(empty);
      return;
    }
    wheelHistory.filter((item) => !item.mode || item.mode === wheelMode).slice(0, 9).forEach((item) => {
      const chip = document.createElement("b");
      chip.className = wheelColor(Number(item.number));
      chip.textContent = String(item.number);
      chip.title = item.mode || "Wheel";
      root.appendChild(chip);
    });
  }

  function renderSpecials(items) {
    const root = document.getElementById("wheel-specials");
    if (!root) return;
    root.replaceChildren();
    if (wheelMode !== "Wheel+" || !Array.isArray(items) || !items.length) {
      if (wheelMode === "Wheel+") {
        for (let index = 0; index < 3; index++) {
          const card = document.createElement("div");
          card.className = "wheel-special-card is-placeholder";
          const number = document.createElement("strong");
          number.className = "wheel-special-number";
          number.textContent = "XX";
          const multiplier = document.createElement("span");
          multiplier.className = "wheel-special-value";
          multiplier.textContent = "× —";
          card.append(number, multiplier);
          root.appendChild(card);
        }
      }
      return;
    }
    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "wheel-special-card";
      const number = document.createElement("strong");
      number.className = "wheel-special-number";
      number.textContent = String(Number(item.number));
      const multiplier = document.createElement("span");
      multiplier.className = "wheel-special-value";
      multiplier.textContent = "×" + Number(item.multiplier);
      card.append(number, multiplier);
      root.appendChild(card);
    });
  }

  function animateSpecials(items) {
    if (wheelMode !== "Wheel+" || !Array.isArray(items) || !items.length) {
      renderSpecials([]);
      return Promise.resolve();
    }
    const root = document.getElementById("wheel-specials");
    if (!root) return Promise.resolve();
    root.replaceChildren();
    const tiers = [50, 100, 150, 300, 500];
    const cards = items.slice(0, 3).map((item, index) => {
      const card = document.createElement("div");
      card.className = "wheel-special-card is-rolling";
      const number = document.createElement("strong");
      number.className = "wheel-special-number";
      number.textContent = "—";
      const multiplier = document.createElement("span");
      multiplier.className = "wheel-special-value";
      multiplier.textContent = "× —";
      card.append(number, multiplier);
      root.appendChild(card);
      return { card, number, multiplier, item, delay: index * 430, lastTick: 0, settled: false };
    });
    root.classList.add("is-revealing");
    const start = performance.now();
    const duration = 2750;
    return new Promise((resolve) => {
      function frame(now) {
        const elapsed = now - start;
        let complete = true;
        cards.forEach((entry) => {
          const local = elapsed - entry.delay;
          if (local < 0) { complete = false; return; }
          const revealAt = 1120;
          if (local >= revealAt) {
            if (!entry.settled) {
              entry.settled = true;
              entry.number.textContent = String(Number(entry.item.number));
              entry.multiplier.textContent = "×" + Number(entry.item.multiplier);
              entry.card.classList.remove("is-rolling");
              entry.card.classList.add("is-revealed");
            }
            return;
          }
          complete = false;
          if (now - entry.lastTick >= 64) {
            entry.lastTick = now;
            entry.number.textContent = String(Math.floor(Math.random() * 37));
            entry.multiplier.textContent = "×" + tiers[Math.floor(Math.random() * tiers.length)];
            entry.card.classList.remove("is-revealed");
            entry.card.classList.add("is-rolling");
          }
        });
        if (complete || elapsed >= duration) {
          cards.forEach((entry) => {
            entry.number.textContent = String(Number(entry.item.number));
            entry.multiplier.textContent = "×" + Number(entry.item.multiplier);
            entry.card.classList.remove("is-rolling");
            entry.card.classList.add("is-revealed");
          });
          root.classList.remove("is-revealing");
          resolve();
          return;
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }

  async function loadWheelState() {
    if (!initData) {
      showToast("Открой Hollow Caz через Telegram, чтобы играть.");
      return;
    }
    try {
      const response = await fetch("/api/wheel/state", {
        headers: { "X-Telegram-Init-Data": initData }, cache: "no-store"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Рулетка временно недоступна.");
      wheelBalance = Number(data.balance) || 0;
      wheelRound = Number(data.round) || 0;
      const round = document.getElementById("wheel-round");
      if (round) round.textContent = String(wheelRound + 1);
      renderWheelBets();
    } catch (error) {
      showToast(error.message);
    }
  }

  function selectWheelMode(mode) {
    wheelMode = mode === "Wheel+" ? "Wheel+" : "Wheel";
    wheelBets.clear();
    const room = document.getElementById("wheel-room");
    if (room) room.dataset.activeMode = wheelMode;
    document.getElementById("wheel-bet-card")?.classList.remove("is-round-locked");
    const title = document.getElementById("wheel-mode-title");
    const description = document.getElementById("wheel-mode-description");
    if (title) title.textContent = wheelMode === "Wheel+" ? "Wheel Plus" : "Wheel";
    if (description) description.textContent = wheelMode === "Wheel+"
      ? "Три особых числа • множители до ×500"
      : "Классическая европейская рулетка • 0–36";
    const grid = document.getElementById("wheel-number-grid");
    const toggle = document.getElementById("wheel-number-toggle");
    if (grid) grid.hidden = true;
    if (toggle) {
      toggle.setAttribute("aria-expanded", "false");
      const count = document.getElementById("wheel-number-toggle-count");
      if (count) count.textContent = "Открыть";
    }
    renderSpecials([]);
    renderWheelBets();
  }

  function showGamesCatalog() {
    const catalog = document.getElementById("games-catalog");
    const room = document.getElementById("wheel-room");
    if (catalog) catalog.hidden = false;
    if (room) room.hidden = true;
    document.body.classList.remove("wheel-screen-active");
  }

  function openWheelRoom(mode) {
    const catalog = document.getElementById("games-catalog");
    const room = document.getElementById("wheel-room");
    if (catalog) catalog.hidden = true;
    if (room) room.hidden = false;
    document.body.classList.add("wheel-screen-active");
    selectWheelMode(mode);
    renderWheelHistory(wheelHistory);
    loadWheelState();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.querySelectorAll("[data-open-wheel]").forEach((card) => {
    card.addEventListener("click", () => openWheelRoom(card.dataset.openWheel));
  });

  document.getElementById("wheel-back")?.addEventListener("click", showGamesCatalog);

  const numberToggle = document.getElementById("wheel-number-toggle");
  numberToggle?.addEventListener("click", () => {
    const grid = document.getElementById("wheel-number-grid");
    if (!grid || wheelBusy) return;
    const expanded = !grid.hidden;
    grid.hidden = expanded;
    numberToggle.setAttribute("aria-expanded", String(!expanded));
    const label = document.getElementById("wheel-number-toggle-count");
    if (label) label.textContent = expanded ? "Открыть" : "Скрыть";
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-bet-type]");
    if (!button || !button.dataset.betType || wheelBusy) return;
    const type = button.dataset.betType;
    const value = button.dataset.betValue;
    const key = wheelKey(type, value);
    if (wheelBets.has(key)) wheelBets.delete(key);
    else wheelBets.set(key, Math.max(1, Math.floor(Number(wheelStakeInput?.value) || 10)));
    renderWheelBets();
    queueSharedBetSync();
  });

  document.querySelectorAll("[data-stake-quick]").forEach((button) => {
    button.addEventListener("click", () => {
      if (wheelBusy || !wheelStakeInput) return;
      const amount = Math.max(1, Math.min(1000000, Number(button.dataset.stakeQuick) || 10));
      wheelStakeInput.value = String(amount);
      document.querySelectorAll("[data-stake-quick]").forEach((item) => item.classList.toggle("is-active", item === button));
      wheelStakeInput.dispatchEvent(new Event("change"));
    });
  });

    wheelStakeInput?.addEventListener("change", () => {
    const amount = Math.max(1, Math.min(1000000, Math.floor(Number(wheelStakeInput.value) || 10)));
    wheelStakeInput.value = String(amount);
    document.querySelectorAll("[data-stake-quick]").forEach((button) => button.classList.toggle("is-active", Number(button.dataset.stakeQuick) === amount));
    wheelBets.forEach((value, key) => wheelBets.set(key, amount));
    renderWheelBets();
    queueSharedBetSync();
  });
  document.getElementById("wheel-stake-double")?.addEventListener("click", () => {
    if (wheelBusy || !wheelStakeInput) return;
    wheelStakeInput.value = String(Math.min(1000000, Math.max(10, (Number(wheelStakeInput.value) || 10) * 2)));
    wheelStakeInput.dispatchEvent(new Event("change"));
  });
  document.getElementById("wheel-stake-half")?.addEventListener("click", () => {
    if (wheelBusy || !wheelStakeInput) return;
    wheelStakeInput.value = String(Math.max(1, Math.floor((Number(wheelStakeInput.value) || 10) / 2)));
    wheelStakeInput.dispatchEvent(new Event("change"));
  });
  document.querySelectorAll("[data-stake-add]").forEach((button) => {
    button.addEventListener("click", () => {
      if (wheelBusy || !wheelStakeInput) return;
      const next = Math.min(1000000, (Number(wheelStakeInput.value) || 0) + Number(button.dataset.stakeAdd || 0));
      wheelStakeInput.value = String(Math.max(1, next));
      wheelStakeInput.dispatchEvent(new Event("change"));
    });
  });

  function animateWheel(result) {
    return new Promise((resolve) => {
      if (!wheelDisc || !wheelBall) {
        resolve();
        return;
      }

      const index = wheelOrder.indexOf(Number(result));
      if (index < 0) {
        resolve();
        return;
      }

      const step = 360 / wheelOrder.length;
      const desiredAngle = ((-(index + 0.5) * step) % 360 + 360) % 360;
      const initialRotation = Number(wheelDisc.dataset.rotation || 0);
      const currentAngle = ((initialRotation % 360) + 360) % 360;
      const alignment = (desiredAngle - currentAngle + 360) % 360;
      const finalRotation = initialRotation + 360 * 7 + alignment;

      const reduceMotion = window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const duration = reduceMotion ? 900 : 6200;
      const startTime = performance.now();
      const ballTurns = 8;
      const ballStartRadius = 43;
      const ballEndRadius = 36;
      const stageRect = wheelDisc.parentElement.getBoundingClientRect();
      const discRect = wheelDisc.getBoundingClientRect();
      const centerX = discRect.left - stageRect.left + discRect.width / 2;
      const centerY = discRect.top - stageRect.top + discRect.height / 2;
      const ballStartPx = discRect.width * ballStartRadius / 100;
      const ballEndPx = discRect.width * ballEndRadius / 100;

      wheelBall.style.left = centerX + "px";
      wheelBall.style.top = centerY + "px";
      wheelDisc.style.willChange = "transform";
      wheelBall.style.willChange = "transform";

      function frame(now) {
        const linear = Math.min(1, Math.max(0, (now - startTime) / duration));
        // One shared easing curve drives both objects, so their deceleration stays in sync.
        const eased = 1 - Math.pow(1 - linear, 3.35);
        const wheelRotation = initialRotation + (finalRotation - initialRotation) * eased;
        const ballAngle = -Math.PI / 2 - (Math.PI * 2 * ballTurns * eased);
        const radiusEase = 1 - Math.pow(1 - eased, 2.2);
        const ballRadius = ballStartPx + (ballEndPx - ballStartPx) * radiusEase;

        wheelDisc.style.transform = "translate(-50%,-50%) rotate(" + wheelRotation + "deg)";
        wheelBall.style.transform = "translate3d(-50%,-50%,0) translate3d(" +
          (Math.cos(ballAngle) * ballRadius) + "px," +
          (Math.sin(ballAngle) * ballRadius) + "px,0)";

        if (linear < 1) {
          requestAnimationFrame(frame);
          return;
        }

        // Snap to exact deterministic resting coordinates only after the animation has arrived.
        wheelDisc.dataset.rotation = String(finalRotation);
        wheelDisc.style.transform = "translate(-50%,-50%) rotate(" + finalRotation + "deg)";
        wheelBall.style.left = centerX + "px";
        wheelBall.style.top = centerY + "px";
        wheelBall.style.transform = "translate3d(-50%,-50%,0) translate3d(0px," + (-ballEndPx) + "px,0)";
        wheelDisc.style.willChange = "auto";
        wheelBall.style.willChange = "auto";
        resolve();
      }

      requestAnimationFrame(frame);
    });
  }

  let sharedPollTimer = null;
  let sharedSyncTimer = null;
  let sharedRequestBusy = false;
  let lastAnimatedSharedId = "";
  let sharedRoundId = "";
  let sharedClosesAt = 0;

  function sharedStatus(title, detail) {
    const box=document.getElementById("wheel-round-status");
    if (!box) return;
    box.replaceChildren();
    const strong=document.createElement("strong");
    strong.textContent=title;
    const span=document.createElement("span");
    span.textContent=detail;
    box.append(strong,span);
  }

  function updateSharedCountdown() {
    const betCard=document.getElementById("wheel-bet-card");
    if (!sharedRoundId || !sharedClosesAt) return;
    const left=Math.max(0,Math.ceil((sharedClosesAt-Date.now())/1000));
    if (left>0) {
      sharedStatus("До закрытия ставок: "+left+" сек.","Общий раунд • ставки всех игроков объединены");
      if (betCard) betCard.classList.remove("is-round-locked");
    } else {
      sharedStatus("Ставки закрыты","Колесо готовится к общему вращению…");
      if (betCard) betCard.classList.add("is-round-locked");
    }
  }

  async function animateSharedResult(data) {
    if (!data || !data.shared || data.shared.status!=="complete") return;
    const shared=data.shared;
    if (lastAnimatedSharedId===shared.id) return;
    lastAnimatedSharedId=shared.id;
    const sharedStart=Number(shared.animationStartAt)||Date.now();
    const waitForStart=Math.max(0,sharedStart-Date.now());
    if (waitForStart) await new Promise((resolve)=>setTimeout(resolve,waitForStart));
    wheelBusy=true;
    const betCard=document.getElementById("wheel-bet-card");
    if (betCard) betCard.classList.add("is-round-locked");
    sharedStatus("Раунд №"+shared.roundNumber,"Общее вращение для всех игроков");
    renderWheelBets();
    if (wheelMode==="Wheel+") await animateSpecials(shared.specials||[]);
    else renderSpecials([]);
    await animateWheel(shared.result);
    // Keep the settled result visible briefly, then clear the previous round's multipliers.
    window.setTimeout(() => {
      if (lastAnimatedSharedId === shared.id) renderSpecials([]);
    }, 2600);
    const mine=shared.myResult;
    wheelBalance=Number(data.balance)||0;
    const colorName=shared.color==="red"?"Красное":shared.color==="black"?"Чёрное":"Зеро";
    const result=document.getElementById("wheel-result");
    if (result) {
      result.querySelector("strong").textContent=String(shared.result);
      result.querySelector("small").textContent=mine
        ? (mine.payout>0?"Твой выигрыш "+formatNumber(mine.payout)+" монет":"Твоя ставка не сыграла")+" • "+colorName
        : "Общий результат • "+colorName;
      result.classList.toggle("has-win",Boolean(mine&&mine.payout>0));
    }
    const pocket=Array.from(wheelNumbers.children).find((item)=>item.textContent===String(shared.result));
    if (pocket) pocket.classList.add("is-winning");
    wheelBets.clear();
    sharedRoundId="";
    sharedClosesAt=0;
    renderWheelHistory(data.history);
    const round=document.getElementById("wheel-round");
    if (round) round.textContent=String(shared.roundNumber);
    if (document.getElementById("main-balance")) document.getElementById("main-balance").textContent=formatNumber(wheelBalance);
    if (currentProfile) {
      currentProfile.balance=wheelBalance;
      setText("profile-balance",formatNumber(wheelBalance));
      apiGet("/api/me").then((profileData)=>renderProfile(profileData.user)).catch(()=>{});
    }
    sharedStatus("Раунд завершён","Выпало "+shared.result+" • следующий раунд начнётся с первой ставки");
    if (betCard) betCard.classList.remove("is-round-locked");
    wheelBusy=false;
    renderWheelBets();
    if (mine) showToast(mine.payout>0?"Твой выигрыш: "+formatNumber(mine.payout)+" монет!":"Раунд завершён. Попробуй ещё раз.");
  }

  async function syncSharedWheel() {
    if (!initData || sharedRequestBusy) return;
    sharedRequestBusy=true;
    try {
      const response=await fetch("/api/wheel/shared",{headers:{"X-Telegram-Init-Data":initData},cache:"no-store"});
      const data=await response.json();
      if (!response.ok) throw new Error(data.error||"Общий раунд недоступен.");
      wheelBalance=Number(data.balance)||0;
      wheelRound=Number(data.round)||0;
      const shared=data.shared;
      if (shared&&shared.status==="open") {
        sharedRoundId=shared.id;
        sharedClosesAt=Number(shared.closesAt)||0;
        if (shared.mode!==wheelMode) {
          sharedStatus("Идёт режим "+shared.mode,"Дождись завершения текущего общего раунда");
          const betCard=document.getElementById("wheel-bet-card");
          if (betCard) betCard.classList.add("is-round-locked");
        } else {
          const own=Array.isArray(shared.myBets)?shared.myBets:[];
          wheelBets=new Map(own.map((bet)=>[wheelKey(bet.type,bet.value),Number(bet.amount)]));
          updateSharedCountdown();
        }
      } else if (shared&&shared.status==="complete") {
        if (document.body.classList.contains("wheel-screen-active") && shared.mode === wheelMode) {
          await animateSharedResult(data);
        }
      } else {
        sharedRoundId="";
        sharedClosesAt=0;
        sharedStatus("Ожидание ставок","Первая ставка откроет общий раунд на 15 секунд");
      }
      renderWheelBets();
    } catch(error) {
      if (!sharedRoundId) sharedStatus("Связь с раундом","Проверяем подключение…");
    } finally { sharedRequestBusy=false; }
  }

  function queueSharedBetSync() {
    if (wheelBusy) return;
    clearTimeout(sharedSyncTimer);
    sharedSyncTimer=setTimeout(async()=>{
      if (!wheelBets.size && !sharedRoundId) return;
      const bets=Array.from(wheelBets.entries()).map(([key,amount])=>{
        const split=key.indexOf(":");
        return {type:key.slice(0,split),value:key.slice(split+1),amount};
      });
      try {
        const response=await fetch("/api/wheel/join",{
          method:"POST",
          headers:{"Content-Type":"application/json","X-Telegram-Init-Data":initData},
          body:JSON.stringify({mode:wheelMode,bets})
        });
        const data=await response.json();
        if (!response.ok) throw new Error(data.error||"Не удалось принять ставку.");
        wheelBalance=Number(data.balance)||0;
        if (document.getElementById("main-balance")) document.getElementById("main-balance").textContent=formatNumber(wheelBalance);
        sharedRoundId=data.shared.id;
        sharedClosesAt=Number(data.shared.closesAt)||0;
        updateSharedCountdown();
        renderWheelBets();
        showToast("Ставка принята в общий раунд.");
      } catch(error) { showToast(error.message); await syncSharedWheel(); }
    },220);
  }

  async function spinWheel() {
    if (wheelBusy) return;
    if (!wheelBets.size) {
      showToast("Сначала выбери ставку на игровом поле.");
      return;
    }
    queueSharedBetSync();
    showToast("Твоя ставка отправлена. Колесо запустится по общему таймеру.");
  }
    wheelSpinButton?.addEventListener("click", spinWheel);
  buildWheel();
  renderSpecials([]);
  sharedPollTimer=setInterval(()=>{syncSharedWheel();updateSharedCountdown();},650);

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
