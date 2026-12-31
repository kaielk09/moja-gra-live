const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const WebSocket = require("ws");

const PORT = Number(process.env.PORT || 8080);
const ROOT = __dirname;
const LIMIT = 10;
const WINDOW_MS = 5 * 60 * 1000;
const VIP_GIFT_COINS = 1;
const submissions = new Map();
const clients = new Set();
const queue = [];
const recentNickByViewer = new Map();

function broadcast(data) {
  const message = JSON.stringify(data);
  for (const client of clients) if (client.readyState === WebSocket.OPEN) client.send(message);
}
function nickname(value) {
  return String(value || "").trim().replace(/^@/, "").replace(/[^a-zA-Z0-9_]/g, "").slice(0, 20);
}
function reserveLimit(name) {
  const key = name.toLowerCase(), now = Date.now();
  const recent = (submissions.get(key) || []).filter(t => now - t < WINDOW_MS);
  if (recent.length >= LIMIT) {
    submissions.set(key, recent);
    return { ok: false, wait: WINDOW_MS - (now - recent[0]) };
  }
  recent.push(now);
  submissions.set(key, recent);
  return { ok: true, timestamp: now, remaining: LIMIT - recent.length };
}
async function findUser(name) {
  const r = await fetch("https://users.roblox.com/v1/usernames/users", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ usernames: [name], excludeBannedUsers: true })
  });
  if (!r.ok) throw new Error("Roblox chwilowo nie odpowiada.");
  const j = await r.json();
  if (!j.data?.[0]) throw new Error("Nie znaleziono takiego nicku Roblox.");
  return j.data[0];
}
async function avatarFor(id) {
  const [a, t] = await Promise.all([
    fetch("https://avatar.roblox.com/v1/users/" + id + "/avatar"),
    fetch("https://thumbnails.roblox.com/v1/users/avatar?userIds=" + id + "&size=420x420&format=Png&isCircular=false")
  ]);
  if (!a.ok || !t.ok) throw new Error("Nie udało się pobrać awatara Roblox.");
  const avatar = await a.json(), thumb = await t.json();
  const assets = Array.isArray(avatar.assets) ? avatar.assets : [];
  const types = assets.map(x => String(x.assetType?.name || "").toLowerCase());
  const count = parts => types.filter(x => parts.some(p => x.includes(p))).length;
  const clothing = Math.min(5, count(["shirt", "pants", "tshirt", "classicshirt", "classicpants"]));
  const accessories = Math.min(5, count(["accessory", "hat", "hair", "face", "neck", "shoulder", "front", "back", "waist"]));
  const body = Math.min(5, count(["head", "torso", "arm", "leg", "face"]));
  const variety = Math.min(5, new Set(types).size);
  const breakdown = {
    ubrania: Math.max(1, Math.min(5, clothing + (clothing >= 2 ? 1 : 0))),
    dodatki: Math.max(1, accessories),
    elementyAwatara: Math.max(1, body),
    różnorodność: Math.max(1, variety)
  };
  const stars = Math.max(1, Math.min(5, Math.round(Object.values(breakdown).reduce((a,b)=>a+b,0)/4)));
  return { thumbnail: thumb.data?.[0]?.imageUrl || "", rigType: avatar.playerAvatarType || "R15", stars, breakdown, itemCount: assets.length };
}
async function submit(raw, viewer) {
  const name = nickname(raw);
  if (name.length < 3) return broadcast({type:"notice",message:"Nick Roblox musi mieć co najmniej 3 znaki."});
  const limit = reserveLimit(name);
  if (!limit.ok) return broadcast({type:"limited",message:"@" + name + ": limit 10 zgłoszeń na 5 minut został wykorzystany."});
  broadcast({type:"notice",message:"Sprawdzam awatar @" + name + "…"});
  try {
    const user = await findUser(name), avatar = await avatarFor(user.id);
    if (queue.length >= 50) throw new Error("Kolejka jest pełna. Spróbuj ponownie później.");
    const entry = {
      id: user.id + "-" + randomUUID(), username: user.name, userId: user.id,
      profileUrl: "https://www.roblox.com/users/" + user.id + "/profile",
      source: "test-chat", tiktokUser: viewer, vip: false, ...avatar,
      displayName: user.displayName || user.name, createdAt: Date.now()
    };
    queue.push(entry);
    recentNickByViewer.set(viewer.toLowerCase(), entry.id);
    broadcast({type:"submission",entry,remaining:limit.remaining});
    broadcast({type:"snapshot",queue});
  } catch (e) {
    const key=name.toLowerCase();
    submissions.set(key,(submissions.get(key)||[]).filter(t=>t!==limit.timestamp));
    broadcast({type:"notice",message:"@" + name + ": " + e.message});
  }
}
function gift(viewer, coins = 1) {
  const id = recentNickByViewer.get(String(viewer || "").toLowerCase());
  const i = queue.findIndex(x => x.id === id);
  if (i < 0) return broadcast({type:"notice",message:"Najpierw wyślij nick Roblox na czacie testowym, a potem prezent."});
  const amount = Math.max(1, Number(coins) || 1);
  const vipTier = amount >= 100 ? "ultra" : amount >= 10 ? "mega" : "vip";
  const [entry] = queue.splice(i,1);
  entry.vip = true; entry.vipTier = vipTier;
  queue.unshift(entry);
  const tierName = vipTier === "ultra" ? "ULTRA VIP" : vipTier === "mega" ? "MEGA VIP" : "VIP";
  broadcast({type:"vip",entry,message:"✦ " + tierName + "! @" + entry.username + " — prezent " + amount + " monet. Awatar wskakuje na początek kolejki."});
  broadcast({type:"snapshot",queue});
}
const server = http.createServer((req,res) => {
  const pathname = new URL(req.url,"http://localhost").pathname;
  if (pathname === "/health") {
    res.writeHead(200,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});
    return res.end(JSON.stringify({ok:true,mode:"browser-test",queueLength:queue.length}));
  }
  if (pathname !== "/" && pathname !== "/index.html") {
    res.writeHead(404); return res.end("Not found");
  }
  fs.readFile(path.join(ROOT,"index.html"),(err,data)=>{
    if(err){res.writeHead(500);return res.end("Brak index.html");}
    res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});
    res.end(data);
  });
});
const wss = new WebSocket.Server({server});
wss.on("connection",ws=>{
  clients.add(ws);
  ws.send(JSON.stringify({type:"status",status:"test_mode"}));
  ws.send(JSON.stringify({type:"snapshot",queue}));
  ws.on("message",raw=>{
    let d; try{d=JSON.parse(raw.toString())}catch{return}
    if(d.type==="test_chat"){
      const viewer=String(d.viewer||"Viewer").trim().slice(0,32);
      const message=String(d.message||"").trim().slice(0,100);
      if(!viewer || !message) return;
      broadcast({type:"chat_message",viewer,message});
      const match=message.match(/^(?:!skin\s+|!ocen\s+)?@?([a-zA-Z0-9_]{3,20})$/i);
      if(match) submit(match[1],viewer);
    }
    if(d.type==="test_gift"){
      const viewer=String(d.viewer||"").trim().slice(0,32);
      const coins=Math.max(1,Math.min(10000,Number(d.coins)||1));
      broadcast({type:"chat_message",viewer,message:"🎁 Prezent testowy ("+coins+" monet)"});
      gift(viewer,coins);
    }
    if(d.type==="played" && typeof d.id==="string"){
      const i=queue.findIndex(x=>x.id===d.id);
      if(i>=0) {
        queue.splice(i,1);
        broadcast({type:"snapshot",queue});
      }
    }
  });
  ws.on("close",()=>clients.delete(ws));
});
server.listen(PORT,"127.0.0.1",()=>console.log("MOJA GRA LIVE TEST: http://127.0.0.1:"+PORT));
