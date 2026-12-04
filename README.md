# Wikirace

Wikipedia-Rennen mit Freunden: Alle starten im selben Artikel und müssen nur über Links den Zielartikel erreichen.

Läuft komplett ohne eigenen Server, also einfach über **GitHub Pages**.

## Funktionen
- **Lobbys** mit 4-stelligem Code, Einladungslink (`?room=CODE`) oder **QR-Code zum Scannen**, bis zu 20 Spieler
- **Modi:** ⏱ *Auf Zeit* (wer zuerst ankommt, gewinnt – Runde sofort vorbei) und 🖱 *Wenigste Klicks* (Runde läuft, bis alle fertig sind oder das Zeitlimit von 3 / 5 / 10 / 15 / 30 Minuten abläuft; Gleichstand → Zeit)
- Artikel im **Original-Wikipedia-Design** (Vector 2022, echte Wikipedia-Styles) mit **Inhaltsverzeichnis** (PC: links, mitlaufend; Handy: Knopf neben der Überschrift)
- Jeder wählt **seine eigene Wikipedia** (Deutsch/Englisch) – Start und Ziel werden automatisch übersetzt, das Ankommen wird sprachübergreifend erkannt (Wikidata)
- Start/Ziel: selbst eingeben (mit Vorschlägen), zufällig aus bekannten Artikeln oder komplett zufällig
- Der Host kann Start & Ziel **für alle freigeben** – dann dürfen alle Mitspieler Artikel suchen und würfeln
- **Live-Anzeige** (vom Host einschaltbar): Im selben Artikel sieht man mit Namensschild, wo die anderen gerade lesen
- **Siegzähler** pro Lobby (Spielerliste und Siegerseite, vom Host zurücksetzbar)
- **Zufall mit Themen** (Musik, Film & Serie, Firmen, Stars, Städte & Länder, Politiker, Allgemein – mehrere gleichzeitig) – merkt sich, was schon dran war
- Start oder Ziel einzeln neu würfeln, einzelne Artikel **sperren**
- **Schwierigkeit** jeder Route aus dem Link-Netz von Wikipedia (kürzester Weg, Anzahl Wege), nach der Runde mit kürzestem möglichem Weg
- Live-Rangliste, Countdown, „Zurück“ (zählt als Klick), Aufgeben, Ergebnis mit dem Weg jedes Spielers
- Neuladen der Seite (auch beim Host) mitten im Spiel ist kein Problem
- Läuft am Handy und am PC, hell/dunkel umschaltbar, Artikel nur senkrecht scrollbar (kein Zoomen/Verschieben)

## Freunde
- Jeder hat einen eigenen **Freundescode** (6 Zeichen) – teilen per „Code teilen“ oder Link.
- Freunde hinzufügen: Code eingeben, Freundes-Link öffnen oder in der Lobby bei Mitspielern auf **➕ Freund** tippen.
- Die Freundesliste zeigt, wer online ist und wer in einer Lobby sitzt – ein Tipp auf **Beitreten** und man ist drin.
- In der Lobby kann man Freunde, die gerade online sind, **einladen** – sie bekommen ein Fenster zum Beitreten.
- Die Freundesliste ist auf dem Gerät gespeichert. Online ist man, solange die App offen ist.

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
