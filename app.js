// Главный сервер Mini App и Telegram-бот для BotHost.
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");

const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const STARTING_BALANCE = 1250;
const BOT_TOKEN = String(
  process.env.BOT_TOKEN ||
  process.env.API_TOKEN ||
  process.env.TELEGRAM_BOT_TOKEN ||
  ""
).trim();

const configuredDomain = String(process.env.DOMAIN || "").trim();
const fallbackDomain = "bot-1798278982-7214-bart0s.bothost.tech";
const rawMiniAppUrl = String(
  process.env.MINI_APP_URL ||
  process.env.WEBAPP_URL ||
  configuredDomain ||
  fallbackDomain
).trim();

const MINI_APP_URL = /^https?:\/\//i.test(rawMiniAppUrl)
  ? rawMiniAppUrl.replace(/^http:\/\//i, "https://")
  : "https://" + rawMiniAppUrl;

const WEBHOOK_URL = String(process.env.WEBHOOK_URL || "").trim();
const WEBHOOK_SECRET = String(process.env.WEBHOOK_SECRET || "").trim();
const TELEGRAM_API = BOT_TOKEN
  ? "https://api.telegram.org/bot" + BOT_TOKEN + "/"
  : "";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function telegramRequest(method, payload, timeoutMs) {
  const response = await fetch(TELEGRAM_API + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
    signal: AbortSignal.timeout(timeoutMs || 15000)
  });

  const result = await response.json().catch(() => null);
  if (!response.ok || !result || !result.ok) {
    const description = result && result.description
      ? result.description
      : "HTTP " + response.status;
    throw new Error("Telegram " + method + ": " + description);
  }

  return result.result;
}

async function answerStart(message) {
  const chatId = message.chat && message.chat.id;
  if (!chatId) return;

  const firstName = message.from && message.from.first_name
    ? message.from.first_name
    : "друг";

  const text =
    "Привет, " + firstName + "! 👋\n\n" +
    "Добро пожаловать в наше игровое казино! 🎰\n" +
    "Здесь тебя ждут слоты, другие мини-игры и уютная игровая атмосфера.\n\n" +
    "Нажми на кнопку ниже, чтобы открыть приложение.\n\n" +
    "⭐ Все монеты в приложении виртуальные и не имеют денежной стоимости.";

  const replyMarkup = {
    inline_keyboard: [[
      {
        text: "🎮 Открыть казино",
        web_app: { url: MINI_APP_URL }
      }
    ]]
  };

  await telegramRequest("sendMessage", {
    chat_id: chatId,
    text: text,
    reply_markup: replyMarkup
  });
}

async function handleTelegramUpdate(update) {
  if (!update || !update.message || typeof update.message.text !== "string") {
    return;
  }

  const command = update.message.text.trim().split(/\s+/)[0];
  if (/^\/start(?:@[a-zA-Z0-9_]+)?$/.test(command)) {
    await answerStart(update.message);
    console.log("Ответ на /start отправлен. update_id=" + update.update_id);
  }
}

async function startLongPolling() {
  console.log("Запускаю Telegram long polling.");

  try {
    await telegramRequest("deleteWebhook", { drop_pending_updates: false });
  } catch (error) {
    console.error("Не удалось проверить/снять старый webhook:", error.message);
  }

  let offset = 0;

  while (true) {
    try {
      const updates = await telegramRequest("getUpdates", {
        offset: offset,
        timeout: 25,
        allowed_updates: ["message"]
      }, 35000);

      for (const update of updates) {
        offset = Math.max(offset, update.update_id + 1);
        try {
          await handleTelegramUpdate(update);
        } catch (error) {
          console.error("Ошибка обработки Telegram update:", error.message);
        }
      }
    } catch (error) {
      console.error("Ошибка Telegram polling:", error.message);
      await sleep(4000);
    }
  }
}

function getWebhookConfig() {
  if (!WEBHOOK_URL) return null;

  try {
    const parsed = new URL(WEBHOOK_URL);
    if (!parsed.pathname || parsed.pathname === "/") {
      parsed.pathname = "/webhook";
    }
    return parsed;
  } catch (error) {
    console.error("WEBHOOK_URL имеет неверный формат.");
    return null;
  }
}

const webhookConfig = getWebhookConfig();
const webhookPath = webhookConfig ? webhookConfig.pathname : "/webhook";


function sendJson(response, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(body);
}

function verifyTelegramInitData(initData) {
  if (!BOT_TOKEN || typeof initData !== "string" || !initData || initData.length > 10000) {
    return null;
  }

  try {
    const params = new URLSearchParams(initData);
    const receivedHash = params.get("hash");
    const authDate = Number(params.get("auth_date"));
    const userText = params.get("user");

    if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) || !Number.isFinite(authDate) || !userText) {
      return null;
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (authDate > nowSeconds + 60 || nowSeconds - authDate > 24 * 60 * 60) {
      return null;
    }

    params.delete("hash");
    const dataCheckString = [...params.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => key + "=" + value)
      .join("\n");

    const secretKey = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
    const calculatedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest();
    const suppliedHash = Buffer.from(receivedHash, "hex");

    if (suppliedHash.length !== calculatedHash.length || !crypto.timingSafeEqual(suppliedHash, calculatedHash)) {
      return null;
    }

    const user = JSON.parse(userText);
    if (!user || !Number.isSafeInteger(Number(user.id)) || Number(user.id) <= 0 || user.is_bot) {
      return null;
    }

    return {
      id: String(user.id),
      firstName: String(user.first_name || "Игрок").slice(0, 64),
      lastName: String(user.last_name || "").slice(0, 64),
      username: String(user.username || "").slice(0, 64),
      languageCode: String(user.language_code || "").slice(0, 16),
      photoUrl: typeof user.photo_url === "string" && user.photo_url.startsWith("https://")
        ? user.photo_url.slice(0, 1000)
        : ""
    };
  } catch (error) {
    return null;
  }
}

async function readUsersDatabase() {
  try {
    const raw = await fs.promises.readFile(USERS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.users !== "object" || Array.isArray(parsed.users)) {
      throw new Error("Invalid users database format");
    }
    return parsed;
  } catch (error) {
    if (error.code === "ENOENT") return { users: {} };
    throw error;
  }
}

async function writeUsersDatabase(database) {
  await fs.promises.mkdir(DATA_DIR, { recursive: true });
  const temporaryFile = USERS_FILE + ".tmp";
  await fs.promises.writeFile(temporaryFile, JSON.stringify(database, null, 2), "utf8");
  await fs.promises.rename(temporaryFile, USERS_FILE);
}

let userDatabaseQueue = Promise.resolve();

function getOrCreateUser(telegramUser) {
  const operation = userDatabaseQueue.then(async () => {
    const database = await readUsersDatabase();
    const now = new Date().toISOString();
    const existing = database.users[telegramUser.id];
    let user;
    let changed = false;

    if (!existing) {
      user = {
        id: telegramUser.id,
        firstName: telegramUser.firstName,
        lastName: telegramUser.lastName,
        username: telegramUser.username,
        languageCode: telegramUser.languageCode,
        photoUrl: telegramUser.photoUrl,
        balance: STARTING_BALANCE,
        totalWon: 0,
        totalLost: 0,
        gamesPlayed: 0,
        biggestWin: 0,
        maxMultiplier: 0,
        maxBalance: STARTING_BALANCE,
        createdAt: now,
        updatedAt: now,
        lastActiveAt: now
      };
      database.users[telegramUser.id] = user;
      changed = true;
    } else {
      user = existing;
      const profileFields = ["firstName", "lastName", "username", "languageCode", "photoUrl"];
      for (const field of profileFields) {
        if (user[field] !== telegramUser[field]) {
          user[field] = telegramUser[field];
          changed = true;
        }
      }

      const numericDefaults = {
        balance: STARTING_BALANCE,
        totalWon: 0,
        totalLost: 0,
        gamesPlayed: 0,
        biggestWin: 0,
        maxMultiplier: 0,
        maxBalance: Number(user.balance) || STARTING_BALANCE
      };
      for (const [field, fallback] of Object.entries(numericDefaults)) {
        if (!Number.isFinite(Number(user[field]))) {
          user[field] = fallback;
          changed = true;
        }
      }
      user.lastActiveAt = now;
      user.updatedAt = now;
      changed = true;
    }

    if (changed) await writeUsersDatabase(database);
    return user;
  });

  userDatabaseQueue = operation.catch((error) => {
    console.error("Не удалось обновить базу пользователей:", error.message);
  });
  return operation;
}

function publicProfile(user) {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    username: user.username,
    photoUrl: user.photoUrl,
    balance: Number(user.balance) || 0,
    totalWon: Number(user.totalWon) || 0,
    totalLost: Number(user.totalLost) || 0,
    gamesPlayed: Number(user.gamesPlayed) || 0,
    biggestWin: Number(user.biggestWin) || 0,
    maxMultiplier: Number(user.maxMultiplier) || 0,
    maxBalance: Number(user.maxBalance) || 0,
    createdAt: user.createdAt
  };
}

async function getLeaderboard(currentUserId, limit) {
  await userDatabaseQueue;
  const database = await readUsersDatabase();
  const players = Object.values(database.users)
    .map((user) => ({
      firstName: String(user.firstName || "Игрок"),
      username: String(user.username || ""),
      balance: Number(user.balance) || 0,
      isCurrentUser: String(user.id) === String(currentUserId)
    }))
    .sort((left, right) => right.balance - left.balance || left.firstName.localeCompare(right.firstName) || left.username.localeCompare(right.username));

  const rank = players.findIndex((player) => player.isCurrentUser);
  return {
    players: players.slice(0, limit),
    totalPlayers: players.length,
    currentUserRank: rank >= 0 ? rank + 1 : null
  };
}

function sendText(response, statusCode, text, contentType) {
  const body = Buffer.from(text);
  response.writeHead(statusCode, {
    "Content-Type": contentType || "text/plain; charset=utf-8",
    "Content-Length": body.length,
    "X-Content-Type-Options": "nosniff"
  });
  response.end(body);
}

function serveStaticFile(request, response, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch (error) {
    sendText(response, 400, "Bad Request");
    return;
  }

  if (decodedPath === "/") decodedPath = "/index.html";

  const filePath = path.resolve(PUBLIC_DIR, "." + decodedPath);
  const publicRoot = path.resolve(PUBLIC_DIR);

  if (filePath !== publicRoot && !filePath.startsWith(publicRoot + path.sep)) {
    sendText(response, 403, "Forbidden");
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      sendText(response, 404, "Not Found");
      return;
    }

    const extension = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[extension] || "application/octet-stream";

    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": stats.size,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache"
    });

    if (request.method === "HEAD") {
      response.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on("error", () => {
      if (!response.headersSent) sendText(response, 500, "Internal Server Error");
      else response.destroy();
    });
    stream.pipe(response);
  });
}

function readRequestBody(request, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    request.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request body is too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });

    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

const server = http.createServer(async (request, response) => {
  const requestUrl = new URL(request.url || "/", "http://localhost");
  const pathname = requestUrl.pathname;

  if (request.method === "GET" && pathname === "/health") {
    sendText(response, 200, JSON.stringify({
      ok: true,
      service: "botovskiy-mini-app"
    }), "application/json; charset=utf-8");
    return;
  }

  if (pathname === "/api/me" || pathname === "/api/leaderboard") {
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method Not Allowed" });
      return;
    }

    const telegramUser = verifyTelegramInitData(request.headers["x-telegram-init-data"]);
    if (!telegramUser) {
      sendJson(response, 401, { error: "Откройте приложение через Telegram, чтобы загрузить профиль." });
      return;
    }

    try {
      const user = await getOrCreateUser(telegramUser);

      if (pathname === "/api/me") {
        sendJson(response, 200, { user: publicProfile(user) });
        return;
      }

      const requestedLimit = Number.parseInt(requestUrl.searchParams.get("limit") || "50", 10);
      const limit = Number.isFinite(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 50;
      const leaderboard = await getLeaderboard(user.id, limit);
      sendJson(response, 200, leaderboard);
    } catch (error) {
      console.error("Ошибка API профиля/рейтинга:", error.message);
      sendJson(response, 500, { error: "Не удалось загрузить данные. Попробуйте позже." });
    }
    return;
  }

  if (WEBHOOK_URL && pathname === webhookPath && request.method === "POST") {
    if (WEBHOOK_SECRET) {
      const suppliedSecret = request.headers["x-telegram-bot-api-secret-token"];
      if (suppliedSecret !== WEBHOOK_SECRET) {
        sendText(response, 403, "Forbidden");
        return;
      }
    }

    try {
      const body = await readRequestBody(request, 1024 * 1024);
      const update = JSON.parse(body);
      sendText(response, 200, "OK");
      handleTelegramUpdate(update).catch((error) => {
        console.error("Ошибка обработки webhook update:", error.message);
      });
    } catch (error) {
      console.error("Не удалось прочитать webhook:", error.message);
      if (!response.headersSent) sendText(response, 400, "Bad Request");
    }
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    sendText(response, 405, "Method Not Allowed");
    return;
  }

  serveStaticFile(request, response, pathname);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("HTTP-сервер Mini App запущен на порту " + PORT);
  console.log("Mini App URL: " + MINI_APP_URL);

  if (!BOT_TOKEN) {
    console.error("BOT_TOKEN не найден. Проверь переменные окружения BotHost.");
    return;
  }

  if (webhookConfig) {
    const webhookPayload = {
      url: webhookConfig.toString(),
      allowed_updates: ["message"],
      drop_pending_updates: false
    };
    if (WEBHOOK_SECRET) webhookPayload.secret_token = WEBHOOK_SECRET;

    telegramRequest("setWebhook", webhookPayload)
      .then(() => console.log("Telegram webhook настроен: " + webhookPath))
      .catch((error) => console.error("Не удалось настроить Telegram webhook:", error.message));
  } else {
    startLongPolling().catch((error) => {
      console.error("Не удалось запустить Telegram polling:", error.message);
    });
  }
});
