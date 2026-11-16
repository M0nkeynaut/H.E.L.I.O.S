#!/usr/bin/env python3
"""H.E.L.I.O.S – HTML Echtzeit Livescreen Inhalts-Organisation & Signage-Steuerung."""

import os
import subprocess
import platform
import shutil
import json
from datetime import datetime
from functools import wraps
from urllib.parse import urljoin

from flask import (
    Flask, render_template, request, jsonify, redirect,
    url_for, send_from_directory, session, abort
)
from werkzeug.utils import secure_filename
import urllib.request
import urllib.error

from database import get_db, init_db, get_settings, get_setting, set_setting

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(__name__)
app.secret_key = os.urandom(24)
app.config['UPLOAD_FOLDER'] = os.path.join(BASE_DIR, 'static', 'uploads')
app.config['MAX_CONTENT_LENGTH'] = 500 * 1024 * 1024

ALLOWED_IMAGE_EXT = {'png', 'jpg', 'jpeg', 'gif', 'bmp', 'svg', 'webp'}
ALLOWED_VIDEO_EXT = {'mp4', 'webm', 'ogg'}
ALLOWED_EXTENSIONS = ALLOWED_IMAGE_EXT | ALLOWED_VIDEO_EXT

os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)


# ── Auth ──────────────────────────────────────────────────────────────

def pin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        conn = get_db()
        pin = get_setting(conn, 'admin_pin', '')
        conn.close()
        if pin and not session.get('authenticated'):
            if request.is_json or request.path.startswith('/api/'):
                return jsonify({'error': 'PIN erforderlich'}), 401
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated


def token_required(f):
    """Auth for inter-instance API calls."""
    @wraps(f)
    def decorated(*args, **kwargs):
        conn = get_db()
        token = get_setting(conn, 'sync_token', '')
        conn.close()
        if token:
            provided = request.headers.get('X-Helios-Token', '')
            if provided != token:
                return jsonify({'error': 'Ungültiges Token'}), 403
        return f(*args, **kwargs)
    return decorated


# ── Helpers ───────────────────────────────────────────────────────────

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def detect_file_type(filename):
    ext = filename.rsplit('.', 1)[1].lower()
    if ext in ALLOWED_IMAGE_EXT:
        return 'image'
    if ext in ALLOWED_VIDEO_EXT:
        return 'video'
    return None


def get_system_info():
    info = {
        'hostname': platform.node(),
        'platform': platform.platform(),
        'python': platform.python_version(),
    }
    try:
        result = subprocess.run(
            ['hostname', '-I'], capture_output=True, text=True, timeout=5
        )
        info['ip'] = result.stdout.strip().split()[0] if result.stdout.strip() else 'unbekannt'
    except Exception:
        info['ip'] = 'unbekannt'

    try:
        with open('/sys/class/thermal/thermal_zone0/temp') as f:
            info['cpu_temp'] = round(int(f.read().strip()) / 1000, 1)
    except Exception:
        info['cpu_temp'] = None

    try:
        result = subprocess.run(['uptime', '-p'], capture_output=True, text=True, timeout=5)
        info['uptime'] = result.stdout.strip()
    except Exception:
        info['uptime'] = 'unbekannt'

    try:
        usage = shutil.disk_usage('/')
        info['disk_total_gb'] = round(usage.total / (1024 ** 3), 1)
        info['disk_used_gb'] = round(usage.used / (1024 ** 3), 1)
        info['disk_free_gb'] = round(usage.free / (1024 ** 3), 1)
        info['disk_percent'] = round(usage.used / usage.total * 100, 1)
    except Exception:
        pass

    try:
        with open('/proc/meminfo') as f:
            lines = f.readlines()
        mem = {}
        for line in lines:
            parts = line.split()
            if parts[0] in ('MemTotal:', 'MemAvailable:'):
                mem[parts[0].rstrip(':')] = int(parts[1])
        if 'MemTotal' in mem and 'MemAvailable' in mem:
            info['mem_total_mb'] = round(mem['MemTotal'] / 1024)
            info['mem_used_mb'] = round((mem['MemTotal'] - mem['MemAvailable']) / 1024)
            info['mem_percent'] = round(
                (mem['MemTotal'] - mem['MemAvailable']) / mem['MemTotal'] * 100, 1
            )
    except Exception:
        pass

    return info


def remote_request(host, port, path, method='GET', data=None):
    """Send an HTTP request to another HELIOS instance."""
    url = f'http://{host}:{port}{path}'
    headers = {'Content-Type': 'application/json'}

    conn = get_db()
    token = get_setting(conn, 'sync_token', '')
    conn.close()
    if token:
        headers['X-Helios-Token'] = token

    body = json.dumps(data).encode() if data else None
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read().decode())
    except Exception as e:
        raise ConnectionError(str(e))


# ── Pages ─────────────────────────────────────────────────────────────

@app.route('/')
def index():
    return redirect(url_for('admin'))


@app.route('/login', methods=['GET', 'POST'])
def login():
    conn = get_db()
    pin = get_setting(conn, 'admin_pin', '')
    conn.close()
    if not pin:
        session['authenticated'] = True
        return redirect(url_for('admin'))
    if request.method == 'POST':
        if request.form.get('pin') == pin:
            session['authenticated'] = True
            return redirect(url_for('admin'))
        return render_template('login.html', error='Falscher PIN')
    return render_template('login.html')


@app.route('/logout')
def logout():
    session.pop('authenticated', None)
    return redirect(url_for('login'))


@app.route('/admin')
@pin_required
def admin():
    return render_template('admin.html')


@app.route('/display')
def display():
    return render_template('display.html')


# ── API: Content ──────────────────────────────────────────────────────

@app.route('/api/content', methods=['GET'])
def api_content_list():
    conn = get_db()
    rows = conn.execute(
        'SELECT * FROM content ORDER BY position ASC, id ASC'
    ).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route('/api/content', methods=['POST'])
@pin_required
def api_content_create():
    data = request.get_json()
    if not data or not data.get('title') or not data.get('source'):
        return jsonify({'error': 'Titel und Quelle sind Pflichtfelder'}), 400

    content_type = data.get('type', 'url')
    if content_type not in ('url', 'image', 'video', 'text'):
        return jsonify({'error': 'Ungültiger Typ'}), 400

    conn = get_db()
    max_pos = conn.execute('SELECT COALESCE(MAX(position), -1) FROM content').fetchone()[0]

    conn.execute(
        '''INSERT INTO content (type, title, source, duration, position, enabled, bg_color, text_color)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)''',
        (
            content_type,
            data['title'],
            data['source'],
            int(data.get('duration', get_setting(conn, 'default_duration', '30'))),
            max_pos + 1,
            1 if data.get('enabled', True) else 0,
            data.get('bg_color', '#000000'),
            data.get('text_color', '#ffffff'),
        )
    )
    conn.commit()
    item_id = conn.execute('SELECT last_insert_rowid()').fetchone()[0]
    item = conn.execute('SELECT * FROM content WHERE id = ?', (item_id,)).fetchone()
    conn.close()
    return jsonify(dict(item)), 201


@app.route('/api/content/<int:item_id>', methods=['GET'])
def api_content_get(item_id):
    conn = get_db()
    item = conn.execute('SELECT * FROM content WHERE id = ?', (item_id,)).fetchone()
    conn.close()
    if not item:
        return jsonify({'error': 'Nicht gefunden'}), 404
    return jsonify(dict(item))


@app.route('/api/content/<int:item_id>', methods=['PUT'])
@pin_required
def api_content_update(item_id):
    data = request.get_json()
    conn = get_db()
    item = conn.execute('SELECT * FROM content WHERE id = ?', (item_id,)).fetchone()
    if not item:
        conn.close()
        return jsonify({'error': 'Nicht gefunden'}), 404

    conn.execute(
        '''UPDATE content SET
            type = ?, title = ?, source = ?, duration = ?,
            enabled = ?, bg_color = ?, text_color = ?,
            updated_at = datetime('now', 'localtime')
           WHERE id = ?''',
        (
            data.get('type', item['type']),
            data.get('title', item['title']),
            data.get('source', item['source']),
            int(data.get('duration', item['duration'])),
            1 if data.get('enabled', bool(item['enabled'])) else 0,
            data.get('bg_color', item['bg_color']),
            data.get('text_color', item['text_color']),
            item_id,
        )
    )
    conn.commit()
    updated = conn.execute('SELECT * FROM content WHERE id = ?', (item_id,)).fetchone()
    conn.close()
    return jsonify(dict(updated))


@app.route('/api/content/<int:item_id>', methods=['DELETE'])
@pin_required
def api_content_delete(item_id):
    conn = get_db()
    item = conn.execute('SELECT * FROM content WHERE id = ?', (item_id,)).fetchone()
    if not item:
        conn.close()
        return jsonify({'error': 'Nicht gefunden'}), 404

    if item['type'] in ('image', 'video') and item['source'].startswith('/static/uploads/'):
        filepath = os.path.join(BASE_DIR, item['source'].lstrip('/'))
        if os.path.exists(filepath):
            os.remove(filepath)

    conn.execute('DELETE FROM content WHERE id = ?', (item_id,))
    conn.commit()
    conn.close()
    return jsonify({'ok': True})


@app.route('/api/content/reorder', methods=['POST'])
@pin_required
def api_content_reorder():
    data = request.get_json()
    order = data.get('order', [])
    if not order:
        return jsonify({'error': 'Keine Reihenfolge angegeben'}), 400

    conn = get_db()
    for pos, item_id in enumerate(order):
        conn.execute('UPDATE content SET position = ? WHERE id = ?', (pos, int(item_id)))
    conn.commit()
    conn.close()
    return jsonify({'ok': True})


@app.route('/api/content/toggle/<int:item_id>', methods=['POST'])
@pin_required
def api_content_toggle(item_id):
    conn = get_db()
    item = conn.execute('SELECT * FROM content WHERE id = ?', (item_id,)).fetchone()
    if not item:
        conn.close()
        return jsonify({'error': 'Nicht gefunden'}), 404

    new_state = 0 if item['enabled'] else 1
    conn.execute('UPDATE content SET enabled = ? WHERE id = ?', (new_state, item_id))
    conn.commit()
    conn.close()
    return jsonify({'enabled': bool(new_state)})


# ── API: Upload ───────────────────────────────────────────────────────

@app.route('/api/upload', methods=['POST'])
@pin_required
def api_upload():
    if 'file' not in request.files:
        return jsonify({'error': 'Keine Datei'}), 400

    f = request.files['file']
    if not f.filename or not allowed_file(f.filename):
        return jsonify({'error': 'Dateityp nicht erlaubt'}), 400

    filename = secure_filename(f.filename)
    timestamp = datetime.now().strftime('%Y%m%d_%H%M%S_')
    filename = timestamp + filename
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    f.save(filepath)

    file_type = detect_file_type(filename)
    return jsonify({
        'filename': filename,
        'path': f'/static/uploads/{filename}',
        'type': file_type,
    })


# ── API: Settings ─────────────────────────────────────────────────────

@app.route('/api/settings', methods=['GET'])
@pin_required
def api_settings_get():
    conn = get_db()
    settings = get_settings(conn)
    conn.close()
    return jsonify(settings)


@app.route('/api/settings', methods=['PUT'])
@pin_required
def api_settings_update():
    data = request.get_json()
    conn = get_db()
    for key, value in data.items():
        set_setting(conn, key, value)
    conn.close()
    return jsonify({'ok': True})


# ── API: Display ──────────────────────────────────────────────────────

display_state = {
    'paused': False,
    'current_index': 0,
    'command': None,
}


@app.route('/api/display/playlist', methods=['GET'])
def api_display_playlist():
    conn = get_db()
    rows = conn.execute(
        'SELECT * FROM content WHERE enabled = 1 ORDER BY position ASC, id ASC'
    ).fetchall()
    settings = get_settings(conn)
    conn.close()
    return jsonify({
        'items': [dict(r) for r in rows],
        'settings': settings,
        'state': display_state,
    })


@app.route('/api/display/control', methods=['POST'])
@pin_required
def api_display_control():
    data = request.get_json()
    cmd = data.get('command')
    if cmd == 'pause':
        display_state['paused'] = True
    elif cmd == 'play':
        display_state['paused'] = False
    elif cmd == 'next':
        display_state['command'] = 'next'
    elif cmd == 'prev':
        display_state['command'] = 'prev'
    elif cmd == 'reload':
        display_state['command'] = 'reload'
    elif cmd == 'goto':
        display_state['command'] = f"goto:{data.get('index', 0)}"
    return jsonify({'ok': True, 'state': display_state})


@app.route('/api/display/state', methods=['POST'])
def api_display_state_update():
    data = request.get_json()
    if 'current_index' in data:
        display_state['current_index'] = data['current_index']
    if display_state['command']:
        cmd = display_state['command']
        display_state['command'] = None
        return jsonify({'command': cmd})
    return jsonify({'command': None, 'paused': display_state['paused']})


# ── API: Instances (Master) ──────────────────────────────────────────

@app.route('/api/instances', methods=['GET'])
@pin_required
def api_instances_list():
    conn = get_db()
    rows = conn.execute('SELECT * FROM instances ORDER BY name ASC').fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route('/api/instances', methods=['POST'])
@pin_required
def api_instances_create():
    data = request.get_json()
    if not data or not data.get('name') or not data.get('host'):
        return jsonify({'error': 'Name und Host sind Pflichtfelder'}), 400

    conn = get_db()
    conn.execute(
        '''INSERT INTO instances (name, host, port, sync_mode)
           VALUES (?, ?, ?, ?)''',
        (
            data['name'],
            data['host'],
            int(data.get('port', 5000)),
            data.get('sync_mode', 'independent'),
        )
    )
    conn.commit()
    inst_id = conn.execute('SELECT last_insert_rowid()').fetchone()[0]
    inst = conn.execute('SELECT * FROM instances WHERE id = ?', (inst_id,)).fetchone()
    conn.close()
    return jsonify(dict(inst)), 201


@app.route('/api/instances/<int:inst_id>', methods=['PUT'])
@pin_required
def api_instances_update(inst_id):
    data = request.get_json()
    conn = get_db()
    inst = conn.execute('SELECT * FROM instances WHERE id = ?', (inst_id,)).fetchone()
    if not inst:
        conn.close()
        return jsonify({'error': 'Nicht gefunden'}), 404

    conn.execute(
        '''UPDATE instances SET name = ?, host = ?, port = ?, sync_mode = ?
           WHERE id = ?''',
        (
            data.get('name', inst['name']),
            data.get('host', inst['host']),
            int(data.get('port', inst['port'])),
            data.get('sync_mode', inst['sync_mode']),
            inst_id,
        )
    )
    conn.commit()
    updated = conn.execute('SELECT * FROM instances WHERE id = ?', (inst_id,)).fetchone()
    conn.close()
    return jsonify(dict(updated))


@app.route('/api/instances/<int:inst_id>', methods=['DELETE'])
@pin_required
def api_instances_delete(inst_id):
    conn = get_db()
    conn.execute('DELETE FROM instances WHERE id = ?', (inst_id,))
    conn.commit()
    conn.close()
    return jsonify({'ok': True})


@app.route('/api/instances/<int:inst_id>/ping', methods=['POST'])
@pin_required
def api_instances_ping(inst_id):
    conn = get_db()
    inst = conn.execute('SELECT * FROM instances WHERE id = ?', (inst_id,)).fetchone()
    if not inst:
        conn.close()
        return jsonify({'error': 'Nicht gefunden'}), 404

    try:
        result = remote_request(inst['host'], inst['port'], '/api/remote/ping')
        now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
        conn.execute(
            'UPDATE instances SET status = ?, last_seen = ? WHERE id = ?',
            ('online', now, inst_id)
        )
        conn.commit()
        conn.close()
        return jsonify({'status': 'online', 'remote': result})
    except Exception as e:
        conn.execute('UPDATE instances SET status = ? WHERE id = ?', ('offline', inst_id))
        conn.commit()
        conn.close()
        return jsonify({'status': 'offline', 'error': str(e)})


@app.route('/api/instances/<int:inst_id>/sync', methods=['POST'])
@pin_required
def api_instances_sync(inst_id):
    """Push this instance's playlist to a remote instance."""
    conn = get_db()
    inst = conn.execute('SELECT * FROM instances WHERE id = ?', (inst_id,)).fetchone()
    if not inst:
        conn.close()
        return jsonify({'error': 'Nicht gefunden'}), 404

    rows = conn.execute(
        'SELECT * FROM content WHERE enabled = 1 ORDER BY position ASC, id ASC'
    ).fetchall()
    settings = get_settings(conn)

    my_ip = ''
    try:
        result = subprocess.run(['hostname', '-I'], capture_output=True, text=True, timeout=5)
        my_ip = result.stdout.strip().split()[0]
    except Exception:
        pass

    playlist = []
    for r in rows:
        item = dict(r)
        if item['type'] in ('image', 'video') and item['source'].startswith('/static/'):
            item['source'] = f'http://{my_ip}:5000{item["source"]}'
        playlist.append(item)

    try:
        result = remote_request(inst['host'], inst['port'], '/api/remote/sync', 'POST', {
            'playlist': playlist,
            'master_name': settings.get('instance_name', settings.get('display_name', 'HELIOS')),
        })
        now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
        conn.execute(
            'UPDATE instances SET last_synced = ?, status = ?, last_seen = ? WHERE id = ?',
            (now, 'online', now, inst_id)
        )
        conn.commit()
        conn.close()
        return jsonify({'ok': True, 'synced': len(playlist)})
    except Exception as e:
        conn.execute('UPDATE instances SET status = ? WHERE id = ?', ('offline', inst_id))
        conn.commit()
        conn.close()
        return jsonify({'error': f'Sync fehlgeschlagen: {e}'}), 502


@app.route('/api/instances/sync-all', methods=['POST'])
@pin_required
def api_instances_sync_all():
    conn = get_db()
    instances = conn.execute(
        "SELECT * FROM instances WHERE sync_mode = 'mirror'"
    ).fetchall()
    conn.close()

    results = {}
    for inst in instances:
        try:
            with app.test_request_context():
                resp = api_instances_sync(inst['id'])
                if hasattr(resp, 'get_json'):
                    results[inst['name']] = resp.get_json()
                else:
                    results[inst['name']] = resp[0].get_json()
        except Exception as e:
            results[inst['name']] = {'error': str(e)}

    return jsonify({'results': results})


@app.route('/api/instances/<int:inst_id>/control', methods=['POST'])
@pin_required
def api_instances_control(inst_id):
    """Send a control command to a remote instance."""
    conn = get_db()
    inst = conn.execute('SELECT * FROM instances WHERE id = ?', (inst_id,)).fetchone()
    conn.close()
    if not inst:
        return jsonify({'error': 'Nicht gefunden'}), 404

    data = request.get_json()
    try:
        result = remote_request(
            inst['host'], inst['port'], '/api/remote/control', 'POST', data
        )
        return jsonify({'ok': True, 'remote': result})
    except Exception as e:
        return jsonify({'error': str(e)}), 502


# ── API: Remote (Slave/Peer endpoints) ───────────────────────────────

@app.route('/api/remote/ping', methods=['GET'])
@token_required
def api_remote_ping():
    conn = get_db()
    settings = get_settings(conn)
    content_count = conn.execute('SELECT COUNT(*) FROM content WHERE enabled = 1').fetchone()[0]
    conn.close()
    return jsonify({
        'name': settings.get('instance_name', settings.get('display_name', 'HELIOS')),
        'role': settings.get('instance_role', 'standalone'),
        'content_count': content_count,
        'current_index': display_state.get('current_index', 0),
        'paused': display_state.get('paused', False),
    })


@app.route('/api/remote/sync', methods=['POST'])
@token_required
def api_remote_sync():
    """Receive a playlist from the master and replace local content."""
    data = request.get_json()
    playlist = data.get('playlist', [])

    conn = get_db()
    conn.execute('DELETE FROM content')

    for pos, item in enumerate(playlist):
        conn.execute(
            '''INSERT INTO content (type, title, source, duration, position, enabled, bg_color, text_color)
               VALUES (?, ?, ?, ?, ?, 1, ?, ?)''',
            (
                item.get('type', 'url'),
                item.get('title', ''),
                item.get('source', ''),
                int(item.get('duration', 30)),
                pos,
                item.get('bg_color', '#000000'),
                item.get('text_color', '#ffffff'),
            )
        )

    conn.commit()
    conn.close()

    display_state['command'] = 'reload'

    return jsonify({
        'ok': True,
        'received': len(playlist),
        'master': data.get('master_name', 'unbekannt'),
    })


@app.route('/api/remote/control', methods=['POST'])
@token_required
def api_remote_control():
    data = request.get_json()
    cmd = data.get('command')
    if cmd in ('pause', 'play', 'next', 'prev', 'reload'):
        if cmd == 'pause':
            display_state['paused'] = True
        elif cmd == 'play':
            display_state['paused'] = False
        else:
            display_state['command'] = cmd
        return jsonify({'ok': True})
    return jsonify({'error': 'Unbekannter Befehl'}), 400


@app.route('/api/remote/status', methods=['GET'])
@token_required
def api_remote_status():
    conn = get_db()
    content_count = conn.execute('SELECT COUNT(*) FROM content WHERE enabled = 1').fetchone()[0]
    current_items = conn.execute(
        'SELECT id, title, type FROM content WHERE enabled = 1 ORDER BY position ASC'
    ).fetchall()
    conn.close()

    info = get_system_info()
    return jsonify({
        'state': display_state,
        'content_count': content_count,
        'current_items': [dict(r) for r in current_items],
        'system': info,
    })


# ── API: System ───────────────────────────────────────────────────────

@app.route('/api/system', methods=['GET'])
@pin_required
def api_system():
    return jsonify(get_system_info())


@app.route('/api/system/reboot', methods=['POST'])
@pin_required
def api_system_reboot():
    subprocess.Popen(['sudo', 'reboot'], start_new_session=True)
    return jsonify({'ok': True, 'message': 'Neustart eingeleitet'})


@app.route('/api/system/restart-service', methods=['POST'])
@pin_required
def api_system_restart_service():
    subprocess.Popen(
        ['sudo', 'systemctl', 'restart', 'helios'],
        start_new_session=True
    )
    return jsonify({'ok': True, 'message': 'Dienst wird neu gestartet'})


@app.route('/api/system/screen', methods=['POST'])
@pin_required
def api_system_screen():
    data = request.get_json()
    action = data.get('action')
    try:
        if action == 'on':
            subprocess.run(['vcgencmd', 'display_power', '1'], timeout=5)
        elif action == 'off':
            subprocess.run(['vcgencmd', 'display_power', '0'], timeout=5)
    except FileNotFoundError:
        try:
            if action == 'on':
                subprocess.run(['xset', 'dpms', 'force', 'on'], timeout=5,
                               env={**os.environ, 'DISPLAY': ':0'})
            elif action == 'off':
                subprocess.run(['xset', 'dpms', 'force', 'off'], timeout=5,
                               env={**os.environ, 'DISPLAY': ':0'})
        except Exception:
            return jsonify({'error': 'Bildschirmsteuerung nicht verfügbar'}), 500
    return jsonify({'ok': True})


# ── Init & Run ────────────────────────────────────────────────────────

init_db()

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=False)
