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


const WHEEL_BET_TYPES = new Set(["number", "color", "parity", "range", "dozen"]);
const WHEEL_TIERS = [50, 100, 150, 300, 500];
const WHEEL_RED_NUMBERS = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);

function cleanWheelBets(input) {
  if (!Array.isArray(input) || input.length > 20) throw new Error("INVALID_BETS");
  const bets = [];
  let total = 0;
  for (const bet of input) {
    const type = String(bet && bet.type || "");
    const value = String(bet && bet.value || "");
    const amount = Number(bet && bet.amount);
    if (!WHEEL_BET_TYPES.has(type) || !Number.isSafeInteger(amount) || amount < 1 || amount > 1000000) throw new Error("INVALID_BETS");
    const valid = type === "number" ? /^(?:[0-9]|[1-2][0-9]|3[0-6])$/.test(value) :
      type === "color" ? ["red","black"].includes(value) :
      type === "parity" ? ["even","odd"].includes(value) :
      type === "range" ? ["low","high"].includes(value) :
      ["1","2","3"].includes(value);
    if (!valid) throw new Error("INVALID_BETS");
    total += amount;
    if (!Number.isSafeInteger(total)) throw new Error("INVALID_BETS");
    bets.push({type,value,amount});
  }
  return {bets,total};
}

function createWheelSpecials() {
  const nums = Array.from({length:37},(_,i)=>i);
  const tiers = WHEEL_TIERS.slice();
  for (let i=nums.length-1;i>0;i--) { const j=crypto.randomInt(0,i+1); [nums[i],nums[j]]=[nums[j],nums[i]]; }
  for (let i=tiers.length-1;i>0;i--) { const j=crypto.randomInt(0,i+1); [tiers[i],tiers[j]]=[tiers[j],tiers[i]]; }
  return nums.slice(0,3).map((number,i)=>({number,multiplier:tiers[i]}));
}

function settleWheelBets(bets, result, mode, specials) {
  const special = specials.find((item)=>item.number===result);
  const color = result===0 ? "green" : WHEEL_RED_NUMBERS.has(result) ? "red" : "black";
  let payout=0, winningMultiplier=0;
  for (const bet of bets) {
    let hit=false, multiplier=0;
    if (bet.type==="number") { hit=Number(bet.value)===result; multiplier=special?special.multiplier:30; }
    else if (bet.type==="color") { hit=color===bet.value; multiplier=2; }
    else if (bet.type==="parity") { hit=result!==0&&(result%2===0?"even":"odd")===bet.value; multiplier=2; }
    else if (bet.type==="range") { hit=result!==0&&(result<=18?"low":"high")===bet.value; multiplier=2; }
    else if (bet.type==="dozen") { hit=result!==0&&Math.ceil(result/12)===Number(bet.value); multiplier=3; }
    if (hit) { payout+=bet.amount*multiplier; winningMultiplier=Math.max(winningMultiplier,multiplier); }
  }
  return {color,payout,winningMultiplier};
}

async function getSharedWheelState(telegramUser) {
  const operation=userDatabaseQueue.then(async()=>{
    const db=await readUsersDatabase();
    const now=Date.now();
    let round=db.sharedWheelRound||null;
    let settled=null;
    if (round && round.status==="open" && now>=round.closesAt) {
      const result=crypto.randomInt(0,37);
      const specials=round.mode==="Wheel+"?createWheelSpecials():[];
      const results={};
      for (const [userId,entry] of Object.entries(round.players||{})) {
        const user=db.users[userId];
        if (!user) continue;
        const outcome=settleWheelBets(entry.bets,result,round.mode,specials);
        user.balance=(Number(user.balance)||0)+outcome.payout;
        user.gamesPlayed=(Number(user.gamesPlayed)||0)+1;
        user.totalWon=(Number(user.totalWon)||0)+outcome.payout;
        user.totalLost=(Number(user.totalLost)||0)+Math.max(0,entry.total-outcome.payout);
        user.biggestWin=Math.max(Number(user.biggestWin)||0,outcome.payout);
        user.maxMultiplier=Math.max(Number(user.maxMultiplier)||0,outcome.winningMultiplier);
        user.maxBalance=Math.max(Number(user.maxBalance)||0,user.balance);
        user.updatedAt=new Date().toISOString();
        results[userId]={payout:outcome.payout,stake:entry.total,balance:user.balance,net:outcome.payout-entry.total,winningMultiplier:outcome.winningMultiplier};
      }
      db.wheelRound=(Number(db.wheelRound)||0)+1;
      const historyItem={number:result,color:result===0?"green":WHEEL_RED_NUMBERS.has(result)?"red":"black",mode:round.mode,round:db.wheelRound,createdAt:new Date().toISOString()};
      db.wheelHistory=[historyItem,...(Array.isArray(db.wheelHistory)?db.wheelHistory:[])].slice(0,30);
      round={...round,status:"complete",result,color:historyItem.color,specials,results,roundNumber:db.wheelRound,completedAt:now,animationStartAt:now+1800};
      db.sharedWheelRound=round;
      await writeUsersDatabase(db);
      settled=round;
    }
    const user=db.users[telegramUser.id];
    if (!user) throw new Error("USER_NOT_FOUND");
    return {balance:Number(user.balance)||0,round:Number(db.wheelRound)||0,history:Array.isArray(db.wheelHistory)?db.wheelHistory.slice(0,10):[],shared:round?{
      id:round.id,mode:round.mode,status:round.status,startedAt:round.startedAt,closesAt:round.closesAt,
      result:round.status==="complete"?round.result:null,color:round.status==="complete"?round.color:null,animationStartAt:round.animationStartAt||now,
      specials:round.status==="complete"?round.specials:[],roundNumber:round.roundNumber||null,
      playerCount:Object.keys(round.players||{}).length,
      myBets:round.players&&round.players[telegramUser.id]?round.players[telegramUser.id].bets:[],
      myResult:round.results&&round.results[telegramUser.id]?round.results[telegramUser.id]:null
    }:null,settled:Boolean(settled)};
  });
  userDatabaseQueue=operation.catch((error)=>console.error("Shared wheel state:",error.message));
  return operation;
}

async function joinSharedWheel(telegramUser, mode, bets) {
  const clean=cleanWheelBets(bets);
  const operation=userDatabaseQueue.then(async()=>{
    const db=await readUsersDatabase();
    const user=db.users[telegramUser.id];
    if (!user) throw new Error("USER_NOT_FOUND");
    const now=Date.now();
    let round=db.sharedWheelRound||null;
    if (round&&round.status==="open"&&now>=round.closesAt) throw new Error("ROUND_CLOSED");
    if (round&&round.status==="complete"&&now<(Number(round.animationStartAt)||now)+10000) throw new Error("ROUND_COOLDOWN");
    if (round&&round.status==="open"&&round.mode!==mode) throw new Error("MODE_LOCKED");
    if ((!round||round.status!=="open")&&clean.bets.length===0) throw new Error("INVALID_BETS");
    if (!round||round.status!=="open") {
      round={id:crypto.randomUUID(),mode, status:"open",startedAt:now,closesAt:now+15000,players:{}};
      db.sharedWheelRound=round;
    }
    const existing=round.players[telegramUser.id];
    const previousTotal=existing?existing.total:0;
    if (clean.total>Number(user.balance||0)+previousTotal) throw new Error("NOT_ENOUGH_BALANCE");
    if (clean.bets.length===0) delete round.players[telegramUser.id];
    else round.players[telegramUser.id]={bets:clean.bets,total:clean.total};
    user.balance=(Number(user.balance)||0)+previousTotal-clean.total;
    user.updatedAt=new Date().toISOString();
    await writeUsersDatabase(db);
    return {balance:Number(user.balance)||0,shared:{id:round.id,mode:round.mode,status:round.status,startedAt:round.startedAt,closesAt:round.closesAt,playerCount:Object.keys(round.players).length,myBets:clean.bets}};
  });
  userDatabaseQueue=operation.catch((error)=>console.error("Shared wheel join:",error.message));
  return operation;
}


/* Paw House — original Hollow Caz slot engine.
   5x3 grid, 20 fixed paylines, multiplier wilds and sticky free spins. */
const DOGHOUSE_SYMBOLS = {
  rottie: { label: "Ротвейлер", pay: {3:50,4:150,5:750}, weight: 2 },
  shih: { label: "Ши-тцу", pay: {3:35,4:100,5:500}, weight: 3 },
  pug: { label: "Мопс", pay: {3:25,4:60,5:300}, weight: 4 },
  dachshund: { label: "Такса", pay: {3:20,4:40,5:200}, weight: 5 },
  collar: { label: "Ошейник", pay: {3:12,4:25,5:150}, weight: 7 },
  bone: { label: "Кость", pay: {3:8,4:20,5:100}, weight: 8 },
  A: { label: "A", pay: {3:5,4:10,5:50}, weight: 9 },
  K: { label: "K", pay: {3:5,4:10,5:50}, weight: 9 },
  Q: { label: "Q", pay: {3:2,4:5,5:25}, weight: 10 },
  J: { label: "J", pay: {3:2,4:5,5:25}, weight: 10 },
  T: { label: "10", pay: {3:2,4:5,5:25}, weight: 10 }
};
const DOGHOUSE_LINES = [
  [1,1,1,1,1], // 1 middle
  [0,0,0,0,0], // 2 top
  [2,2,2,2,2], // 3 bottom
  [0,1,2,1,0], // 4
  [1,0,1,0,1], // 5
  [1,0,0,0,1], // 6
  [1,2,2,2,1], // 7
  [0,0,1,2,2], // 8
  [2,2,1,0,0], // 9
  [2,1,0,1,2], // 10
  [1,0,1,2,1], // 11
  [0,1,1,1,0], // 12 (diagram correction; rules text duplicates line 1)
  [2,1,1,1,2], // 13
  [0,1,0,1,0], // 14
  [1,2,1,2,1], // 15
  [1,1,0,1,1], // 16
  [1,1,2,1,1], // 17
  [0,0,1,0,0], // 18
  [1,2,0,2,1], // 19
  [0,2,2,2,0]  // 20
];
const DOGHOUSE_SCATTER_REELS = new Set([0,2,4]);
const DOGHOUSE_WILD_REELS = new Set([1,2,3]);

function doghouseWeightedSymbol(reel) {
  const entries = Object.entries(DOGHOUSE_SYMBOLS).map(([id, data]) => [id, data.weight]);
  if (DOGHOUSE_WILD_REELS.has(reel)) entries.push(["wild", 3]);
  if (DOGHOUSE_SCATTER_REELS.has(reel)) entries.push(["scatter", 2]);
  const total = entries.reduce((sum, entry) => sum + entry[1], 0);
  let roll = crypto.randomInt(total);
  for (const [id, weight] of entries) {
    roll -= weight;
    if (roll < 0) return id;
  }
  return "Q";
}

function doghouseMakeBonusCells() {
  const cells = Array.from({length:9}, () => crypto.randomInt(1,4));
  return { cells, spins: cells.reduce((sum, value) => sum + value, 0) };
}

function doghouseSpinGrid(isFreeSpin, stickyWilds) {
  const stickyMap = new Map((stickyWilds || []).map((item) => [item.reel + ":" + item.row, item.multiplier]));
  const grid = Array.from({length:5}, () => Array(3));
  const reelWildMultipliers = Array(5).fill(null);
  for (let reel=0; reel<5; reel++) {
    for (let row=0; row<3; row++) {
      const key = reel + ":" + row;
      if (isFreeSpin && stickyMap.has(key)) {
        const multiplier = stickyMap.get(key);
        grid[reel][row] = { symbol:"wild", multiplier };
        reelWildMultipliers[reel] = multiplier;
        continue;
      }
      let symbol = doghouseWeightedSymbol(reel);
      if (isFreeSpin && symbol === "scatter") symbol = "Q";
      if (symbol === "wild") {
        if (reelWildMultipliers[reel] === null) reelWildMultipliers[reel] = crypto.randomInt(2,4);
        grid[reel][row] = { symbol, multiplier:reelWildMultipliers[reel] };
      } else {
        grid[reel][row] = { symbol, multiplier:0 };
      }
    }
  }
  const nextSticky = [];
  if (isFreeSpin) {
    for (let reel=0; reel<5; reel++) for (let row=0; row<3; row++) {
      const cell=grid[reel][row];
      if (cell.symbol==="wild") nextSticky.push({reel,row,multiplier:cell.multiplier});
    }
  }
  return {grid,stickyWilds:nextSticky};
}

function doghouseEvaluate(grid, lineBet) {
  const wins=[];
  let linePayout=0;
  for (let lineIndex=0; lineIndex<DOGHOUSE_LINES.length; lineIndex++) {
    const rows=DOGHOUSE_LINES[lineIndex];
    const first=grid[0][rows[0]].symbol;
    if (!DOGHOUSE_SYMBOLS[first]) continue;
    const matched=[];
    let count=0;
    for (let reel=0; reel<5; reel++) {
      const cell=grid[reel][rows[reel]];
      if (cell.symbol===first || cell.symbol==="wild") {
        matched.push({reel,row:rows[reel],symbol:cell.symbol,multiplier:cell.multiplier||0});
        count++;
      } else break;
    }
    if (count<3) continue;
    const base= DOGHOUSE_SYMBOLS[first].pay[count];
    if (!base) continue;
    const wilds=matched.filter((cell)=>cell.symbol==="wild");
    const wildMultiplier=wilds.length ? wilds.reduce((sum,cell)=>sum+cell.multiplier,0) : 1;
    const payout=lineBet*base*wildMultiplier;
    linePayout+=payout;
    wins.push({line:lineIndex+1,symbol:first,count,payout,wildMultiplier,positions:matched.map(({reel,row})=>({reel,row}))});
  }
  return {wins,linePayout};
}

function doghousePublicSession(user) {
  const session=user.dogHouseRound||null;
  return session&&session.freeSpins>0 ? {
    freeSpins:session.freeSpins,
    lineBet:session.lineBet,
    stickyWilds:session.stickyWilds||[],
    totalWin:session.totalWin||0,
    lastGrid:session.lastGrid||null
  } : null;
}

async function getDogHouseState(telegramUser) {
  const operation=userDatabaseQueue.then(async()=>{
    const db=await readUsersDatabase();
    const user=db.users[telegramUser.id];
    if (!user) throw new Error("USER_NOT_FOUND");
    return {
      balance:Number(user.balance)||0,
      session:doghousePublicSession(user),
      grid:user.dogHouseLastGrid||null,
      history:Array.isArray(user.dogHouseHistory)?user.dogHouseHistory.slice(0,8):[]
    };
  });
  userDatabaseQueue=operation.catch((error)=>console.error("Dog House state:",error.message));
  return operation;
}

async function spinDogHouse(telegramUser, requestedLineBet) {
  const operation=userDatabaseQueue.then(async()=>{
    const db=await readUsersDatabase();
    const user=db.users[telegramUser.id];
    if (!user) throw new Error("USER_NOT_FOUND");
    let session=user.dogHouseRound||null;
    const isFreeSpin=Boolean(session&&session.freeSpins>0);
    const lineBet=isFreeSpin?Number(session.lineBet):Number(requestedLineBet);
    if (!Number.isSafeInteger(lineBet)||lineBet<1||lineBet>10000) throw new Error("INVALID_BET");
    const totalBet=isFreeSpin?0:lineBet*20;
    if (!isFreeSpin&&Number(user.balance||0)<totalBet) throw new Error("NOT_ENOUGH_BALANCE");

    if (!isFreeSpin) user.balance=(Number(user.balance)||0)-totalBet;
    const previousSticky=isFreeSpin?(session.stickyWilds||[]):[];
    const outcome=doghouseSpinGrid(isFreeSpin,previousSticky);
    const evaluated=doghouseEvaluate(outcome.grid,lineBet);
    const scatterReelsHit=isFreeSpin?[]:[0,2,4].filter((reelIndex)=>
      outcome.grid[reelIndex].some((cell)=>cell.symbol==="scatter")
    );
    const scatterCount=isFreeSpin?0:scatterReelsHit.length;
    let payout=evaluated.linePayout;
    let bonusCells=null;
    let freeSpinsAwarded=0;
    let freeSpinsRemaining=0;
    let bonusWin=0;
    let bonusComplete=false;
    if (!isFreeSpin&&scatterReelsHit.length===3) {
      bonusWin=totalBet*5;
      payout+=bonusWin;
      const bonus=doghouseMakeBonusCells();
      bonusCells=bonus.cells;
      freeSpinsAwarded=bonus.spins;
      freeSpinsRemaining=bonus.spins;
      user.dogHouseRound={freeSpins:bonus.spins,lineBet,roundBet:totalBet,stickyWilds:[],totalWin:0,lastGrid:outcome.grid,startedAt:Date.now()};
    } else if (isFreeSpin) {
      session.freeSpins=Math.max(0,session.freeSpins-1);
      session.stickyWilds=outcome.stickyWilds;
      session.lastGrid=outcome.grid;
      session.totalWin=(Number(session.totalWin)||0)+payout;
      freeSpinsRemaining=session.freeSpins;
      if (session.freeSpins===0) {
        bonusComplete=true;
        user.dogHouseRound=null;
      } else {
        user.dogHouseRound=session;
      }
    } else {
      user.dogHouseRound=null;
    }

    // Classic Dog House maximum win: 6,750x total spin stake across the full bonus feature.
    const roundBet=isFreeSpin ? (Number(session.roundBet)||lineBet*20) : totalBet;
    const maxWinLimit=roundBet*6750;
    const previousFeatureWin=isFreeSpin ? (Number(session.totalWin)||0) : 0;
    const allowedPayout=Math.max(0,maxWinLimit-previousFeatureWin);
    const uncappedPayout=payout;
    payout=Math.min(payout,allowedPayout);
    const maxWinReached=uncappedPayout>=allowedPayout && allowedPayout>0;
    if (!isFreeSpin && user.dogHouseRound) {
      user.dogHouseRound.roundBet=roundBet;
      user.dogHouseRound.totalWin=payout;
    } else if (isFreeSpin && user.dogHouseRound) {
      user.dogHouseRound.roundBet=roundBet;
      user.dogHouseRound.totalWin=previousFeatureWin+payout;
      if (maxWinReached) {
        user.dogHouseRound=null;
        bonusComplete=true;
        freeSpinsRemaining=0;
      }
    }

    user.dogHouseLastGrid=outcome.grid;
    user.balance=(Number(user.balance)||0)+payout;
    user.gamesPlayed=(Number(user.gamesPlayed)||0)+1;
    user.totalWon=(Number(user.totalWon)||0)+payout;
    user.totalLost=(Number(user.totalLost)||0)+(isFreeSpin?0:Math.max(0,totalBet-payout));
    user.biggestWin=Math.max(Number(user.biggestWin)||0,payout);
    const stakeReference=isFreeSpin?lineBet*20:totalBet;
    if (stakeReference>0) user.maxMultiplier=Math.max(Number(user.maxMultiplier)||0,payout/stakeReference);
    user.maxBalance=Math.max(Number(user.maxBalance)||0,Number(user.balance)||0);
    user.updatedAt=new Date().toISOString();

    const scatterPositions=[];
    for (let reel=0;reel<5;reel++) for (let row=0;row<3;row++) {
      if (outcome.grid[reel][row].symbol==="scatter") scatterPositions.push({reel,row});
    }
    const result={
      grid:outcome.grid,
      wins:evaluated.wins,
      linePayout:evaluated.linePayout,
      bonusWin,
      payout,
      lineBet,
      totalBet,
      isFreeSpin,
      scatterCount,
      scatterPositions,
      bonusCells,
      freeSpinsAwarded,
      freeSpinsRemaining,
      bonusComplete,
      stickyWilds:isFreeSpin?outcome.stickyWilds:(user.dogHouseRound?.stickyWilds||[]),
      session:doghousePublicSession(user),
      balance:Number(user.balance)||0,
      spinNumber:(Number(user.dogHouseSpins)||0)+1
    };
    user.dogHouseSpins=result.spinNumber;
    const history=Array.isArray(user.dogHouseHistory)?user.dogHouseHistory:[];
    history.unshift({payout,totalBet,lineBet,isFreeSpin,scatterCount,createdAt:new Date().toISOString()});
    user.dogHouseHistory=history.slice(0,20);
    await writeUsersDatabase(db);
    return { ...result, history:user.dogHouseHistory.slice(0,8) };
  });
  userDatabaseQueue=operation.catch((error)=>console.error("Dog House spin:",error.message));
  return operation;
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


  if (pathname === "/api/doghouse/state" || pathname === "/api/doghouse/spin") {
    const telegramUser=verifyTelegramInitData(request.headers["x-telegram-init-data"]);
    if (!telegramUser) { sendJson(response,401,{error:"Открой приложение через Telegram, чтобы играть."}); return; }
    try {
      await getOrCreateUser(telegramUser);
      if (pathname==="/api/doghouse/state"&&request.method==="GET") {
        sendJson(response,200,await getDogHouseState(telegramUser)); return;
      }
      if (pathname==="/api/doghouse/spin"&&request.method==="POST") {
        const body=JSON.parse(await readRequestBody(request,4000)||"{}");
        const result=await spinDogHouse(telegramUser,body.lineBet);
        sendJson(response,200,result); return;
      }
      sendJson(response,405,{error:"Method Not Allowed"}); return;
    } catch(error) {
      const messages={USER_NOT_FOUND:"Профиль не найден. Перезапусти приложение.",INVALID_BET:"Ставка должна быть целым числом от 1 до 10 000 монет за линию.",NOT_ENOUGH_BALANCE:"Недостаточно монет для ставки на 20 линий."};
      const status=error.message==="USER_NOT_FOUND"?404:400;
      sendJson(response,status,{error:messages[error.message]||"Не удалось выполнить вращение. Попробуй ещё раз."}); return;
    }
  }

  if (pathname === "/api/wheel/shared" || pathname === "/api/wheel/join") {
    const telegramUser=verifyTelegramInitData(request.headers["x-telegram-init-data"]);
    if (!telegramUser) { sendJson(response,401,{error:"Откройте приложение через Telegram, чтобы играть."}); return; }
    try {
      if (pathname==="/api/wheel/shared"&&request.method==="GET") {
        const state=await getSharedWheelState(telegramUser);
        sendJson(response,200,state); return;
      }
      if (pathname==="/api/wheel/join"&&request.method==="POST") {
        const body=JSON.parse(await readRequestBody(request,12000)||"{}");
        const mode=body.mode==="Wheel+"?"Wheel+":"Wheel";
        const joined=await joinSharedWheel(telegramUser,mode,body.bets);
        sendJson(response,200,joined); return;
      }
      sendJson(response,405,{error:"Method Not Allowed"}); return;
    } catch(error) {
      const messages={NOT_ENOUGH_BALANCE:"Недостаточно монет для этой ставки.",USER_NOT_FOUND:"Профиль не найден. Перезапусти приложение.",INVALID_BETS:"Проверь сумму и тип каждой ставки.",ROUND_CLOSED:"Время ставок уже закончилось. Дождись следующего раунда.",MODE_LOCKED:"Сейчас идёт раунд другого режима. Дождись следующего.",ROUND_COOLDOWN:"Подожди, пока общее колесо завершит вращение."};
      sendJson(response,error.message==="USER_NOT_FOUND"?404:400,{error:messages[error.message]||"Не удалось присоединиться к общему раунду."}); return;
    }
  }

  if (pathname === "/api/wheel/state" || pathname === "/api/wheel/spin") {
    const telegramUser = verifyTelegramInitData(request.headers["x-telegram-init-data"]);
    if (!telegramUser) {
      sendJson(response, 401, { error: "Откройте приложение через Telegram, чтобы играть." });
      return;
    }
    if (pathname === "/api/wheel/spin") { sendJson(response,410,{error:"Используй общий синхронизированный раунд."}); return; }
    if (pathname === "/api/wheel/state" && request.method === "GET") {
      try {
        const user = await getOrCreateUser(telegramUser);
        await userDatabaseQueue;
        const database = await readUsersDatabase();
        sendJson(response, 200, {
          balance: Number(user.balance) || 0,
          round: Number(database.wheelRound) || 0,
          history: Array.isArray(database.wheelHistory) ? database.wheelHistory.slice(0, 10) : []
        });
      } catch (error) {
        console.error("Wheel state error:", error.message);
        sendJson(response, 500, { error: "Не удалось загрузить рулетку." });
      }
      return;
    }
    if (pathname === "/api/wheel/spin" && request.method === "POST") {
      try {
        const rawBody = await readRequestBody(request, 12000);
        const payload = JSON.parse(rawBody || "{}");
        const mode = payload.mode === "Wheel+" ? "Wheel+" : "Wheel";
        const bets = payload.bets;
        if (!Array.isArray(bets) || bets.length < 1 || bets.length > 20) {
          sendJson(response, 400, { error: "Добавь от 1 до 20 ставок перед вращением." });
          return;
        }
        const allowed = new Set(["number", "color", "parity", "range", "dozen"]);
        const cleanBets = [];
        let totalStake = 0;
        for (const bet of bets) {
          const type = String(bet && bet.type || "");
          const value = String(bet && bet.value || "");
          const amount = Number(bet && bet.amount);
          if (!allowed.has(type) || !Number.isSafeInteger(amount) || amount < 1 || amount > 1000000) {
            sendJson(response, 400, { error: "Проверь сумму и тип каждой ставки." });
            return;
          }
          let valid = false;
          if (type === "number") valid = /^(?:[0-9]|[1-2][0-9]|3[0-6])$/.test(value);
          if (type === "color") valid = value === "red" || value === "black";
          if (type === "parity") valid = value === "even" || value === "odd";
          if (type === "range") valid = value === "low" || value === "high";
          if (type === "dozen") valid = value === "1" || value === "2" || value === "3";
          if (!valid) {
            sendJson(response, 400, { error: "Одна из ставок заполнена неверно." });
            return;
          }
          totalStake += amount;
          if (!Number.isSafeInteger(totalStake)) {
            sendJson(response, 400, { error: "Слишком большая сумма ставок." });
            return;
          }
          cleanBets.push({ type, value, amount });
        }

        const operation = userDatabaseQueue.then(async () => {
          const database = await readUsersDatabase();
          const user = database.users[telegramUser.id];
          if (!user) throw new Error("USER_NOT_FOUND");
          const balance = Number(user.balance) || 0;
          if (totalStake > balance) throw new Error("NOT_ENOUGH_BALANCE");

          const result = crypto.randomInt(0, 37);
          const tiers = [50, 100, 150, 300, 500];
          const specials = [];
          if (mode === "Wheel+") {
            const availableNumbers = Array.from({ length: 37 }, (_, i) => i);
            for (let i = availableNumbers.length - 1; i > 0; i--) {
              const j = crypto.randomInt(0, i + 1);
              [availableNumbers[i], availableNumbers[j]] = [availableNumbers[j], availableNumbers[i]];
            }
            const shuffledTiers = tiers.slice();
            for (let i = shuffledTiers.length - 1; i > 0; i--) {
              const j = crypto.randomInt(0, i + 1);
              [shuffledTiers[i], shuffledTiers[j]] = [shuffledTiers[j], shuffledTiers[i]];
            }
            for (let i = 0; i < 3; i++) specials.push({ number: availableNumbers[i], multiplier: shuffledTiers[i] });
          }
          const special = specials.find((item) => item.number === result);
          const color = result === 0 ? "green" : ([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36].includes(result) ? "red" : "black");
          let payout = 0;
          let winningMultiplier = 0;
          for (const bet of cleanBets) {
            let hit = false;
            let multiplier = 0;
            if (bet.type === "number") {
              hit = Number(bet.value) === result;
              multiplier = special ? special.multiplier : 30;
            } else if (bet.type === "color") {
              hit = color === bet.value;
              multiplier = 2;
            } else if (bet.type === "parity") {
              hit = result !== 0 && (result % 2 === 0 ? "even" : "odd") === bet.value;
              multiplier = 2;
            } else if (bet.type === "range") {
              hit = result !== 0 && (result <= 18 ? "low" : "high") === bet.value;
              multiplier = 2;
            } else if (bet.type === "dozen") {
              hit = result !== 0 && Math.ceil(result / 12) === Number(bet.value);
              multiplier = 3;
            }
            if (hit) {
              payout += bet.amount * multiplier;
              winningMultiplier = Math.max(winningMultiplier, multiplier);
            }
          }
          user.balance = balance - totalStake + payout;
          user.gamesPlayed = (Number(user.gamesPlayed) || 0) + 1;
          user.totalWon = (Number(user.totalWon) || 0) + payout;
          user.totalLost = (Number(user.totalLost) || 0) + Math.max(0, totalStake - payout);
          user.biggestWin = Math.max(Number(user.biggestWin) || 0, payout);
          user.maxMultiplier = Math.max(Number(user.maxMultiplier) || 0, winningMultiplier);
          user.maxBalance = Math.max(Number(user.maxBalance) || 0, user.balance);
          user.updatedAt = new Date().toISOString();
          database.wheelRound = (Number(database.wheelRound) || 0) + 1;
          const historyItem = { number: result, color, mode, round: database.wheelRound, createdAt: user.updatedAt };
          database.wheelHistory = [historyItem, ...(Array.isArray(database.wheelHistory) ? database.wheelHistory : [])].slice(0, 30);
          await writeUsersDatabase(database);
          return {
            result, color, payout, stake: totalStake, balance: user.balance,
            round: database.wheelRound, mode, specials, winningMultiplier,
            net: payout - totalStake, history: database.wheelHistory.slice(0, 10)
          };
        });
        userDatabaseQueue = operation.catch((error) => console.error("Wheel database queue:", error.message));
        const outcome = await operation;
        sendJson(response, 200, outcome);
      } catch (error) {
        const status = error.message === "NOT_ENOUGH_BALANCE" ? 400 : error.message === "USER_NOT_FOUND" ? 404 : 400;
        const message = error.message === "NOT_ENOUGH_BALANCE" ? "Недостаточно монет для этой ставки." :
          error.message === "USER_NOT_FOUND" ? "Профиль не найден. Перезапусти приложение." :
          "Не удалось провести раунд. Проверь ставки и попробуй ещё раз.";
        sendJson(response, status, { error: message });
      }
      return;
    }
    sendJson(response, 405, { error: "Method Not Allowed" });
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
