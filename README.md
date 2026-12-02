# H.E.L.I.O.S

**HTML · Echtzeit · Livescreen · Inhalts-Organisation · Signage-Steuerung**

> **VibeCoded** – Dieses Projekt wurde vollständig mit KI (Claudet, Anthropic) entwickelt. Der gesamte Code wurde durch Prompts generiert und im Dialog mit Claude iteriert. Kein Code wurde manuell geschrieben.

Ein leichtgewichtiger Signage- und Display-Manager für Raspberry Pi mit Web-Verwaltungsoberfläche und Multi-Instanz-Unterstützung. Ersatz für FullPageOS.

Zeigt Webseiten, Bilder, Videos und Textnachrichten rotierend auf Bildschirmen an. Die Verwaltung erfolgt bequem über eine Weboberfläche von jedem Gerät im Netzwerk. Mehrere Displays können als Master/Slave verbunden und zentral gesteuert werden.

![Python](https://img.shields.io/badge/Python-3.10+-blue)
![Flask](https://img.shields.io/badge/Flask-3.0+-green)
![License](https://img.shields.io/badge/License-MIT-yellow)
![VibeCoded](https://img.shields.io/badge/VibeCoded-with_Claudet-blueviolet)

## Features

- **Webseiten rotieren** – Monitoring-Dashboards, Newsseiten etc. werden automatisch im Wechsel angezeigt
- **Medien anzeigen** – Bilder und Videos können hochgeladen und in die Rotation eingebunden werden
- **Textnachrichten** – Vollbild-Mitteilungen für Ankündigungen, Hinweise etc.
- **Fernsteuerung** – Pause, Weiter, Zurück, Bildschirm ein/aus über die Weboberfläche
- **Live-Vorschau** – Im Dashboard wird live angezeigt, was gerade auf dem Bildschirm zu sehen ist
- **Multi-Instanz** – Mehrere Pis verbinden: ein Master synchronisiert seine Playlist auf Slaves (Mirror-Modus) oder jede Instanz läuft unabhängig
- **Systemübersicht** – IP, CPU-Temperatur, Speicher, Festplatte direkt einsehbar
- **PIN-Schutz** – Optionaler PIN für die Verwaltungsoberfläche
- **Zeitplan** – Bildschirm automatisch zu festen Zeiten ein-/ausschalten
- **Drag & Drop** – Inhalte per Drag & Drop in der gewünschten Reihenfolge sortieren
- **Offline-fähig** – Keine externen CDNs, Fonts oder APIs. Läuft komplett lokal

## Screenshots

Die Verwaltungsoberfläche im Navy-Blue-Design:

| Übersicht | Inhalte | Instanzen | Einstellungen |
|-----------|---------|-----------|---------------|
| Dashboard mit Live-Vorschau, Stats und Steuerung | Inhalte verwalten, sortieren, aktivieren | Multi-Instanz: Master/Slave verbinden | Anzeige, Uhr, Zeitplan, Sicherheit |

## Architektur

```
helios/
├── app.py                 # Flask-Webserver (Backend + REST-API)
├── database.py            # SQLite-Datenbank (helios.db)
├── requirements.txt       # Python-Abhängigkeiten (Flask)
├── setup.sh               # Installations-Skript für Raspberry Pi
├── static/
│   ├── css/
│   │   ├── admin.css      # Verwaltungsoberfläche
│   │   └── display.css    # Anzeige-Seite (Kiosk)
│   ├── js/
│   │   ├── admin.js       # Verwaltungslogik + Instanzen-Management
│   │   └── display.js     # Rotationslogik + Inhaltsanzeige
│   └── uploads/           # Hochgeladene Bilder/Videos
├── templates/
│   ├── admin.html         # Verwaltungsoberfläche
│   ├── display.html       # Anzeige (wird im Kiosk gezeigt)
│   └── login.html         # PIN-Anmeldung
└── data/
    └── helios.db          # SQLite-Datenbank (wird automatisch erstellt)
```

### Ablauf

1. Der Flask-Webserver (`app.py`) läuft als systemd-Service auf Port 5000
2. Die **Anzeige-Seite** (`/display`) läuft in Chromium im Kiosk-Modus (Vollbild)
3. Die Anzeige pollt alle 5 Sekunden die Playlist vom Server und rotiert durch die aktiven Inhalte
4. Die **Verwaltung** (`/admin`) ist von jedem Gerät im Netzwerk über `http://<pi-ip>:5000/admin` erreichbar
5. Inhalte, Einstellungen und Reihenfolge werden in einer lokalen SQLite-Datenbank gespeichert

### Inhaltstypen

| Typ | Beschreibung |
|-----|-------------|
| **Webseite (URL)** | Wird in einem Vollbild-Iframe angezeigt – ideal für Monitoring-Dashboards |
| **Bild** | PNG, JPG, GIF, SVG, WebP – direkt hochladbar |
| **Video** | MP4, WebM, OGG – wird automatisch abgespielt, nächster Inhalt nach Ende |
| **Text** | Vollbild-Mitteilung mit anpassbarer Hintergrund- und Textfarbe |

### Multi-Instanz (Master/Slave)

HELIOS unterstützt den Betrieb mit mehreren Raspberry Pis:

- **Master** – Verwaltet die Inhalte und synchronisiert sie an verbundene Instanzen
- **Mirror-Modus** – Die Slave-Instanz übernimmt die komplette Playlist vom Master
- **Unabhängig** – Jede Instanz behält ihre eigene Playlist, kann aber trotzdem vom Master aus überwacht und gesteuert werden

**Einrichtung:**

1. HELIOS auf beiden Pis installieren
2. Auf dem Master: unter **Instanzen** die IP/den Hostnamen des Slaves eintragen
3. Sync-Modus wählen: **Mirror** (Playlist wird übernommen) oder **Unabhängig** (nur Überwachung)
4. Optional: Sync-Token auf beiden Instanzen identisch setzen (unter Einstellungen) für authentifizierte Kommunikation

Der Master sendet die Playlist inkl. vollständiger URLs für lokale Medien (Bilder/Videos), sodass der Slave diese direkt vom Master lädt.

## Installation

### Raspberry Pi (Empfohlen)

**Voraussetzungen:**
- Raspberry Pi 3B+ oder neuer
- Raspberry Pi OS mit Desktop (Bookworm empfohlen)
- Bildschirm über HDMI

**Installation:**

```bash
git clone https://github.com/M0nkeynaut/H.E.L.I.O.S.git
cd helios
sudo bash setup.sh
```

Das Skript:
- Installiert Python3, Chromium, unclutter und weitere Pakete
- Erstellt einen `helios`-Systembenutzer
- Kopiert Dateien nach `/opt/helios`
- Richtet eine Python-Virtualenv ein
- Erstellt und startet den systemd-Service `helios.service`
- Richtet den Kiosk-Autostart ein (Chromium im Vollbild)

**Nach der Installation:**
- Verwaltung: `http://<pi-ip>:5000/admin`
- Der Kiosk-Modus startet beim nächsten Neustart automatisch

**Dienst verwalten:**
```bash
sudo systemctl status helios      # Status
sudo systemctl restart helios     # Neustarten
sudo systemctl stop helios        # Stoppen
journalctl -u helios -f           # Logs anzeigen
```

### Linux (allgemein)

Zum Testen oder als Server ohne Kiosk-Modus. Python 3.10+ wird benötigt.

**Debian/Ubuntu:**
```bash
sudo apt install python3 python3-pip python3-venv
```

**Fedora:**
```bash
sudo dnf install python3 python3-pip python3-virtualenv
```

**Arch Linux:**
```bash
sudo pacman -S python python-pip python-virtualenv
```

**Dann:**
```bash
git clone https://github.com/M0nkeynaut/H.E.L.I.O.S.git
cd helios
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

python3 app.py
```

Verwaltung dann unter `http://localhost:5000/admin`, Anzeige unter `http://localhost:5000/display`.

### Windows

Zum Testen (Python 3.10+ muss installiert sein):

```powershell
git clone https://github.com/M0nkeynaut/H.E.L.I.O.S.git
cd helios
python -m venv venv
.\venv\Scripts\activate
pip install -r requirements.txt

python app.py
```

### Docker (optional)

Ein Dockerfile ist aktuell nicht enthalten, lässt sich aber einfach erstellen:

```dockerfile
FROM python:3.12-slim
WORKDIR /app
COPY . .
RUN pip install --no-cache-dir -r requirements.txt
RUN mkdir -p data static/uploads
EXPOSE 5000
CMD ["python3", "app.py"]
```

### Proxmox (LXC-Container)

Für eine zentrale Instanz, die von mehreren Displays genutzt wird:

**Container erstellen:**
- Template: `debian-12-standard` (oder Ubuntu 22.04)
- Ressourcen: 1 CPU, 512 MB RAM, 4 GB Disk
- Netzwerk: Bridge (DHCP oder statische IP)

**Im Container:**
```bash
apt update && apt install -y python3 python3-pip python3-venv git

cd /opt
git clone https://github.com/M0nkeynaut/H.E.L.I.O.S.git
cd helios

python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

# systemd-Service erstellen
cat > /etc/systemd/system/helios.service << 'EOF'
[Unit]
Description=H.E.L.I.O.S Signage-Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/helios
ExecStart=/opt/helios/venv/bin/python3 /opt/helios/app.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now helios
```

Jedes Display öffnet dann `http://<container-ip>:5000/display` im Browser (Kiosk-Modus).

> **Hinweis:** Bei der LXC-Variante entfällt der Kiosk-Teil auf dem Server. Alternativ kann jeder Pi eine eigene HELIOS-Instanz haben und per Multi-Instanz-Funktion vom LXC-Master synchronisiert werden.

## Mitwirkende

- [M0nkeynaut](https://github.com/M0nkeynaut): Idee, Anforderungen, Tests
- [Claudet](https://claude.ai) (Anthropic): Code und Dokumentation

## VibeCoded

Dieses Projekt wurde vollständig durch **Vibe Coding** mit [Claudet](https://claude.ai) (Anthropic) erstellt. Das bedeutet:

- Der gesamte Code wurde durch KI generiert
- Die Entwicklung erfolgte im Dialog: Idee beschreiben → Code generieren → testen → iterieren
- Kein Code wurde manuell geschrieben
- Verwendet wurde [Claude Code](https://claude.com/claude-code) (CLI)

> **Hinweis:** VibeCoded-Projekte können Fehler enthalten oder nicht allen Best Practices folgen. Code-Reviews und Tests vor dem produktiven Einsatz werden empfohlen.

## Lizenz

MIT License – siehe [LICENSE](LICENSE).

---

*Vibe-codet mit [Claudet](https://claude.ai) (Anthropic).*
