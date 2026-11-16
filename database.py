import sqlite3
import os

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data', 'helios.db')


def get_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    conn = get_db()
    conn.executescript('''
        CREATE TABLE IF NOT EXISTS content (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL CHECK(type IN ('url', 'image', 'video', 'text')),
            title TEXT NOT NULL,
            source TEXT NOT NULL,
            duration INTEGER NOT NULL DEFAULT 30,
            position INTEGER NOT NULL DEFAULT 0,
            enabled INTEGER NOT NULL DEFAULT 1,
            bg_color TEXT DEFAULT '#000000',
            text_color TEXT DEFAULT '#ffffff',
            created_at TEXT DEFAULT (datetime('now', 'localtime')),
            updated_at TEXT DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS instances (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            host TEXT NOT NULL,
            port INTEGER NOT NULL DEFAULT 5000,
            sync_mode TEXT NOT NULL DEFAULT 'independent'
                CHECK(sync_mode IN ('mirror', 'independent')),
            status TEXT DEFAULT 'unknown',
            last_seen TEXT,
            last_synced TEXT,
            created_at TEXT DEFAULT (datetime('now', 'localtime'))
        );
    ''')

    defaults = {
        'display_name': 'H.E.L.I.O.S',
        'default_duration': '30',
        'transition': 'fade',
        'transition_duration': '800',
        'show_clock': '1',
        'clock_position': 'bottom-right',
        'clock_format': '24h',
        'screen_on': '06:00',
        'screen_off': '22:00',
        'screen_schedule_enabled': '0',
        'url_reload_interval': '300',
        'admin_pin': '',
        'show_progress_bar': '1',
        'instance_role': 'standalone',
        'instance_name': '',
        'sync_token': '',
    }

    for key, value in defaults.items():
        conn.execute(
            'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)',
            (key, value)
        )

    conn.commit()
    conn.close()


def get_settings(conn):
    rows = conn.execute('SELECT key, value FROM settings').fetchall()
    return {row['key']: row['value'] for row in rows}


def get_setting(conn, key, default=None):
    row = conn.execute('SELECT value FROM settings WHERE key = ?', (key,)).fetchone()
    return row['value'] if row else default


def set_setting(conn, key, value):
    conn.execute(
        'INSERT INTO settings (key, value) VALUES (?, ?) '
        'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        (key, str(value))
    )
    conn.commit()
