#!/bin/bash
# ╔═══════════════════════════════════════════════════════════╗
# ║  H.E.L.I.O.S – Installations-Skript für Raspberry Pi     ║
# ║  Getestet auf Raspberry Pi OS (Bookworm, 64-bit)          ║
# ╚═══════════════════════════════════════════════════════════╝

set -e

INSTALL_DIR="/opt/helios"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SERVICE_USER="helios"

echo ""
echo "  ╔═══════════════════════════════════════╗"
echo "  ║  H.E.L.I.O.S – Installation           ║"
echo "  ╚═══════════════════════════════════════╝"
echo ""

# Prüfe Root-Rechte
if [ "$EUID" -ne 0 ]; then
    echo "Bitte als root ausführen: sudo bash setup.sh"
    exit 1
fi

# ── 1. Systemabhängigkeiten ──────────────────────────────

echo "[1/6] Systemabhängigkeiten installieren…"
apt-get update -qq
apt-get install -y -qq \
    python3 python3-pip python3-venv \
    chromium-browser \
    unclutter \
    xdotool \
    x11-xserver-utils \
    > /dev/null 2>&1
echo "  ✓ Pakete installiert"

# ── 2. Benutzer erstellen ────────────────────────────────

echo "[2/6] Benutzer und Verzeichnisse einrichten…"
if ! id "$SERVICE_USER" &>/dev/null; then
    useradd -r -s /usr/sbin/nologin -d "$INSTALL_DIR" "$SERVICE_USER"
    echo "  ✓ Benutzer '$SERVICE_USER' erstellt"
else
    echo "  ✓ Benutzer '$SERVICE_USER' existiert bereits"
fi

# ── 3. Dateien kopieren ─────────────────────────────────

echo "[3/6] Dateien installieren…"
mkdir -p "$INSTALL_DIR"
cp -r "$SCRIPT_DIR"/* "$INSTALL_DIR/"
mkdir -p "$INSTALL_DIR/data"
mkdir -p "$INSTALL_DIR/static/uploads"
chown -R "$SERVICE_USER":"$SERVICE_USER" "$INSTALL_DIR"
echo "  ✓ Dateien nach $INSTALL_DIR kopiert"

# ── 4. Python-Umgebung ──────────────────────────────────

echo "[4/6] Python-Umgebung einrichten…"
cd "$INSTALL_DIR"
python3 -m venv venv
source venv/bin/activate
pip install --quiet -r requirements.txt
deactivate
chown -R "$SERVICE_USER":"$SERVICE_USER" "$INSTALL_DIR/venv"
echo "  ✓ Python-Umgebung eingerichtet"

# ── 5. Systemd-Service (Webserver) ──────────────────────

echo "[5/6] Systemd-Services einrichten…"
cat > /etc/systemd/system/helios.service << 'UNIT'
[Unit]
Description=H.E.L.I.O.S Signage-Server
After=network.target

[Service]
Type=simple
User=helios
Group=helios
WorkingDirectory=/opt/helios
ExecStart=/opt/helios/venv/bin/python3 /opt/helios/app.py
Restart=always
RestartSec=5
Environment=FLASK_ENV=production

[Install]
WantedBy=multi-user.target
UNIT

# ── 6. Kiosk-Autostart ──────────────────────────────────

echo "[6/6] Kiosk-Autostart einrichten…"

# Kiosk-Skript
cat > "$INSTALL_DIR/kiosk.sh" << 'KIOSK'
#!/bin/bash
# H.E.L.I.O.S Kiosk-Modus
# Wartet auf den Webserver, dann startet Chromium im Vollbild.

DISPLAY_URL="http://localhost:5000/display"

# Bildschirmschoner deaktivieren
export DISPLAY=:0
xset s off
xset s noblank
xset -dpms

# Mauszeiger verstecken
unclutter -idle 0.5 -root &

# Warten bis Server erreichbar
echo "Warte auf H.E.L.I.O.S-Server…"
until curl -s -o /dev/null -w "%{http_code}" "$DISPLAY_URL" | grep -q "200"; do
    sleep 2
done
echo "Server erreichbar – starte Chromium…"

# Alte Chromium-Session bereinigen (verhindert Crash-Dialog)
sed -i 's/"exited_cleanly":false/"exited_cleanly":true/' \
    ~/.config/chromium/Default/Preferences 2>/dev/null || true
sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/' \
    ~/.config/chromium/Default/Preferences 2>/dev/null || true

# Chromium im Kiosk-Modus starten
chromium-browser \
    --noerrdialogs \
    --disable-infobars \
    --disable-translate \
    --disable-features=TranslateUI \
    --disable-session-crashed-bubble \
    --disable-component-update \
    --check-for-update-interval=31536000 \
    --autoplay-policy=no-user-gesture-required \
    --kiosk \
    --incognito \
    "$DISPLAY_URL"
KIOSK
chmod +x "$INSTALL_DIR/kiosk.sh"

# Autostart-Eintrag für den Desktop-Benutzer (pi oder aktueller User)
DESKTOP_USER="${SUDO_USER:-pi}"
AUTOSTART_DIR="/home/$DESKTOP_USER/.config/autostart"
mkdir -p "$AUTOSTART_DIR"
cat > "$AUTOSTART_DIR/helios-kiosk.desktop" << DESKTOP
[Desktop Entry]
Type=Application
Name=H.E.L.I.O.S Kiosk
Exec=$INSTALL_DIR/kiosk.sh
X-GNOME-Autostart-enabled=true
DESKTOP
chown -R "$DESKTOP_USER":"$DESKTOP_USER" "$AUTOSTART_DIR"

echo "  ✓ Services und Autostart eingerichtet"

# ── Aktivieren und starten ───────────────────────────────

systemctl daemon-reload
systemctl enable helios.service
systemctl start helios.service

echo ""
echo "  ╔═══════════════════════════════════════════════╗"
echo "  ║  Installation abgeschlossen!                   ║"
echo "  ╠═══════════════════════════════════════════════╣"
echo "  ║                                                ║"
echo "  ║  Verwaltung:  http://$(hostname -I | awk '{print $1}'):5000/admin  ║"
echo "  ║  Anzeige:     http://$(hostname -I | awk '{print $1}'):5000/display ║"
echo "  ║                                                ║"
echo "  ║  Der Kiosk-Modus startet automatisch           ║"
echo "  ║  beim nächsten Neustart des Pi.                 ║"
echo "  ║                                                ║"
echo "  ║  Zum sofortigen Start:                          ║"
echo "  ║  sudo -u $DESKTOP_USER $INSTALL_DIR/kiosk.sh & ║"
echo "  ╚═══════════════════════════════════════════════╝"
echo ""
