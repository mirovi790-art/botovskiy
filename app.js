// Главный сервер Mini App и Telegram-бот для BotHost.
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const PUBLIC_DIR = path.join(__dirname, "public");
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
  (configuredDomain ? "https://" + configuredDomain : "https://" + fallbackDomain)
).trim();

const MINI_APP_URL = rawMiniAppUrl.startsWith("https://")
  ? rawMiniAppUrl
  : "https://" + rawMiniAppUrl.replace(/^https?:\/\//i, "");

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
