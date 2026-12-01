# Wikirace

Wikipedia-Rennen mit Freunden: Alle starten im selben Artikel und müssen nur über Links den Zielartikel erreichen.

Läuft komplett ohne eigenen Server, also einfach über **GitHub Pages**.

## Funktionen
- **Lobbys** mit 4-stelligem Code oder Einladungslink (`?room=CODE`), bis zu 20 Spieler
- **Modi:** ⏱ *Auf Zeit* (wer zuerst ankommt, gewinnt – Runde sofort vorbei) und 🖱 *Wenigste Klicks* (Gleichstand → Zeit, Zeitlimit 3 / 5 / 10 / 15 / 30 Minuten)
- Artikel im **Original-Wikipedia-Design** (Vector 2022, echte Wikipedia-Styles)
- Deutsche oder englische Wikipedia
- Start/Ziel: selbst eingeben (mit Vorschlägen), zufällig aus bekannten Artikeln oder komplett zufällig
- Live-Rangliste, Countdown, „Zurück“ (zählt als Klick), Aufgeben, Ergebnis mit dem Weg jedes Spielers
- Neuladen der Seite (auch beim Host) mitten im Spiel ist kein Problem
- Läuft am Handy und am PC, hell/dunkel umschaltbar, Artikel nur senkrecht scrollbar (kein Zoomen/Verschieben)

## Online stellen (GitHub Pages)
1. Im Repository: **Settings → Pages**
2. *Source:* „Deploy from a branch“, Branch `main`, Ordner `/ (root)`, **Save**
3. Nach ca. 1 Minute läuft das Spiel unter `https://lennardoetker-star.github.io/Wikirace/`

## Als App installieren
- **iPhone/iPad (Safari):** Teilen → „Zum Home-Bildschirm“
- **Android (Chrome):** Auf der Startseite „Installieren“ tippen oder Menü ⋮ → „App installieren“

Dann startet Wikirace im Vollbild ohne Browserleiste. Die Seite steht fest (kein Verschieben, kein Zoomen), nur der Inhalt scrollt senkrecht.

## Wie funktioniert das ohne Server?
- Der Browser des **Hosts** verwaltet die Lobby (Einstellungen, Klicks, Zeiten, Rangliste).
- Die anderen verbinden sich per **WebRTC** direkt mit dem Host. Zum ersten Kennenlernen nutzt
  [PeerJS](https://peerjs.com) seinen kostenlosen öffentlichen Vermittlungsserver, danach läuft alles direkt.
- Die Artikel lädt jeder Browser selbst über die Wikipedia-API.

**Gut zu wissen:**
- Schließt der Host die Seite oder verlässt die Lobby, ist sie für alle beendet. Neuladen ist dagegen okay.
- In seltenen Fällen (manche Firmen-/Schulnetze) klappt die direkte Verbindung nicht. Dann hilft meist ein anderes WLAN oder mobiles Internet.

## Dateien
- `index.html`, `style.css` – Oberfläche
- `app.js` – Spielablauf im Browser, Wikipedia-Artikel laden und anzeigen
- `net.js` – Lobby-Logik des Hosts und Verbindung über PeerJS
- `articles.js` – bekannte Artikel für die Zufallsauswahl
