# Moja Gra LIVE — Roblox Avatar Rating

Ekran gry jest w `index.html` i można go opublikować przez GitHub Pages. Serwer TikTok LIVE działa lokalnie na komputerze.

## Uruchomienie serwera

Wymagany Node.js 20 lub nowszy.

```bash
npm install
```

Windows CMD:
```cmd
set TIKTOK_USERNAME=twoj_nick_tiktok
npm start
```

PowerShell:
```powershell
$env:TIKTOK_USERNAME="twoj_nick_tiktok"
npm start
```

Następnie otwórz stronę GitHub Pages repozytorium. Serwer nasłuchuje lokalnie na `127.0.0.1:8080` i nie udostępnia portu innym urządzeniom w sieci.

## Zgłoszenia z TikToka

Widz wpisuje na czacie sam nick Roblox, np. `Builder123`, albo `!skin Builder123`.

Ten sam nick może otrzymać maksymalnie **10 zaakceptowanych zgłoszeń w ruchomym oknie 5 minut**. Limit jest liczony osobno dla każdego nicku Roblox.

## VIP za prezent TikTok LIVE

Widz najpierw wpisuje swój nick Roblox na czacie. Następnie wysyła prezent o wartości co najmniej 1 monety. Serwer przypisuje VIP do ostatniego nicku Roblox zgłoszonego przez tego widza: awatar otrzymuje złotą ramkę, plakietkę VIP i trafia na początek kolejki. Wymaga to zdarzeń prezentów dostępnych w aktualnej wersji biblioteki TikTok LIVE. Testowy panel nicków nie przyznaje VIP.

## Punktacja

Wersja 1 stosuje jawne zasady punktacji na podstawie wyposażenia zwróconego przez Roblox: ubrania, dodatki, elementy awatara i różnorodność typów elementów. Nie jest to analiza estetyczna AI ani ocena osoby. Wynik to 1–5 gwiazdek.

## Ważne

- Nie wpisuj tokenów ani haseł do plików repozytorium.
- Połączenie TikTok LIVE wymaga publicznie dostępnego LIVE i zgodności biblioteki `tiktok-live-connector` z aktualnym TikTok.
- Panel testowy pozwala sprawdzić nick bez wysyłania wiadomości na LIVE.


## Kolejka i bezpieczeństwo

- Kolejka ma limit 50 oczekujących wpisów, aby nie rosła bez końca.
- Po pokazaniu awatara ekran wysyła potwierdzenie do serwera, a wpis jest usuwany z kolejki serwerowej.
- Prezent VIP jest przypisywany do konkretnego zgłoszenia widza, a nie tylko do samej nazwy nicku Roblox.
- Panel testowy i obsługa czatu korzystają z tej samej walidacji nicku i limitu.
