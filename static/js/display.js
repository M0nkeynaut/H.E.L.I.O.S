/**
 * InfoScreen – Display-Rotation
 *
 * Pollt die Playlist vom Server, rotiert durch die Inhalte,
 * zeigt Uhr-Overlay und Fortschrittsbalken.
 */
(function () {
    'use strict';

    const POLL_INTERVAL = 5000;
    const RETRY_INTERVAL = 10000;

    const frameA = document.getElementById('frame-a');
    const frameB = document.getElementById('frame-b');
    const progressBar = document.getElementById('progress-bar');
    const progressContainer = document.getElementById('progress-bar-container');
    const clockEl = document.getElementById('clock');
    const statusOverlay = document.getElementById('status-overlay');
    const statusMessage = document.getElementById('status-message');
    const statusSub = document.getElementById('status-sub');

    let playlist = [];
    let settings = {};
    let currentIndex = -1;
    let activeFrame = frameA;
    let inactiveFrame = frameB;
    let timer = null;
    let progressTimer = null;
    let paused = false;
    let progressStart = 0;
    let currentDuration = 30;
    let playlistVersion = '';

    // ── Fetch playlist ──────────────────────────────────────

    async function fetchPlaylist() {
        try {
            const resp = await fetch('/api/display/playlist');
            if (!resp.ok) throw new Error('Server-Fehler');
            const data = await resp.json();

            settings = data.settings || {};
            const newItems = data.items || [];
            const newVersion = JSON.stringify(newItems.map(i => i.id + ':' + i.updated_at));

            if (newVersion !== playlistVersion) {
                playlist = newItems;
                playlistVersion = newVersion;
                if (playlist.length === 0) {
                    showStatus('Keine Inhalte konfiguriert', 'Inhalte über die Verwaltung hinzufügen');
                    stopRotation();
                    return;
                }
                if (currentIndex === -1) {
                    currentIndex = 0;
                    showItem(currentIndex);
                }
            }

            if (data.state) {
                if (data.state.paused && !paused) pause();
                if (!data.state.paused && paused) resume();
            }

            updateClockSettings();
            updateProgressBarVisibility();

            await checkCommands();
        } catch (err) {
            if (playlist.length === 0) {
                showStatus('Verbindung zum Server verloren', 'Versuche erneut…');
            }
        }
    }

    async function checkCommands() {
        try {
            const resp = await fetch('/api/display/state', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ current_index: currentIndex }),
            });
            const data = await resp.json();

            if (data.command === 'next') next();
            else if (data.command === 'prev') prev();
            else if (data.command === 'reload') location.reload();
            else if (data.command && data.command.startsWith('goto:')) {
                const idx = parseInt(data.command.split(':')[1], 10);
                if (idx >= 0 && idx < playlist.length) showItem(idx);
            }

            if (data.paused !== undefined) {
                if (data.paused && !paused) pause();
                if (!data.paused && paused) resume();
            }
        } catch (e) { /* ignore */ }
    }

    // ── Show content ────────────────────────────────────────

    function showItem(index) {
        if (playlist.length === 0) return;
        index = index % playlist.length;
        currentIndex = index;
        const item = playlist[index];
        currentDuration = item.duration || 30;

        hideStatus();

        const target = inactiveFrame;
        target.innerHTML = '';
        target.style.background = '#000';

        switch (item.type) {
            case 'url':
                renderUrl(target, item);
                break;
            case 'image':
                renderImage(target, item);
                break;
            case 'video':
                renderVideo(target, item);
                break;
            case 'text':
                renderText(target, item);
                break;
        }

        const transDuration = parseInt(settings.transition_duration || '800', 10);
        activeFrame.style.transition = `opacity ${transDuration}ms ease-in-out`;
        target.style.transition = `opacity ${transDuration}ms ease-in-out`;

        target.classList.add('active');
        activeFrame.classList.remove('active');

        const old = activeFrame;
        activeFrame = target;
        inactiveFrame = old;

        setTimeout(() => {
            old.innerHTML = '';
        }, transDuration + 100);

        startTimer();
    }

    function renderUrl(frame, item) {
        const iframe = document.createElement('iframe');
        iframe.src = item.source;
        iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts allow-forms allow-popups');
        iframe.setAttribute('loading', 'lazy');
        frame.appendChild(iframe);
    }

    function renderImage(frame, item) {
        frame.style.background = item.bg_color || '#000';
        const img = document.createElement('img');
        img.src = item.source;
        img.alt = item.title;
        frame.appendChild(img);
    }

    function renderVideo(frame, item) {
        frame.style.background = item.bg_color || '#000';
        const video = document.createElement('video');
        video.src = item.source;
        video.autoplay = true;
        video.muted = true;
        video.loop = false;
        video.playsInline = true;

        video.addEventListener('ended', () => {
            next();
        });

        // For videos, use video duration instead of configured duration
        video.addEventListener('loadedmetadata', () => {
            if (video.duration && isFinite(video.duration)) {
                currentDuration = Math.ceil(video.duration);
                startTimer();
            }
        });

        frame.appendChild(video);
    }

    function renderText(frame, item) {
        frame.style.background = item.bg_color || '#1a2744';
        const div = document.createElement('div');
        div.className = 'text-slide';
        div.style.color = item.text_color || '#ffffff';

        const h1 = document.createElement('h1');
        h1.textContent = item.title;
        div.appendChild(h1);

        if (item.source && item.source.trim()) {
            const p = document.createElement('p');
            p.textContent = item.source;
            div.appendChild(p);
        }

        frame.appendChild(div);
    }

    // ── Navigation ──────────────────────────────────────────

    function next() {
        if (playlist.length === 0) return;
        showItem((currentIndex + 1) % playlist.length);
    }

    function prev() {
        if (playlist.length === 0) return;
        showItem((currentIndex - 1 + playlist.length) % playlist.length);
    }

    // ── Timer ───────────────────────────────────────────────

    function startTimer() {
        clearTimeout(timer);
        clearInterval(progressTimer);

        if (paused) return;

        progressStart = Date.now();
        progressBar.style.width = '0%';

        progressTimer = setInterval(() => {
            const elapsed = Date.now() - progressStart;
            const pct = Math.min(100, (elapsed / (currentDuration * 1000)) * 100);
            progressBar.style.width = pct + '%';
        }, 200);

        timer = setTimeout(() => {
            clearInterval(progressTimer);
            next();
        }, currentDuration * 1000);
    }

    function stopRotation() {
        clearTimeout(timer);
        clearInterval(progressTimer);
        progressBar.style.width = '0%';
    }

    function pause() {
        paused = true;
        clearTimeout(timer);
        clearInterval(progressTimer);
    }

    function resume() {
        paused = false;
        if (playlist.length > 0) startTimer();
    }

    // ── Clock ───────────────────────────────────────────────

    function updateClock() {
        if (settings.show_clock !== '1') return;
        const now = new Date();
        const fmt = settings.clock_format || '24h';
        let timeStr;

        if (fmt === '24h') {
            timeStr = now.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
        } else {
            timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
        }

        const dateStr = now.toLocaleDateString('de-CH', {
            weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric'
        });

        clockEl.textContent = dateStr + '  ' + timeStr;
    }

    function updateClockSettings() {
        if (settings.show_clock === '1') {
            clockEl.classList.remove('hidden');
            clockEl.className = settings.clock_position || 'bottom-right';
        } else {
            clockEl.classList.add('hidden');
        }
    }

    function updateProgressBarVisibility() {
        if (settings.show_progress_bar === '0') {
            progressContainer.classList.add('hidden');
        } else {
            progressContainer.classList.remove('hidden');
        }
    }

    // ── Status overlay ──────────────────────────────────────

    function showStatus(msg, sub) {
        statusMessage.textContent = msg;
        statusSub.textContent = sub || '';
        statusOverlay.classList.remove('hidden');
    }

    function hideStatus() {
        statusOverlay.classList.add('hidden');
    }

    // ── Keyboard (for local debugging) ──────────────────────

    document.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') next();
        if (e.key === 'ArrowLeft') prev();
        if (e.key === ' ') {
            if (paused) resume(); else pause();
        }
    });

    // ── Init ────────────────────────────────────────────────

    function init() {
        showStatus('InfoScreen wird geladen…', '');
        fetchPlaylist();
        setInterval(fetchPlaylist, POLL_INTERVAL);
        setInterval(updateClock, 1000);
        updateClock();
    }

    init();
})();
