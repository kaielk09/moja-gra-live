#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

APP_DIR="$HOME/mojagra-live"
PORT="${PORT:-8080}"
REPO_ZIP="https://codeload.github.com/kaielk09/moja-gra-live/zip/refs/heads/main"

say(){ printf '\n\033[1;36m[MOJA GRA LIVE]\033[0m %s\n' "$*"; }
fail(){ printf '\n\033[1;31m[BŁĄD]\033[0m %s\n' "$*" >&2; exit 1; }

command -v pkg >/dev/null 2>&1 || fail "Ten skrypt uruchom w aplikacji Termux."
say "Aktualizuję pakiety Termux…"
pkg update -y
pkg install -y nodejs-lts curl unzip cloudflared

command -v node >/dev/null 2>&1 || fail "Nie znaleziono Node.js."
command -v npm >/dev/null 2>&1 || fail "Nie znaleziono npm."
command -v cloudflared >/dev/null 2>&1 || fail "Nie znaleziono cloudflared. Sprawdź repozytorium pakietów Termux."

say "Pobieram aktualne pliki z GitHub…"
TMP_DIR="$HOME/.mojagra-live-download"
rm -rf "$TMP_DIR"
mkdir -p "$TMP_DIR"
curl -fL --retry 3 "$REPO_ZIP" -o "$TMP_DIR/repo.zip"
unzip -q "$TMP_DIR/repo.zip" -d "$TMP_DIR"
SOURCE_DIR="$TMP_DIR/moja-gra-live-main"
[ -f "$SOURCE_DIR/termux-server.js" ] || fail "Pobrane repozytorium nie zawiera termux-server.js."
[ -f "$SOURCE_DIR/index.html" ] || fail "Brakuje index.html."

mkdir -p "$APP_DIR"
cp "$SOURCE_DIR/index.html" "$SOURCE_DIR/termux-server.js" "$APP_DIR/"
cd "$APP_DIR"

say "Instaluję zależność serwera…"
npm install --no-save --no-package-lock ws

say "Sprawdzam lokalny serwer…"
PORT="$PORT" node termux-server.js &
SERVER_PID=$!
cleanup(){
  kill "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

for attempt in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null; then break; fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then fail "Serwer Node.js zakończył działanie. Sprawdź komunikat powyżej."; fi
  sleep 1
done
curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null || fail "Serwer nie odpowiedział na porcie $PORT."

say "Uruchamiam Cloudflare Tunnel. Poczekaj na adres https://…trycloudflare.com"
say "Nie zamykaj Termux — serwer i tunel działają tylko, gdy ten proces jest uruchomiony."
cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$PORT"
