const http = require("node:http");
const { URL } = require("node:url");
const { randomUUID } = require("node:crypto");
const WebSocket = require("ws");
const { TikTokLiveConnection, WebcastEvent } = require("tiktok-live-connector");

const PORT = Number(process.env.PORT || 8080);
const TIKTOK_USERNAME = (process.env.TIKTOK_USERNAME || "").replace(/^@/, "").trim();
const LIMIT = 10;
const WINDOW_MS = 5 * 60 * 1000;
const submissions = new Map();
const clients = new Set();
const queue = [];
const recentNickByTiktokUser = new Map();
const VIP_GIFT_COINS = 1;
let liveConnection = null;
let liveStatus = "offline";

function sendAll(payload) {
  const message = JSON.stringify(payload);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.send(message);
  }
}

function cleanNickname(value) {
  return String(value || "").trim().replace(/^@/, "").replace(/[^a-zA-Z0-9_]/g, "").slice(0, 20);
}

function checkLimit(username) {
  const now = Date.now();
  const key = username.toLowerCase();
  const recent = (submissions.get(key) || []).filter(time => now - time < WINDOW_MS);
  if (recent.length >= LIMIT) {
    submissions.set(key, recent);
    return { allowed: false, remaining: 0, waitMs: WINDOW_MS - (now - recent[0]), timestamp: null };
  }
  recent.push(now);
  submissions.set(key, recent);
  return { allowed: true, remaining: LIMIT - recent.length, waitMs: 0, timestamp: now };
}

async function robloxUser(username) {
  const response = await fetch("https://users.roblox.com/v1/usernames/users", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: true })
  });
  if (!response.ok) throw new Error("Roblox chwilowo nie odpowiada.");
  const data = await response.json();
  if (!data.data || !data.data[0]) throw new Error("Nie znaleziono takiego nicku Roblox.");
  return data.data[0];
}

async function getAvatar(userId) {
  const [avatarResponse, thumbResponse] = await Promise.all([
    fetch(`https://avatar.roblox.com/v1/users/${userId}/avatar`),
    fetch(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${userId}&size=420x420&format=Png&isCircular=false`)
  ]);
  if (!avatarResponse.ok || !thumbResponse.ok) throw new Error("Nie udało się pobrać awatara Roblox.");
  const avatar = await avatarResponse.json();
  const thumbs = await thumbResponse.json();
  const assets = Array.isArray(avatar.assets) ? avatar.assets : [];
  const types = assets.map(item => String(item.assetType?.name || "").toLowerCase());
  const count = pattern => types.filter(type => pattern.some(part => type.includes(part))).length;

  const clothing = Math.min(5, count(["shirt", "pants", "tshirt", "classicshirt", "classicpants"]));
  const accessories = Math.min(5, count(["accessory", "hat", "hair", "face", "neck", "shoulder", "front", "back", "waist"]));
  const avatarParts = Math.min(5, count(["head", "torso", "arm", "leg", "face"]));
  const variety = Math.min(5, new Set(types).size);

  // Przejrzysta punktacja oparta na wyposażeniu awatara, a nie na AI ani ocenie wyglądu osoby.
  const breakdown = {
    ubrania: Math.max(1, Math.min(5, clothing + (clothing >= 2 ? 1 : 0))),
    dodatki: Math.max(1, accessories),
    elementyAwatara: Math.max(1, avatarParts),
    różnorodność: Math.max(1, variety)
  };
  const average = Object.values(breakdown).reduce((sum, score) => sum + score, 0) / 4;
  const stars = Math.max(1, Math.min(5, Math.round(average)));
  return {
    thumbnail: thumbs.data?.[0]?.imageUrl || "",
    rigType: avatar.playerAvatarType || "R15",
    stars,
    breakdown,
    itemCount: assets.length
  };
}

async function submitNickname(rawNickname, source = "chat", tiktokUser = "") {
  const username = cleanNickname(rawNickname);
  if (username.length < 3) {
    sendAll({ type: "notice", message: "Nick Roblox musi mieć co najmniej 3 znaki." });
    return;
  }
  const limit = checkLimit(username);
  if (!limit.allowed) {
    sendAll({ type: "limited", username, message: `@${username}: limit 10 zgłoszeń na 5 minut został wykorzystany.` });
    return;
  }

  sendAll({ type: "notice", message: `Sprawdzam awatar @${username}…` });
  try {
    const user = await robloxUser(username);
    const avatar = await getAvatar(user.id);
    const entry = {
      id: `${user.id}-${randomUUID()}`,
      username: user.name,
      userId: user.id,
      profileUrl: `https://www.roblox.com/users/${user.id}/profile`,
      source,
      tiktokUser,
      vip: false,
      ...avatar,
      displayName: user.displayName || user.name,
      createdAt: Date.now()
    };
    if (queue.length >= 50) {
      const key = username.toLowerCase();
      submissions.set(key, (submissions.get(key) || []).filter(time => time !== limit.timestamp));
      sendAll({ type: "notice", message: "Kolejka jest pełna. Spróbuj ponownie za chwilę." });
      return;
    }
    queue.push(entry);
    if (tiktokUser) recentNickByTiktokUser.set(tiktokUser.toLowerCase(), entry.id);
    sendAll({ type: "submission", entry, remaining: limit.remaining });
  } catch (error) {
    const key = username.toLowerCase();
    submissions.set(key, (submissions.get(key) || []).filter(time => time !== limit.timestamp));
    sendAll({ type: "notice", message: `@${username}: ${error.message}` });
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    return res.end(JSON.stringify({ ok: true, liveStatus, queueLength: queue.length }));
  }
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" });
  res.end("Moja Gra LIVE server is running. Open index.html in your browser.");
});

const wss = new WebSocket.Server({ server });
wss.on("connection", socket => {
  clients.add(socket);
  socket.send(JSON.stringify({ type: "status", status: liveStatus, username: TIKTOK_USERNAME }));
  socket.on("message", raw => {
    try {
      const data = JSON.parse(raw.toString());
      if (data.type === "test" && typeof data.username === "string") submitNickname(data.username, "test");
      if (data.type === "played" && typeof data.id === "string") {
        const index = queue.findIndex(entry => entry.id === data.id);
        if (index >= 0) queue.splice(index, 1);
      }
    } catch {}
  });
  socket.on("close", () => clients.delete(socket));
});

async function startTikTok() {
  if (!TIKTOK_USERNAME) {
    liveStatus = "needs_username";
    console.log("Set TIKTOK_USERNAME to connect a LIVE account.");
    return;
  }
  try {
    liveConnection = new TikTokLiveConnection(TIKTOK_USERNAME);
    await liveConnection.connect();
    liveStatus = "connected";
    sendAll({ type: "status", status: liveStatus, username: TIKTOK_USERNAME });
    console.log(`Connected to @${TIKTOK_USERNAME}`);
    liveConnection.on(WebcastEvent.CHAT, data => {
      const text = String(data.comment || "").trim();
      // Akceptujemy sam nick lub format: !skin nick / !ocen nick.
      const match = text.match(/^(?:!skin\s+|!ocen\s+)?@?([a-zA-Z0-9_]{3,20})$/i);
      const tiktokUser = String(data.user?.uniqueId || data.uniqueId || "").trim();
      if (match) submitNickname(match[1], "tiktok", tiktokUser);
    });
    liveConnection.on(WebcastEvent.GIFT, data => {
      const tiktokUser = String(data.user?.uniqueId || data.uniqueId || "").trim();
      const gift = data.giftDetails || data.gift || {};
      const coins = Number(gift.diamondCount ?? data.diamondCount ?? 0);
      const repeatEnd = data.repeatEnd === true || data.repeatEnd === 1 || Number(data.repeatCount || 1) === 1;
      if (!tiktokUser || coins < VIP_GIFT_COINS || !repeatEnd) return;
      const entryId = recentNickByTiktokUser.get(tiktokUser.toLowerCase());
      if (!entryId) {
        sendAll({ type: "notice", message: `@${tiktokUser}: najpierw wpisz swój nick Roblox na czacie, a potem wyślij prezent za co najmniej 1 monetę.` });
        return;
      }
      const index = queue.findIndex(entry => entry.id === entryId);
      if (index < 0) {
        sendAll({ type: "notice", message: `@${tiktokUser}: Twoje zgłoszenie jest już ocenione lub nie ma go w kolejce.` });
        return;
      }
      const [entry] = queue.splice(index, 1);
      const vipTier = coins >= 100 ? "ultra" : coins >= 10 ? "mega" : "vip";
      entry.vip = true;
      entry.vipTier = vipTier;
      queue.unshift(entry);
      const tierName = vipTier === "ultra" ? "ULTRA VIP" : vipTier === "mega" ? "MEGA VIP" : "VIP";
      sendAll({ type: "vip", entry, message: `✦ ${tierName}! @${entry.username} — prezent za ${coins} monet. Awatar wskakuje na początek kolejki.` });
    });
    liveConnection.on("disconnected", () => {
      liveStatus = "offline";
      sendAll({ type: "status", status: liveStatus, username: TIKTOK_USERNAME });
    });
  } catch (error) {
    liveStatus = "offline";
    console.error("TikTok connection failed:", error.message);
    sendAll({ type: "status", status: liveStatus, username: TIKTOK_USERNAME, error: error.message });
  }
}

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Moja Gra LIVE server: http://localhost:${PORT}`);
  startTikTok();
});
