/**
 * H.E.L.I.O.S – Admin-Oberfläche
 */
(function () {
    'use strict';

    let contentItems = [];
    let settings = {};
    let instances = [];
    let displayPaused = false;
    let dragSrcIndex = null;

    // ── Navigation ──────────────────────────────────────────

    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => {
            const tab = item.dataset.tab;
            document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
            item.classList.add('active');
            document.getElementById('tab-' + tab).classList.add('active');
            closeSidebar();
            if (tab === 'instances') loadInstances();
        });
    });

    const menuToggle = document.getElementById('menu-toggle');
    const sidebar = document.getElementById('sidebar');
    if (menuToggle) {
        menuToggle.addEventListener('click', () => sidebar.classList.toggle('open'));
    }

    function closeSidebar() { sidebar.classList.remove('open'); }

    // ── API helpers ─────────────────────────────────────────

    async function api(path, options = {}) {
        const resp = await fetch(path, {
            headers: { 'Content-Type': 'application/json', ...options.headers },
            ...options,
        });
        if (resp.status === 401) { window.location.href = '/login'; return null; }
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Serverfehler');
        return data;
    }

    window.toast = function (msg, type = 'success') {
        const container = document.getElementById('toast-container');
        const el = document.createElement('div');
        el.className = 'toast ' + type;
        el.textContent = msg;
        container.appendChild(el);
        setTimeout(() => el.remove(), 4000);
    };

    // ── Content ─────────────────────────────────────────────

    async function loadContent() {
        try {
            contentItems = await api('/api/content');
            renderContentList();
            updateStats();
        } catch (e) { toast('Fehler beim Laden: ' + e.message, 'error'); }
    }

    function renderContentList() {
        const list = document.getElementById('content-list');
        const empty = document.getElementById('content-empty');

        if (contentItems.length === 0) {
            list.innerHTML = '';
            empty.classList.remove('hidden');
            return;
        }

        empty.classList.add('hidden');
        list.innerHTML = contentItems.map((item, idx) => `
            <div class="content-item ${item.enabled ? '' : 'disabled'}"
                 draggable="true" data-id="${item.id}" data-index="${idx}">
                <div class="drag-handle" title="Ziehen zum Sortieren">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/>
                        <circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/>
                        <circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/>
                    </svg>
                </div>
                <div class="content-type-icon type-${item.type}">${typeIcon(item.type)}</div>
                <div class="content-info">
                    <div class="content-title">${escHtml(item.title)}</div>
                    <div class="content-source">${escHtml(item.type === 'text' ? 'Textmitteilung' : item.source)}</div>
                </div>
                <div class="content-meta">
                    <span class="content-duration">${item.duration}s</span>
                    <label class="toggle" title="${item.enabled ? 'Aktiv' : 'Inaktiv'}">
                        <input type="checkbox" ${item.enabled ? 'checked' : ''} onchange="toggleItem(${item.id})">
                        <span class="toggle-slider"></span>
                    </label>
                </div>
                <div class="content-actions">
                    <button class="btn-icon" onclick="editItem(${item.id})" title="Bearbeiten">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.828 2.828 0 114 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                    </button>
                    <button class="btn-icon danger" onclick="deleteItem(${item.id}, '${escHtml(item.title)}')" title="Löschen">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3,6 5,6 21,6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg>
                    </button>
                </div>
            </div>
        `).join('');
        setupDragAndDrop();
    }

    function typeIcon(type) {
        const icons = {
            url: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/></svg>',
            image: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21,15 16,10 5,21"/></svg>',
            video: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5,3 19,12 5,21 5,3"/></svg>',
            text: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="17" y1="10" x2="3" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="17" y1="18" x2="3" y2="18"/></svg>',
        };
        return icons[type] || '';
    }

    function escHtml(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

    function updateStats() {
        document.getElementById('stat-total').textContent = contentItems.length;
        const active = contentItems.filter(i => i.enabled).length;
        document.getElementById('stat-active').textContent = active;
        document.getElementById('stat-current').textContent = active > 0 ? '1 / ' + active : '–';
        document.getElementById('stat-status').textContent = displayPaused ? 'Pausiert' : (active > 0 ? 'Läuft' : 'Leer');
    }

    // ── Drag and drop ───────────────────────────────────────

    function setupDragAndDrop() {
        document.querySelectorAll('.content-item').forEach(item => {
            item.addEventListener('dragstart', (e) => {
                dragSrcIndex = parseInt(item.dataset.index);
                item.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
            });
            item.addEventListener('dragend', () => {
                item.classList.remove('dragging');
                document.querySelectorAll('.content-item').forEach(i => i.classList.remove('drag-over'));
            });
            item.addEventListener('dragover', (e) => { e.preventDefault(); item.classList.add('drag-over'); });
            item.addEventListener('dragleave', () => item.classList.remove('drag-over'));
            item.addEventListener('drop', async (e) => {
                e.preventDefault();
                item.classList.remove('drag-over');
                const targetIndex = parseInt(item.dataset.index);
                if (dragSrcIndex === null || dragSrcIndex === targetIndex) return;
                const moved = contentItems.splice(dragSrcIndex, 1)[0];
                contentItems.splice(targetIndex, 0, moved);
                renderContentList();
                try {
                    await api('/api/content/reorder', { method: 'POST', body: JSON.stringify({ order: contentItems.map(i => i.id) }) });
                } catch (e) { toast('Fehler beim Sortieren', 'error'); loadContent(); }
            });
        });
    }

    // ── Content CRUD ────────────────────────────────────────

    window.openAddModal = function () {
        document.getElementById('modal-title').textContent = 'Inhalt hinzufügen';
        document.getElementById('edit-id').value = '';
        document.getElementById('edit-type').value = 'url';
        document.getElementById('edit-title').value = '';
        document.getElementById('edit-source').value = '';
        document.getElementById('edit-text').value = '';
        document.getElementById('edit-duration').value = settings.default_duration || '30';
        document.getElementById('edit-upload-path').value = '';
        document.getElementById('edit-bg-color').value = '#1a2744';
        document.getElementById('edit-text-color').value = '#ffffff';
        document.getElementById('edit-file').value = '';
        document.getElementById('upload-progress').classList.add('hidden');
        onTypeChange();
        document.getElementById('modal-overlay').classList.remove('hidden');
    };

    window.editItem = function (id) {
        const item = contentItems.find(i => i.id === id);
        if (!item) return;
        document.getElementById('modal-title').textContent = 'Inhalt bearbeiten';
        document.getElementById('edit-id').value = id;
        document.getElementById('edit-type').value = item.type;
        document.getElementById('edit-title').value = item.title;
        document.getElementById('edit-duration').value = item.duration;
        document.getElementById('edit-bg-color').value = item.bg_color || '#1a2744';
        document.getElementById('edit-text-color').value = item.text_color || '#ffffff';
        if (item.type === 'text') document.getElementById('edit-text').value = item.source;
        else if (item.type === 'url') document.getElementById('edit-source').value = item.source;
        else document.getElementById('edit-upload-path').value = item.source;
        document.getElementById('upload-progress').classList.add('hidden');
        onTypeChange();
        document.getElementById('modal-overlay').classList.remove('hidden');
    };

    window.closeModal = function (e) {
        if (e && e.target !== e.currentTarget) return;
        document.getElementById('modal-overlay').classList.add('hidden');
    };

    window.onTypeChange = function () {
        const type = document.getElementById('edit-type').value;
        document.getElementById('group-source-url').classList.toggle('hidden', type !== 'url');
        document.getElementById('group-source-upload').classList.toggle('hidden', type !== 'image' && type !== 'video');
        document.getElementById('group-source-text').classList.toggle('hidden', type !== 'text');
        document.getElementById('group-colors').classList.toggle('hidden', type !== 'text' && type !== 'image');
        document.getElementById('duration-hint').style.display = type === 'video' ? '' : 'none';
    };

    window.saveContent = async function () {
        const id = document.getElementById('edit-id').value;
        const type = document.getElementById('edit-type').value;
        const title = document.getElementById('edit-title').value.trim();
        if (!title) { toast('Bitte einen Titel eingeben', 'error'); return; }

        let source = '';
        if (type === 'url') { source = document.getElementById('edit-source').value.trim(); if (!source) { toast('Bitte eine URL eingeben', 'error'); return; } }
        else if (type === 'text') { source = document.getElementById('edit-text').value.trim(); }
        else { source = document.getElementById('edit-upload-path').value; if (!source) { toast('Bitte eine Datei hochladen', 'error'); return; } }

        const payload = { type, title, source, duration: parseInt(document.getElementById('edit-duration').value, 10),
            bg_color: document.getElementById('edit-bg-color').value, text_color: document.getElementById('edit-text-color').value };

        try {
            if (id) { await api('/api/content/' + id, { method: 'PUT', body: JSON.stringify(payload) }); toast('Inhalt aktualisiert'); }
            else { await api('/api/content', { method: 'POST', body: JSON.stringify(payload) }); toast('Inhalt hinzugefügt'); }
            closeModal();
            loadContent();
        } catch (e) { toast(e.message, 'error'); }
    };

    window.deleteItem = async function (id, title) {
        if (!confirm(`"${title}" wirklich löschen?`)) return;
        try { await api('/api/content/' + id, { method: 'DELETE' }); toast('Gelöscht'); loadContent(); }
        catch (e) { toast(e.message, 'error'); }
    };

    window.toggleItem = async function (id) {
        try { await api('/api/content/toggle/' + id, { method: 'POST' }); loadContent(); }
        catch (e) { toast(e.message, 'error'); }
    };

    // ── Upload ──────────────────────────────────────────────

    window.handleFileSelect = async function (input) {
        const file = input.files[0];
        if (!file) return;
        const progressDiv = document.getElementById('upload-progress');
        const bar = document.getElementById('upload-bar');
        const status = document.getElementById('upload-status');
        progressDiv.classList.remove('hidden');
        bar.style.width = '0%';
        status.textContent = 'Hochladen…';
        const formData = new FormData();
        formData.append('file', file);
        try {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', '/api/upload');
            xhr.upload.onprogress = (e) => { if (e.lengthComputable) bar.style.width = Math.round(e.loaded / e.total * 100) + '%'; };
            const result = await new Promise((resolve, reject) => {
                xhr.onload = () => { if (xhr.status === 200) resolve(JSON.parse(xhr.responseText)); else reject(new Error(JSON.parse(xhr.responseText).error || 'Upload fehlgeschlagen')); };
                xhr.onerror = () => reject(new Error('Netzwerkfehler'));
                xhr.send(formData);
            });
            document.getElementById('edit-upload-path').value = result.path;
            status.textContent = file.name + ' hochgeladen';
            if (!document.getElementById('edit-title').value.trim()) document.getElementById('edit-title').value = file.name.replace(/\.[^.]+$/, '');
            if (result.type) { document.getElementById('edit-type').value = result.type; onTypeChange(); }
        } catch (e) { status.textContent = 'Fehler: ' + e.message; toast(e.message, 'error'); }
    };

    const uploadArea = document.getElementById('upload-area');
    if (uploadArea) {
        uploadArea.addEventListener('dragover', (e) => { e.preventDefault(); uploadArea.classList.add('dragover'); });
        uploadArea.addEventListener('dragleave', () => uploadArea.classList.remove('dragover'));
        uploadArea.addEventListener('drop', (e) => { e.preventDefault(); uploadArea.classList.remove('dragover'); const input = document.getElementById('edit-file'); input.files = e.dataTransfer.files; handleFileSelect(input); });
    }

    // ── Display controls ────────────────────────────────────

    window.controlDisplay = async function (command) {
        try {
            const result = await api('/api/display/control', { method: 'POST', body: JSON.stringify({ command }) });
            if (result && result.state) { displayPaused = result.state.paused; updatePauseButton(); updateStats(); }
        } catch (e) { toast(e.message, 'error'); }
    };

    window.togglePause = function () { controlDisplay(displayPaused ? 'play' : 'pause'); };

    function updatePauseButton() {
        const btn = document.getElementById('btn-pause-play');
        btn.innerHTML = displayPaused
            ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5,3 19,12 5,21 5,3"/></svg>'
            : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
        btn.title = displayPaused ? 'Abspielen' : 'Pausieren';
    }

    window.screenControl = async function (action) {
        try { await api('/api/system/screen', { method: 'POST', body: JSON.stringify({ action }) }); toast('Bildschirm ' + (action === 'on' ? 'eingeschaltet' : 'ausgeschaltet')); }
        catch (e) { toast(e.message, 'error'); }
    };

    // ── System ──────────────────────────────────────────────

    async function loadSystemInfo() {
        try {
            const info = await api('/api/system');
            document.getElementById('sys-ip').textContent = info.ip || '–';
            document.getElementById('sys-host').textContent = info.hostname || '–';
            document.getElementById('sys-uptime').textContent = info.uptime || '–';
            document.getElementById('sys-temp').textContent = info.cpu_temp ? info.cpu_temp + ' °C' : '–';
            document.getElementById('sidebar-ip').textContent = info.ip || '–';
            document.getElementById('sidebar-host').textContent = info.hostname || '–';
            document.getElementById('instance-self-ip').textContent = info.ip ? info.ip + ':5000' : '–';
            if (info.mem_total_mb) document.getElementById('sys-mem').textContent = info.mem_used_mb + ' / ' + info.mem_total_mb + ' MB (' + info.mem_percent + '%)';
            if (info.disk_total_gb) document.getElementById('sys-disk').textContent = info.disk_used_gb + ' / ' + info.disk_total_gb + ' GB (' + info.disk_percent + '%)';
        } catch (e) { /* silent */ }
    }

    window.systemAction = async function (action) {
        const msg = action === 'reboot' ? 'Raspberry Pi wirklich neustarten?' : 'HELIOS-Dienst neustarten?';
        if (!confirm(msg)) return;
        try { const ep = action === 'reboot' ? '/api/system/reboot' : '/api/system/restart-service'; await api(ep, { method: 'POST' }); toast(action === 'reboot' ? 'Neustart eingeleitet' : 'Dienst wird neu gestartet'); }
        catch (e) { toast(e.message, 'error'); }
    };

    // ── Settings ────────────────────────────────────────────

    async function loadSettings() {
        try {
            settings = await api('/api/settings');
            populateSettings();
            document.getElementById('instance-self-name').textContent = settings.instance_name || settings.display_name || 'HELIOS';
        } catch (e) { toast('Einstellungen konnten nicht geladen werden', 'error'); }
    }

    function populateSettings() {
        document.querySelectorAll('[data-key]').forEach(el => {
            const val = settings[el.dataset.key];
            if (val === undefined) return;
            if (el.type === 'checkbox') el.checked = val === '1' || val === 'true';
            else el.value = val;
        });
    }

    window.saveSettings = async function () {
        const data = {};
        document.querySelectorAll('[data-key]').forEach(el => {
            data[el.dataset.key] = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value;
        });
        try {
            await api('/api/settings', { method: 'PUT', body: JSON.stringify(data) });
            settings = data;
            document.getElementById('instance-self-name').textContent = data.instance_name || data.display_name || 'HELIOS';
            const indicator = document.getElementById('settings-saved');
            indicator.classList.remove('hidden');
            setTimeout(() => indicator.classList.add('hidden'), 3000);
            toast('Einstellungen gespeichert');
        } catch (e) { toast(e.message, 'error'); }
    };

    // ── Instances ───────────────────────────────────────────

    async function loadInstances() {
        try {
            instances = await api('/api/instances');
            renderInstances();
        } catch (e) { toast('Instanzen konnten nicht geladen werden', 'error'); }
    }

    function renderInstances() {
        const list = document.getElementById('instances-list');
        const empty = document.getElementById('instances-empty');

        if (instances.length === 0) {
            list.innerHTML = '';
            empty.classList.remove('hidden');
            return;
        }

        empty.classList.add('hidden');
        list.innerHTML = instances.map(inst => `
            <div class="instance-card" data-id="${inst.id}">
                <div class="instance-status ${inst.status || 'unknown'}" title="${inst.status || 'Unbekannt'}"></div>
                <div class="instance-card-info">
                    <div class="instance-card-name">
                        ${escHtml(inst.name)}
                        <span class="instance-badge ${inst.sync_mode}">${inst.sync_mode === 'mirror' ? 'Mirror' : 'Unabhängig'}</span>
                    </div>
                    <div class="instance-card-detail">
                        ${escHtml(inst.host)}:${inst.port}
                        ${inst.last_seen ? ' · Zuletzt gesehen: ' + inst.last_seen : ''}
                        ${inst.last_synced ? ' · Sync: ' + inst.last_synced : ''}
                    </div>
                </div>
                <div class="instance-card-actions">
                    <button class="btn-icon" onclick="pingInstance(${inst.id})" title="Verbindung prüfen">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22,4 12,14.01 9,11.01"/></svg>
                    </button>
                    ${inst.sync_mode === 'mirror' ? `
                    <button class="btn-icon" onclick="syncInstance(${inst.id})" title="Playlist synchronisieren">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23,4 23,10 17,10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>
                    </button>` : ''}
                    <button class="btn-icon" onclick="window.open('http://${escHtml(inst.host)}:${inst.port}/admin', '_blank')" title="Admin öffnen">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15,3 21,3 21,9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                    </button>
                    <button class="btn-icon" onclick="editInstance(${inst.id})" title="Bearbeiten">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.828 2.828 0 114 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                    </button>
                    <button class="btn-icon danger" onclick="deleteInstance(${inst.id}, '${escHtml(inst.name)}')" title="Entfernen">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3,6 5,6 21,6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg>
                    </button>
                </div>
            </div>
        `).join('');
    }

    window.openInstanceModal = function () {
        document.getElementById('instance-modal-title').textContent = 'Instanz hinzufügen';
        document.getElementById('inst-edit-id').value = '';
        document.getElementById('inst-name').value = '';
        document.getElementById('inst-host').value = '';
        document.getElementById('inst-port').value = '5000';
        document.getElementById('inst-sync-mode').value = 'independent';
        document.getElementById('instance-modal-overlay').classList.remove('hidden');
    };

    window.editInstance = function (id) {
        const inst = instances.find(i => i.id === id);
        if (!inst) return;
        document.getElementById('instance-modal-title').textContent = 'Instanz bearbeiten';
        document.getElementById('inst-edit-id').value = id;
        document.getElementById('inst-name').value = inst.name;
        document.getElementById('inst-host').value = inst.host;
        document.getElementById('inst-port').value = inst.port;
        document.getElementById('inst-sync-mode').value = inst.sync_mode;
        document.getElementById('instance-modal-overlay').classList.remove('hidden');
    };

    window.closeInstanceModal = function (e) {
        if (e && e.target !== e.currentTarget) return;
        document.getElementById('instance-modal-overlay').classList.add('hidden');
    };

    window.saveInstance = async function () {
        const id = document.getElementById('inst-edit-id').value;
        const payload = {
            name: document.getElementById('inst-name').value.trim(),
            host: document.getElementById('inst-host').value.trim(),
            port: parseInt(document.getElementById('inst-port').value, 10),
            sync_mode: document.getElementById('inst-sync-mode').value,
        };
        if (!payload.name || !payload.host) { toast('Name und Host sind Pflichtfelder', 'error'); return; }
        try {
            if (id) { await api('/api/instances/' + id, { method: 'PUT', body: JSON.stringify(payload) }); toast('Instanz aktualisiert'); }
            else { await api('/api/instances', { method: 'POST', body: JSON.stringify(payload) }); toast('Instanz hinzugefügt'); }
            closeInstanceModal();
            loadInstances();
        } catch (e) { toast(e.message, 'error'); }
    };

    window.deleteInstance = async function (id, name) {
        if (!confirm(`Instanz "${name}" wirklich entfernen?`)) return;
        try { await api('/api/instances/' + id, { method: 'DELETE' }); toast('Instanz entfernt'); loadInstances(); }
        catch (e) { toast(e.message, 'error'); }
    };

    window.pingInstance = async function (id) {
        try {
            const result = await api('/api/instances/' + id + '/ping', { method: 'POST' });
            toast(result.status === 'online' ? 'Verbindung OK' : 'Nicht erreichbar', result.status === 'online' ? 'success' : 'error');
            loadInstances();
        } catch (e) { toast('Ping fehlgeschlagen', 'error'); }
    };

    window.syncInstance = async function (id) {
        try {
            const result = await api('/api/instances/' + id + '/sync', { method: 'POST' });
            if (result.ok) toast('Playlist synchronisiert (' + result.synced + ' Einträge)');
            else toast(result.error || 'Sync fehlgeschlagen', 'error');
            loadInstances();
        } catch (e) { toast(e.message, 'error'); }
    };

    window.syncAllInstances = async function () {
        try {
            const result = await api('/api/instances/sync-all', { method: 'POST' });
            const names = Object.keys(result.results || {});
            if (names.length === 0) toast('Keine Mirror-Instanzen vorhanden', 'error');
            else toast('Sync abgeschlossen für: ' + names.join(', '));
            loadInstances();
        } catch (e) { toast(e.message, 'error'); }
    };

    // ── Init ────────────────────────────────────────────────

    loadContent();
    loadSettings();
    loadSystemInfo();

    setInterval(loadSystemInfo, 30000);
    setInterval(() => {
        fetch('/api/display/playlist').then(r => r.json()).then(data => {
            if (data.state) { displayPaused = data.state.paused; updatePauseButton(); updateStats(); }
        }).catch(() => {});
    }, 5000);
})();
