/* Spray wall page — vanilla JS, no framework, no build step.
 *
 * Built against docs/spraywall-design.md and the spraywall JSON API:
 *   GET  /spray/api/board/
 *   GET  /spray/api/problems/
 *   GET  /spray/api/problems/<id>/
 *   POST /spray/api/problems/               full detail back, top level
 *   POST /spray/api/problems/<id>/update/   full detail back, top level
 *   POST /spray/api/problems/<id>/retire/
 *   POST /spray/api/problems/<id>/log/      {attempts}
 *   DELETE /spray/api/problems/<id>/log/
 *   POST /spray/api/problems/<id>/rate/     {stars}
 *   POST /spray/api/problems/<id>/grade/    {grade}
 *   GET  /spray/api/logbook/
 *
 * Hold ids are Hold.key (the SVG data-hold-id), never the DB primary key:
 * the board payload sends {"id": key, "key": key} and detail holds send
 * {"id": key, "key": key, "role": role}. Writes send {id: key, role}.
 *
 * Everything optional is treated defensively: the page must stay usable if
 * a field, a stats key or a single fetch is missing.
 */
(function () {
    'use strict';

    var APP = document.getElementById('spray-app');
    if (!APP) return;

    var API = '/spray/api/';
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var GRADES = ['V0', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10'];
    var STYLES = [
        ['powerful', 'Powerful'], ['technical', 'Technical'],
        ['crimpy', 'Crimpy'], ['slopey', 'Slopey'], ['juggy', 'Juggy'],
        ['pinchy', 'Pinchy'], ['dynamic', 'Dynamic'],
        ['endurance', 'Endurance'],
    ];
    var STYLE_LABELS = {};
    STYLES.forEach(function (pair) { STYLE_LABELS[pair[0]] = pair[1]; });
    var ROLE_ORDER = ['start', 'hand', 'foot', 'finish'];
    var DEFAULT_ROLES = {
        start: {label: 'Start', colour: '#33DF4C'},
        hand: {label: 'Hand', colour: '#0CCCF2'},
        foot: {label: 'Foot only', colour: '#FFF700'},
        finish: {label: 'Finish', colour: '#FF00FF'},
    };
    var HALO_COLOUR = '#070C13';
    var LIST_LIMIT = 40;
    var RING_GAP = 18;         // radius r + 18, canonical board units
    var HALO_WIDTH = 5;        // canonical px, scaled by --spray-ring-scale
    var RING_WIDTH = 2.9;
    var TAP_RADIUS = 24;       // screen px, converted to board units per zoom

    var AUTHED = APP.getAttribute('data-authed') === '1';
    var LOGIN_URL = APP.getAttribute('data-login-url') || '/accounts/login/';
    var WALL_FALLBACK = APP.getAttribute('data-wall-fallback') || '/static/spraywall/wall.svg';
    var WALL_SLUG = APP.getAttribute('data-wall') || '';

    /* --- tiny helpers ---------------------------------------------------- */

    function $(id) {
        return document.getElementById(id);
    }

    function esc(value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/[&<>"']/g, function (ch) {
                return {
                    '&': '&amp;', '<': '&lt;', '>': '&gt;',
                    '"': '&quot;', "'": '&#39;',
                }[ch];
            });
    }

    function intOr(value, fallback) {
        var n = parseInt(value, 10);
        return isNaN(n) ? fallback : n;
    }

    function numOr(value, fallback) {
        var n = parseFloat(value);
        return isFinite(n) ? n : fallback;
    }

    function clampInt(value, min, max) {
        var n = intOr(value, min);
        return Math.max(min, Math.min(max, n));
    }

    function asArray(value) {
        return Array.isArray(value) ? value : [];
    }

    function firstString() {
        for (var i = 0; i < arguments.length; i += 1) {
            var value = arguments[i];
            if (typeof value === 'string' && value) return value;
        }
        return '';
    }

    function formatDate(value) {
        if (!value) return '';
        var date = new Date(value);
        if (isNaN(date.getTime())) return String(value);
        try {
            return date.toLocaleDateString(undefined, {
                day: 'numeric', month: 'short', year: 'numeric',
            });
        } catch (e) {
            return String(value).slice(0, 10);
        }
    }

    function debounce(fn, wait) {
        var timer = 0;
        return function () {
            var args = arguments;
            var self = this;
            clearTimeout(timer);
            timer = setTimeout(function () {
                fn.apply(self, args);
            }, wait);
        };
    }

    function getCookie(name) {
        var match = document.cookie.match(
            new RegExp('(^| )' + name + '=([^;]+)'));
        return match ? decodeURIComponent(match[2]) : null;
    }

    function csrfToken() {
        var cookie = getCookie('csrftoken');
        if (cookie) return cookie;
        var input = document.querySelector(
            '#spray-csrf input[name="csrfmiddlewaretoken"]');
        return input ? input.value : '';
    }

    function sanitiseColour(value, fallback) {
        var colour = String(value || '').trim();
        if (/^#[0-9a-f]{6}$/i.test(colour)) return colour;
        if (/^#[0-9a-f]{3}$/i.test(colour)) {
            return '#' + colour[1] + colour[1] + colour[2] + colour[2] +
                colour[3] + colour[3];
        }
        return fallback;
    }

    function normaliseRole(value) {
        var role = String(value || '').toLowerCase();
        if (role === 'middle') role = 'hand';
        return ROLE_ORDER.indexOf(role) >= 0 ? role : null;
    }

    function roleLabel(role) {
        return (roleMeta[role] && roleMeta[role].label) ||
            (DEFAULT_ROLES[role] && DEFAULT_ROLES[role].label) || role;
    }

    function ascentIsFlash(ascent) {
        if (!ascent || typeof ascent !== 'object') return false;
        if (ascent.is_flash !== undefined) return !!ascent.is_flash;
        // Older payloads only had attempts; derive the same way the server does.
        return intOr(ascent.attempts, 0) === 1;
    }

    function triesText(attempts) {
        var n = intOr(attempts, 0);
        if (n <= 0) return '';
        // The stepper stops at 5; legacy rows can carry a higher count.
        if (n >= 5) return '5+ tries';
        return n + (n === 1 ? ' try' : ' tries');
    }

    function gradeNumber(grade) {
        var match = /^V(\d+)$/i.exec(String(grade || ''));
        return match ? parseInt(match[1], 10) : 99;
    }

    function announce(message) {
        var live = $('spray-live');
        if (live) live.textContent = message;
    }

    /* --- server calls ---------------------------------------------------- */

    function apiErrorText(data, status) {
        if (data && typeof data === 'object') {
            if (typeof data.error === 'string' && data.error) return data.error;
            if (typeof data.detail === 'string' && data.detail) return data.detail;
            if (Array.isArray(data.errors)) {
                var flat = data.errors.map(function (item) {
                    return typeof item === 'string' ? item : '';
                }).filter(Boolean);
                if (flat.length) return flat.join(' ');
            }
            if (data.errors && typeof data.errors === 'object') {
                var lines = [];
                Object.keys(data.errors).forEach(function (field) {
                    var value = data.errors[field];
                    if (Array.isArray(value)) {
                        value.forEach(function (item) { lines.push(String(item)); });
                    } else if (value) {
                        lines.push(String(value));
                    }
                });
                if (lines.length) return lines.join(' ');
            }
        }
        return 'Request failed (' + status + ').';
    }

    function api(path, options) {
        options = options || {};
        var method = options.method || 'GET';
        var headers = {'Accept': 'application/json'};
        var body;
        if (options.body !== undefined) {
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify(options.body);
        }
        if (method !== 'GET') headers['X-CSRFToken'] = csrfToken();
        return fetch(API + path, {
            method: method,
            headers: headers,
            credentials: 'same-origin',
            body: body,
        }).catch(function () {
            var error = new Error('Network error — check your connection.');
            error.network = true;
            throw error;
        }).then(function (response) {
            return response.text().then(function (text) {
                var data = null;
                if (text) {
                    try {
                        data = JSON.parse(text);
                    } catch (e) {
                        data = null;
                    }
                }
                if (!response.ok) {
                    var error = new Error(apiErrorText(data, response.status));
                    error.status = response.status;
                    error.data = data;
                    throw error;
                }
                // A redirect to the HTML login page (expired session) can
                // arrive as a 200. Never report a write as saved on that.
                if (text && /^\s*</.test(text)) {
                    var bad = new Error(
                        'The server returned an unexpected response. Sign in and retry.');
                    bad.status = 401;
                    throw bad;
                }
                return data || {};
            });
        });
    }

    function isAuthError(error) {
        return error && (error.status === 401 || error.status === 403);
    }

    function errorLines(error) {
        if (!error) return ['Something went wrong.'];
        if (error.data && error.data.errors &&
                typeof error.data.errors === 'object' &&
                !Array.isArray(error.data.errors)) {
            var lines = [];
            Object.keys(error.data.errors).forEach(function (field) {
                var value = error.data.errors[field];
                if (Array.isArray(value)) {
                    value.forEach(function (item) { lines.push(String(item)); });
                } else if (value) {
                    lines.push(String(value));
                }
            });
            if (lines.length) return lines;
        }
        return [error.message || 'Something went wrong.'];
    }

    /* --- toast / offline ------------------------------------------------- */

    var toastEl = $('spray-toast');
    var toastTimer = 0;

    function toast(message, kind) {
        if (!toastEl) return;
        toastEl.textContent = message;
        toastEl.setAttribute('data-kind', kind || 'info');
        toastEl.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            toastEl.hidden = true;
        }, 4600);
    }

    function syncOnline() {
        var offline = $('spray-offline');
        if (!offline) return;
        offline.hidden = navigator.onLine !== false;
    }

    /* --- elements -------------------------------------------------------- */

    var viewport = $('spray-viewport');
    var content = $('spray-content');
    var wallEl = $('spray-wall');
    var kickLineEl = $('spray-kick-line');
    var ringsEl = $('spray-rings');
    // <g> inside the rings overlay that holds clones of the lit holds
    var litHoldLayer = null;
    var boardSkeleton = $('spray-board-skeleton');
    var boardError = $('spray-board-error');
    var boardErrorMsg = $('spray-board-error-msg');
    var panel = $('spray-panel');
    var stage = document.querySelector('.spray-stage');
    var panelBody = panel ? panel.querySelector('.spray-panel-body') : null;
    var panelTitle = $('spray-panel-title');
    var panelBack = $('spray-panel-back');
    var scrim = $('spray-scrim');
    var openListBtn = $('spray-open-list');
    var newBtn = $('spray-new');
    var wallSelect = $('spray-wall-select');
    var boardTitleEl = $('spray-board-title');
    var setterDock = $('spray-setter');
    var setterTitle = $('spray-setter-title');
    var setterCount = $('spray-setter-count');
    var undoBtn = $('spray-undo');
    var clearBtn = $('spray-clear');
    var detailsBtn = $('spray-details');
    var listEl = $('spray-problem-list');
    var listSkeleton = $('spray-list-skeleton');
    var listEmpty = $('spray-list-empty');
    var listEmptyText = $('spray-list-empty-text');
    var listError = $('spray-list-error');
    var listErrorMsg = $('spray-list-error-msg');
    var listSummary = $('spray-list-summary');
    var loadMoreBtn = $('spray-load-more');
    var detailEl = $('spray-detail');
    var form = $('spray-form');
    var formError = $('spray-form-error');
    var nameInput = $('spray-name');
    var gradeSelect = $('spray-grade');
    var descriptionInput = $('spray-description');
    var formHolds = $('spray-form-holds');
    var formHint = $('spray-form-hint');
    var qInput = $('spray-q');
    var qClear = $('spray-q-clear');
    var gradeMin = $('spray-grade-min');
    var gradeMax = $('spray-grade-max');
    var sortSelect = $('spray-sort');
    var starsSelect = $('spray-stars');
    var stylePicker = $('spray-style-picker');
    var styleFilter = $('spray-style-filter');
    var statusFilter = $('spray-status-filter');
    var resetBtn = $('spray-filters-reset');
    var boardNote = $('spray-board-note');
    var filtersEl = $('spray-filters');
    var filterToggles = [$('spray-filter-toggle'), $('spray-filter-toggle-2')]
        .filter(Boolean);
    var filterToggle = filterToggles[0] || null;
    var filterMore = $('spray-filter-more');
    var filterCount = $('spray-filter-count');
    var roleCountEls = document.querySelectorAll('[data-role-count]');
    var publishBtn = document.querySelector('[data-save-status="published"]');
    var browseBar = $('spray-browse');
    var climbBar = $('spray-bar');
    var climbGradeEl = $('spray-climb-grade');
    var climbNameEl = $('spray-climb-name');
    var climbMetaEl = $('spray-climb-meta');
    var climbPrev = $('spray-climb-prev');
    var climbNext = $('spray-climb-next');
    var climbMain = $('spray-climb-main');
    var browseClimbs = $('spray-browse-climbs');
    var browseCount = $('spray-browse-count');
    var logBtn = $('spray-log');
    var sheetClose = $('spray-sheet-close');
    var attemptsEl = $('spray-attempts');
    var attemptsScrim = $('spray-attempts-scrim');
    var attemptsSubEl = $('spray-attempts-sub');
    var attemptsValueEl = $('spray-attempts-value');
    var attemptsWordEl = $('spray-attempts-word');
    var attemptsHintEl = $('spray-attempts-hint');
    var attemptsMinus = $('spray-attempts-minus');
    var attemptsPlus = $('spray-attempts-plus');
    var attemptsConfirm = $('spray-attempts-confirm');
    var attemptsClear = $('spray-attempts-clear');
    var leaderboardEl = $('spray-leaderboard');
    var ranksLink = $('spray-ranks-link');

    var viewSections = Array.prototype.slice.call(
        document.querySelectorAll('.spray-view'));
    var roleButtons = Array.prototype.slice.call(
        document.querySelectorAll('.spray-role'));
    var statusButtons = statusFilter ?
        Array.prototype.slice.call(statusFilter.querySelectorAll('[data-status-filter]')) : [];
    var styleButtons = styleFilter ?
        Array.prototype.slice.call(styleFilter.querySelectorAll('[data-style-filter]')) : [];
    var stylePickButtons = stylePicker ?
        Array.prototype.slice.call(stylePicker.querySelectorAll('[data-style-set]')) : [];
    var selectedStyles = [];

    /* --- page state ------------------------------------------------------ */

    var isDesktopQuery = window.matchMedia
        ? window.matchMedia('(min-width: 1000px)') : null;

    var boardData = null;
    var currentWall = null;
    var walls = [];
    var boardLoading = false;
    var vb = {w: 1584, h: 2000};
    var holds = [];
    var holdByKey = Object.create(null);
    var holdEls = Object.create(null);
    var roleMeta = {};
    Object.keys(DEFAULT_ROLES).forEach(function (key) {
        roleMeta[key] = {
            label: DEFAULT_ROLES[key].label,
            colour: DEFAULT_ROLES[key].colour,
        };
    });

    var view = null;
    var currentScale = 1;
    var ringScaleTimer = 0;
    var selectedId = null;
    var selectedDetail = null;
    var detailCache = Object.create(null);
    var detailSeq = 0;
    var detailFocusPending = false;
    var focusDetailHeading = false;

    var mode = 'browse';            // 'browse' | 'edit'
    var editingId = null;
    var activeRole = 'start';
    var assignments = new Map();    // hold key -> {hold, role}
    var undoStack = [];
    var initialSnapshot = '';
    var tapTimer = 0;

    var logAttempts = 1;
    // Legacy live rows can carry more than the stepper's five tries (up to
    // 10 in the real data). Opening the sheet shows 5+; confirming without
    // touching the stepper must not silently rewrite the count down to 5.
    var logOriginalAttempts = 0;
    var logTriesTouched = false;
    var writeBusy = false;
    var savingProblem = false;

    var list = {
        items: [], total: 0, hasMore: false, loading: false, seq: 0,
    };
    var filters = {
        gradeMin: '', gradeMax: '', sort: 'popular', q: '',
        stars: 0, status: 'all', styles: [],
    };

    var viewName = 'list';
    var listScrollTop = 0;
    var panelOpen = false;
    var panelReturnFocus = null;
    // Keep the sheet's JS timing in step with its transition in spray.css:
    // the transform/visibility pair runs for 280ms, so the panel must not be
    // display:none'd, nor its content swapped, until that slide has finished.
    var SHEET_MS = 280;
    var sheetCloseTimer = 0;

    var deepLinkId = (function () {
        var match = /[?&]problem=(\d+)/.exec(location.search);
        return match ? parseInt(match[1], 10) : null;
    })();

    /* --- URL and sign in ------------------------------------------------- */

    function signInHref() {
        var next = location.pathname + location.search;
        if (next.indexOf('/spray/') !== 0) {
            next = '/spray/' + (selectedId ? '?problem=' + selectedId : '');
        }
        return LOGIN_URL + (LOGIN_URL.indexOf('?') >= 0 ? '&' : '?') +
            'next=' + encodeURIComponent(next);
    }

    function syncUrl(problemId) {
        try {
            var url = new URL(location.href);
            if (problemId) {
                url.searchParams.set('problem', String(problemId));
            } else {
                url.searchParams.delete('problem');
            }
            var slug = (currentWall && currentWall.slug) || WALL_SLUG;
            if (slug && (!currentWall || !currentWall.is_current)) {
                url.searchParams.set('wall', slug);
            } else {
                url.searchParams.delete('wall');
            }
            window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        } catch (e) { /* history unavailable: deep link still works on load */ }
    }

    function shareUrlFor(problemId) {
        var slug = (currentWall && currentWall.slug) || WALL_SLUG;
        var url = location.origin + '/spray/?';
        if (slug) url += 'wall=' + encodeURIComponent(slug) + '&';
        return url + 'problem=' + encodeURIComponent(String(problemId));
    }

    function legacyCopy(text) {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '-1000px';
        area.style.opacity = '0';
        document.body.appendChild(area);
        var ok = false;
        try {
            area.select();
            ok = document.execCommand('copy');
        } catch (e) { ok = false; }
        area.remove();
        return ok;
    }

    function copyShareUrl(url) {
        function done() {
            toast('Share link copied.', 'ok');
            announce('Share link copied to the clipboard.');
        }
        function failed() {
            toast('Could not copy the link. Select it from the address bar.', 'error');
        }
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(url).then(done, function () {
                legacyCopy(url) ? done() : failed();
            });
            return;
        }
        legacyCopy(url) ? done() : failed();
    }

    function shareProblem(detail) {
        var id = intOr(detail && detail.id, selectedId || 0);
        if (!id) return;
        var url = shareUrlFor(id);
        var title = (detail.name || 'Spray problem') +
            (detail.grade ? ' (' + detail.grade + ')' : '');
        var text = title + ' on the Summit Map spray wall';
        if (navigator.share) {
            navigator.share({title: title, text: text, url: url}).then(function () {
                toast('Shared.', 'ok');
            }, function (error) {
                if (error && error.name === 'AbortError') return;
                copyShareUrl(url);
            });
            return;
        }
        copyShareUrl(url);
    }

    /* --- panel and views ------------------------------------------------- */

    function isDesktop() {
        return isDesktopQuery ? isDesktopQuery.matches : window.innerWidth >= 1000;
    }

    function setPanelModal() {
        // Modal over the wall on a phone, docked column on a desktop.
        if (!panel) return;
        if (isDesktop()) panel.removeAttribute('aria-modal');
        else panel.setAttribute('aria-modal', 'true');
    }

    function setPanelHidden(hidden) {
        if (!panel) return;
        if (hidden) {
            panel.setAttribute('aria-hidden', 'true');
        } else {
            panel.removeAttribute('aria-hidden');
        }
        if ('inert' in panel) panel.inert = !!hidden;
    }

    function showScrim() {
        // The backdrop is its own surface, so it has to move with the sheet
        // rather than pop on the frame before it. Fading the scrim over the
        // same duration keeps the wall dimming in step with the slide-up; the
        // stylesheet only toggles its display, so the opacity is set here.
        if (!scrim) return;
        var wasHidden = scrim.hidden;
        scrim.hidden = false;
        if (wasHidden) {
            scrim.style.transition = 'none';
            scrim.style.opacity = '0';
            void scrim.offsetWidth;   // flush the transparent first frame
        }
        scrim.style.transition = 'opacity ' + SHEET_MS +
            'ms cubic-bezier(0.32, 0.72, 0.35, 1)';
        scrim.style.opacity = '1';
    }

    function fadeScrimOut() {
        // Fade instead of hiding: hiding on the first frame of the close made
        // the map snap bright underneath a sheet that was still sliding away.
        if (!scrim) return;
        scrim.style.transition = 'opacity ' + SHEET_MS +
            'ms cubic-bezier(0.32, 0.72, 0.35, 1)';
        scrim.style.opacity = '0';
    }

    function clearScrim() {
        if (!scrim) return;
        scrim.hidden = true;
        scrim.style.transition = '';
        scrim.style.opacity = '';
    }

    function panelTitleFor(name) {
        if (name === 'detail') return 'Climb';
        if (name === 'edit') return editingId ? 'Edit problem' : 'New problem';
        if (name === 'logbook') return 'Logbook';
        if (name === 'leaderboard') return 'Spray leaderboard';
        if (name === 'signin') return 'Sign in';
        if (name === 'ranks') return 'Ranks';
        if (name === 'list') return 'Climbs';
        return 'Spray wall';
    }

    function setPanelTitle() {
        if (panelTitle) panelTitle.textContent = panelTitleFor(viewName);
    }

    function syncSheetTrigger() {
        if (!openListBtn) return;
        openListBtn.setAttribute(
            'aria-expanded', panelOpen ? 'true' : 'false');
    }

    function setView(name) {
        if (viewName === 'list' && name !== 'list' && panelBody) {
            listScrollTop = panelBody.scrollTop;
        }
        viewName = name;
        if (name !== 'list') setFilterOpen(false);
        viewSections.forEach(function (section) {
            section.hidden = section.getAttribute('data-view') !== name;
        });
        if (panelBack) panelBack.hidden = name === 'list';
        if (panel) {
            // Viewing or editing a climb: the header is just back and
            // close, the climb's own heading carries the name.
            panel.classList.toggle('is-detail',
                name === 'detail' || name === 'edit' || name === 'ranks');
        }
        setPanelTitle();
        syncSheetTrigger();
        if (panelBody) {
            panelBody.scrollTop = name === 'list' ? listScrollTop : 0;
        }
        if (name === 'detail') {
            // Opening the sheet must never flash the previous climb's
            // grade: if the DOM is for another climb (or nothing), show
            // the skeleton until the right one arrives.
            var shown = detailEl &&
                detailEl.getAttribute('data-detail-id');
            if (detailEl && String(shown || '') !== String(selectedId || '')) {
                if (selectedId) {
                    detailEl.innerHTML = detailSkeletonHtml();
                    detailEl.removeAttribute('data-detail-id');
                    loadDetail(selectedId);
                } else {
                    detailEl.innerHTML = '';
                }
            }
            updateDetailNav();
        }
    }

    function filterState() {
        var active = 0;
        if (filters.q) active += 1;
        if (filters.gradeMin) active += 1;
        if (filters.gradeMax) active += 1;
        if (filters.stars) active += 1;
        if (filters.styles.length) active += 1;
        if (AUTHED && filters.status !== 'all') active += 1;
        return active;
    }

    function updateFilterBadge() {
        if (!filterToggle) return;
        var count = filterState();
        filterToggle.classList.toggle('has-filters', count > 0);
        if (filterCount) {
            filterCount.textContent = String(count);
            filterCount.hidden = count === 0;
        }
    }

    function setFilterOpen(open) {
        if (!filtersEl || !filterToggle) return;
        filtersEl.classList.toggle('is-open', !!open);
        filterToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    function detailIndex() {
        if (!selectedId) return -1;
        for (var i = 0; i < list.items.length; i += 1) {
            if (intOr(list.items[i].id, 0) === selectedId) return i;
        }
        return -1;
    }

    function updateDetailNav() {
        if (!detailEl) return;
        var prev = detailEl.querySelector('[data-step-problem="-1"]');
        var next = detailEl.querySelector('[data-step-problem="1"]');
        var position = detailEl.querySelector('#spray-detail-position');
        var index = detailIndex();
        var total = list.items.length;
        if (prev) prev.disabled = index <= 0;
        if (next) next.disabled = index < 0 || index >= total - 1;
        if (position) {
            position.textContent = (index >= 0 && total > 1) ?
                (index + 1) + ' of ' + total : '';
        }
    }

    function stepProblem(delta) {
        var index = detailIndex();
        if (index < 0) return;
        var next = list.items[index + delta];
        if (!next) return;
        selectProblem(next.id, {stayClosed: true});
    }

    function focusPanelFirst() {
        if (!panel) return;
        var close = $('spray-panel-close');
        var target = close || panel.querySelector('button');
        if (target && target.focus) {
            try { target.focus({preventScroll: true}); } catch (e) { target.focus(); }
        }
    }

    function openPanel(opener) {
        // The climbs sheet, over the wall on a phone and docked on a
        // desktop. The wall keeps its place either way.
        if (!panel) return;
        if (opener) panelReturnFocus = opener;
        panelOpen = true;
        if (sheetCloseTimer) {
            clearTimeout(sheetCloseTimer);
            sheetCloseTimer = 0;
        }
        document.body.classList.remove('spray-sheet-closing');
        if (isDesktop()) {
            setPanelHidden(false);
            panel.hidden = false;
            return;
        }
        setPanelModal();
        setPanelHidden(false);
        panel.hidden = false;
        void panel.offsetHeight;   // let the slide-up transition run
        panel.classList.add('open');
        showScrim();
        syncSheetTrigger();
    }

    function closePanel() {
        if (!panel) return;
        if (isDesktop()) { panelOpen = true; return; }
        // Freeze the sheet's content while it slides away. This used to set
        // the view back to the climbs list before removing .open, so the list
        // — a taller, fully populated surface — was painted inside the sheet
        // for the whole 280ms dismissal: a second sheet flashing where the
        // climb popup had been. The reset now happens once it is off screen.
        var closingView = viewName;
        var wasVisible = !panel.hidden;
        panelOpen = false;
        panel.classList.remove('open');
        if (wasVisible) {
            // The app tab bar is z-index 140 in the shared stylesheet, above
            // the sheet's 95: without this it slides up over the sheet's
            // bottom edge while the sheet is still closing. spray.css parks
            // it under the sheet for this window.
            document.body.classList.add('spray-sheet-closing');
        }
        fadeScrimOut();
        syncSheetTrigger();
        if (sheetCloseTimer) clearTimeout(sheetCloseTimer);
        sheetCloseTimer = window.setTimeout(function () {
            sheetCloseTimer = 0;
            if (panelOpen) return;
            panel.hidden = true;
            setPanelHidden(true);
            document.body.classList.remove('spray-sheet-closing');
            clearScrim();
            // Only reset the view if nothing else (the editor, a new sheet)
            // took over while this sheet was sliding away.
            if (viewName === closingView && closingView !== 'list') {
                setView('list');
            }
        }, SHEET_MS + 20);
    }

    function openSheetFor(view) {
        setView(view || 'list');
        openPanel(null);
    }

    function showView(name, options) {
        options = options || {};
        setView(name);
        if (!isDesktop() && !options.stayClosed) openPanel(options.opener);
    }

    function showSignIn() {
        var link = $('spray-signin-link');
        if (link) link.setAttribute('href', signInHref());
        showView('signin');
        announce('Sign in required.');
    }

    function focusListTarget() {
        var target = listEl ?
            (listEl.querySelector('.spray-card.is-selected .spray-card-main') ||
             listEl.querySelector('.spray-card-main')) : null;
        if (!target) target = qInput;
        if (target && target.focus) {
            try { target.focus({preventScroll: true}); } catch (e) { target.focus(); }
        }
    }

    function goBack() {
        if (mode === 'edit') {
            // Back from the details form returns to the compact hold
            // palette; back again discards the draft (with confirmation).
            if (!isDesktop() && APP.classList.contains('is-form-open')) {
                APP.classList.remove('is-form-open');
                showView('edit');
                window.setTimeout(remeasureBoard, 30);
                return;
            }
            cancelEdit();
            return;
        }
        setView('list');
        focusListTarget();
        if (!isDesktop() && panelBody) panelBody.scrollTop = listScrollTop;
    }

    function trapPanelFocus(event) {
        if (event.key !== 'Tab' || !panelOpen || isDesktop() || !panel) return;
        var focusable = Array.prototype.filter.call(
            panel.querySelectorAll(
                'a[href], button:not([disabled]), input:not([disabled]), ' +
                'select:not([disabled]), textarea:not([disabled]), ' +
                '[tabindex]:not([tabindex="-1"])'),
            function (el) {
                return el.getClientRects().length > 0;
            });
        if (!focusable.length) return;
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (!panel.contains(document.activeElement)) {
            event.preventDefault();
            first.focus();
            return;
        }
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    /* --- board: load, inject, ring overlay ------------------------------- */

    function setBoardError(message) {
        if (boardErrorMsg) boardErrorMsg.textContent = message || 'The board image did not arrive.';
        if (boardSkeleton) boardSkeleton.hidden = true;
        if (boardError) boardError.hidden = false;
    }

    function hideBoardStates() {
        if (boardSkeleton) boardSkeleton.hidden = true;
        if (boardError) boardError.hidden = true;
    }

    function applyRoleMeta(roleList) {
        asArray(roleList).forEach(function (item) {
            var role = normaliseRole(item && item.key);
            if (!role) return;
            roleMeta[role] = {
                label: (item.label && String(item.label)) || roleLabel(role),
                colour: sanitiseColour(item.colour, DEFAULT_ROLES[role].colour),
            };
        });
        roleButtons.forEach(function (button) {
            var role = button.getAttribute('data-role');
            var label = button.querySelector('span:last-child');
            if (label && role && roleMeta[role]) label.textContent = roleMeta[role].label;
        });
    }

    function readViewBox(svg) {
        var raw = svg.getAttribute('viewBox') || '';
        var parts = raw.trim().split(/[\s,]+/).map(parseFloat);
        if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
            vb = {w: parts[2], h: parts[3]};
        }
        if (kickLineEl) {
            kickLineEl.setAttribute('viewBox', '0 0 ' + vb.w + ' ' + vb.h);
        }
    }

    function positionKickLine(svg) {
        if (!kickLineEl) return;
        var line = kickLineEl.querySelector('line');
        if (!line) return;
        var kick = svg.querySelector('.kickboard');
        var y = kick ? parseFloat(kick.getAttribute('y')) : NaN;
        if (!isFinite(y)) y = vb.h * 0.898;
        line.setAttribute('x1', '0');
        line.setAttribute('y1', String(y));
        line.setAttribute('x2', String(vb.w));
        line.setAttribute('y2', String(y));
    }

    function buildHoldLookup(rawHolds) {
        holds = [];
        holdByKey = Object.create(null);
        asArray(rawHolds).forEach(function (raw) {
            if (!raw || typeof raw !== 'object') return;
            var key = intOr(raw.key, intOr(raw.id, 0));
            var cx = numOr(raw.cx, null);
            var cy = numOr(raw.cy, null);
            if (!key || cx === null || cy === null) return;
            var radius = numOr(raw.r, 12);
            if (!(radius > 0)) radius = 12;
            var hold = {
                key: key,
                cx: cx,
                cy: cy,
                r: radius,
                fill: typeof raw.fill === 'string' ? raw.fill : '',
            };
            holds.push(hold);
            holdByKey[String(key)] = hold;
        });
        holds.sort(function (a, b) { return a.key - b.key; });
    }

    function buildHoldElements(svg) {
        holdEls = Object.create(null);
        var nodes = svg.querySelectorAll('g.hold[data-hold-id]');
        Array.prototype.forEach.call(nodes, function (node) {
            var key = intOr(node.getAttribute('data-hold-id'), 0);
            if (key) holdEls[String(key)] = node;
        });
    }

    /* --- paper-theme board paint ---------------------------------------- */

    // The paper themes used to sit a colour filter on the whole board:
    // filter: brightness(0.94) saturate(1.06) contrast(1.07). A filter on
    // the zoomed SVG makes the browser re-rasterise it at every zoom step,
    // which is why light themes dragged while the board moved. The same
    // grade is now baked into each hold's fill and stroke when the board is
    // injected. The grade is an affine colour matrix, and alpha blending is
    // linear, so baked paints composite to the same pixels; the board is now
    // a plain layer that zooms without any filter work.
    //
    // A lit climb on a paper theme gets a second, darker bake: the
    // unselected holds are the paper grade pushed down in brightness (see
    // DIM_*), at full opacity, while the lit holds are cloned raw into the
    // overlay. No opacity fade and no CSS filter on the board — the two
    // things that made the light board either wash out or stutter.
    var PAPER_THEMES = {
        modern: 1, blueprint: 1, clay: 1, notebook: 1,
    };
    var PAPER_BRIGHTNESS = 0.94;
    var PAPER_SATURATE = 1.06;
    var PAPER_CONTRAST = 1.07;
    var PAPER_MATRIX = colourMatrix(PAPER_SATURATE, PAPER_BRIGHTNESS);
    // Start values; tuned against screenshots on all four paper themes.
    // 0.68 keeps the holds clearly painted instead of washing them out and
    // leaves the lit climb's raw colours to read as the bright thing.
    var DIM_BRIGHTNESS = 0.68;
    var DIM_SATURATE = 0.92;
    var DIM_MATRIX = colourMatrix(DIM_SATURATE, DIM_BRIGHTNESS);
    var paintCache = Object.create(null);

    function colourMatrix(saturate, brightness) {
        var s = saturate;
        return [
            0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
            0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
            0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
        ].map(function (value) { return value * brightness; });
    }

    function isPaperTheme() {
        return !!PAPER_THEMES[document.documentElement.dataset.theme];
    }

    function isBoardDimmed() {
        // Only paper themes bake the dim; dark themes keep the layer fade.
        return isPaperTheme() && !!wallEl &&
            wallEl.classList.contains('is-lighting');
    }

    function applyMatrix(raw, matrix, contrast) {
        var match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw || '');
        if (!match) return raw;
        var hex = match[1];
        if (hex.length === 3) {
            hex = hex.split('').map(function (ch) { return ch + ch; }).join('');
        }
        var value = parseInt(hex, 16);
        var rgb = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
        var out = [];
        for (var row = 0; row < 3; row += 1) {
            var channel = (matrix[row * 3] * rgb[0] +
                matrix[row * 3 + 1] * rgb[1] +
                matrix[row * 3 + 2] * rgb[2]) / 255;
            // Contrast pivots around mid grey, matching the old CSS filter.
            channel = (channel - 0.5) * (contrast || 1) + 0.5;
            out.push(Math.round(Math.max(0, Math.min(1, channel)) * 255));
        }
        return '#' + out.map(function (channel) {
            return (channel < 16 ? '0' : '') + channel.toString(16);
        }).join('');
    }

    function boardColour(raw, paper, dim) {
        var key = (paper ? 'p' : '') + (dim ? 'd' : '') + raw;
        if (paintCache[key] === undefined) {
            var out = raw;
            if (paper) out = applyMatrix(out, PAPER_MATRIX, PAPER_CONTRAST);
            if (dim) out = applyMatrix(out, DIM_MATRIX);
            paintCache[key] = out;
        }
        return paintCache[key];
    }

    function paintElement(el, paper, dim) {
        if (!el || el.nodeType !== 1) return;
        ['fill', 'stroke'].forEach(function (attr) {
            var value = el.getAttribute(attr);
            if (value === null || value === 'none') return;
            var key = attr === 'fill' ? '__sprayRawFill' : '__sprayRawStroke';
            // Re-theming repaints from the raw value kept on the element.
            if (el[key] === undefined) el[key] = value;
            el.setAttribute(attr, boardColour(el[key], paper, dim));
        });
    }

    function paintBoard() {
        if (!wallEl) return;
        var svg = wallEl.querySelector('svg');
        if (!svg) return;
        var paper = isPaperTheme();
        var dim = isBoardDimmed();
        var nodes = svg.querySelectorAll('[fill], [stroke]');
        for (var i = 0; i < nodes.length; i += 1) {
            paintElement(nodes[i], paper, dim);
        }
    }

    // A lit-hold copy is drawn outside the board, so it must keep the raw
    // paints a paper board has graded: walk the two trees in step.
    function restoreRawPaint(original, copy) {
        if (!original || !copy) return;
        ['fill', 'stroke'].forEach(function (attr) {
            var key = attr === 'fill' ? '__sprayRawFill' : '__sprayRawStroke';
            if (original[key] !== undefined) copy.setAttribute(attr, original[key]);
        });
        var from = original.children || [];
        var to = copy.children || [];
        for (var i = 0; i < from.length && i < to.length; i += 1) {
            restoreRawPaint(from[i], to[i]);
        }
    }

    function resolveHold(ref) {
        if (!ref) return null;
        var key = intOr(ref.key, intOr(ref.id, 0));
        if (!key) return null;
        return holdByKey[String(key)] || null;
    }

    function detailEntries(detail) {
        var entries = [];
        var seen = Object.create(null);
        asArray(detail && detail.holds).forEach(function (ref) {
            var hold = resolveHold(ref);
            var role = normaliseRole(ref && ref.role);
            if (!hold || !role || seen[hold.key]) return;
            seen[hold.key] = true;
            entries.push({hold: hold, role: role});
        });
        return entries;
    }

    function assignmentEntries() {
        var entries = [];
        assignments.forEach(function (value) {
            entries.push({hold: value.hold, role: value.role});
        });
        entries.sort(function (a, b) { return a.hold.key - b.hold.key; });
        return entries;
    }

    function ensureLitHoldLayer() {
        if (!ringsEl) return null;
        if (!litHoldLayer || litHoldLayer.parentNode !== ringsEl) {
            litHoldLayer = document.createElementNS(SVG_NS, 'g');
            litHoldLayer.setAttribute('class', 'spray-lit-holds');
            // First child, so the role rings still paint over the holds.
            ringsEl.insertBefore(litHoldLayer, ringsEl.firstChild);
        }
        return litHoldLayer;
    }

    function clearRings() {
        if (!ringsEl) return;
        Array.prototype.forEach.call(
            ringsEl.querySelectorAll('.spray-ring'),
            function (node) { node.parentNode.removeChild(node); });
        if (litHoldLayer) {
            while (litHoldLayer.firstChild) {
                litHoldLayer.removeChild(litHoldLayer.firstChild);
            }
        }
    }

    function drawRings(entries) {
        if (!ringsEl) return;
        clearRings();
        // The lit holds are copies drawn in this overlay at full strength,
        // over a board that dims as one layer. Restyling the holds inside
        // the board instead would re-rasterise the whole 446-hold SVG.
        // The board's paints are colour-graded on paper themes (see
        // paintBoard), but the lit copy is the climb at full strength, so
        // it gets the raw paints back.
        var litLayer = ensureLitHoldLayer();
        entries.forEach(function (entry) {
            var node = holdEls[String(entry.hold.key)];
            if (!node) return;
            var copy = node.cloneNode(true);
            restoreRawPaint(node, copy);
            litLayer.appendChild(copy);
        });
        var fragment = document.createDocumentFragment();
        // Halos first so no halo paints over a neighbouring colour ring.
        entries.forEach(function (entry) {
            var circle = document.createElementNS(SVG_NS, 'circle');
            circle.setAttribute('cx', entry.hold.cx);
            circle.setAttribute('cy', entry.hold.cy);
            circle.setAttribute('r', entry.hold.r + RING_GAP);
            circle.setAttribute('class', 'spray-ring spray-ring-halo');
            circle.setAttribute('stroke-width', String(HALO_WIDTH));
            circle.setAttribute('stroke', HALO_COLOUR);
            circle.setAttribute('fill', 'none');
            circle.setAttribute('data-hold-key', String(entry.hold.key));
            fragment.appendChild(circle);
        });
        entries.forEach(function (entry) {
            var colour = (roleMeta[entry.role] && roleMeta[entry.role].colour) ||
                DEFAULT_ROLES[entry.role].colour;
            var circle = document.createElementNS(SVG_NS, 'circle');
            circle.setAttribute('cx', entry.hold.cx);
            circle.setAttribute('cy', entry.hold.cy);
            circle.setAttribute('r', entry.hold.r + RING_GAP);
            circle.setAttribute('class', 'spray-ring spray-ring-colour');
            circle.setAttribute('stroke-width', String(RING_WIDTH));
            circle.setAttribute('stroke', colour);
            circle.setAttribute('fill', 'none');
            circle.setAttribute('data-hold-key', String(entry.hold.key));
            circle.setAttribute('data-role', entry.role);
            fragment.appendChild(circle);
        });
        ringsEl.appendChild(fragment);
        paintRingScale();
    }

    function applyLighting(entries) {
        // No problem selected: every hold stays normal. While setting a
        // problem the board stays fully visible so the next hold is easy
        // to find; only browsing a selected problem dims the rest.
        if (!wallEl) return;
        wallEl.classList.toggle(
            'is-lighting', entries.length > 0 && mode !== 'edit');
        // Dark themes dim the whole layer in CSS. Paper themes instead bake
        // a darker grade into the unselected holds and stay at opacity 1,
        // so the repaint has to happen when the class flips.
        if (isPaperTheme()) paintBoard();
    }

    function clearBoardLighting() {
        drawRings([]);
        applyLighting([]);
    }

    function applyDetailVisuals(detail) {
        var entries = detailEntries(detail);
        drawRings(entries);
        applyLighting(entries);
        return entries;
    }

    function restoreSelectionVisuals() {
        if (selectedId && detailCache[selectedId]) {
            applyDetailVisuals(detailCache[selectedId].data);
        } else {
            clearBoardLighting();
        }
    }

    function paintRingScale() {
        if (!ringsEl) return;
        // Rings are r + 15 canonical units. Counter-scale the stroke so it
        // reads as a few CSS px at any zoom: thin at fit-on-a-phone, not a
        // slab when deep in. The clamp is deliberately low now.
        // At fit the wall is tiny, so the stroke needs to grow slightly to
        // stay visible; past ~1.5 it starts reading as a fat band.
        var factor = Math.max(0.25, Math.min(1.45, 1 / currentScale));
        ringsEl.style.setProperty('--spray-ring-scale', factor.toFixed(3));
    }

    function onZoom(scale) {
        currentScale = scale || 1;
        if (!ringsEl) return;
        // Recomputing the stroke every animation frame repaints the ring
        // layer and, on the full wall, the whole board. During a gesture
        // only the transform moves; the stroke settles once it stops.
        clearTimeout(ringScaleTimer);
        ringScaleTimer = setTimeout(paintRingScale, 90);
    }

    function fitBoard() {
        if (view) {
            if (view.refresh) view.refresh();
            var vw = viewport ? viewport.clientWidth : 0;
            var vh = viewport ? viewport.clientHeight : 0;
            if (!vw || !vh) {
                view.reset();
                return;
            }
            // WallView's reset() fits at 80% of the box (the map wants that
            // breathing room). The spray wall is the hero, so fit the whole
            // 1584x2000 board almost exactly, centred.
            var fit = Math.min(vw / vb.w, vh / vb.h) * 0.97;
            view.centerOn(vb.w / 2, vb.h / 2, fit);
            return;
        }
        // No WallView (module missing): still fit the board, no gestures.
        var fvw = viewport ? viewport.clientWidth : 0;
        var fvh = viewport ? viewport.clientHeight : 0;
        if (!fvw || !fvh || !content) return;
        var scale = Math.min(fvw / vb.w, fvh / vb.h) * 0.94;
        var x = (fvw - vb.w * scale) / 2;
        var y = (fvh - vb.h * scale) / 2;
        content.style.transformOrigin = '0 0';
        content.style.transform =
            'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
        onZoom(scale);
    }

    function remeasureBoard() {
        // Deck moves change the visible box, not the wall's place on it.
        if (view && view.remeasure) view.remeasure();
    }

    function maybeFocusProblem(entries, force) {
        if (!view || !entries.length || isDesktop()) return;
        var minScale = view.getMinScale ? view.getMinScale() : currentScale;
        var nearFit = currentScale <= minScale * 1.3;
        if (!force && !nearFit) return;
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        entries.forEach(function (entry) {
            var hold = entry.hold;
            var pad = hold.r + 16;
            minX = Math.min(minX, hold.cx - pad);
            minY = Math.min(minY, hold.cy - pad);
            maxX = Math.max(maxX, hold.cx + pad);
            maxY = Math.max(maxY, hold.cy + pad);
        });
        if (!isFinite(minX) || !isFinite(maxX)) return;
        var width = Math.max(80, maxX - minX);
        var height = Math.max(80, maxY - minY);
        var vw = viewport.clientWidth || 1;
        var vh = viewport.clientHeight || 1;
        var scale = Math.min((vw * 0.62) / width, (vh * 0.55) / height);
        scale = Math.max(minScale * 1.05, Math.min(2.4, scale));
        view.centerOn((minX + maxX) / 2, (minY + maxY) / 2, scale);
    }

    function normaliseBoard(data) {
        var wall = (data && data.wall) || {};
        var width = intOr(wall.width, 0) || 1584;
        var height = intOr(wall.height, 0) || 2000;
        vb = {w: width, h: height};
        currentWall = wall;
        walls = asArray(data && data.walls);
        WALL_SLUG = wall.slug || WALL_SLUG;
        buildHoldLookup(data && data.holds);
        applyRoleMeta(data && data.roles);
        populateWallSelect();
        syncBoardMode();
        return {
            wall: wall,
            walls: walls,
            roles: asArray(data && data.roles),
            problems: asArray(data && data.problems),
        };
    }

    function wallQuery() {
        var slug = (currentWall && currentWall.slug) || WALL_SLUG;
        return slug ? '?wall=' + encodeURIComponent(slug) : '';
    }

    function wallLabel(wall) {
        var name = wall.name || 'Spray board';
        if (wall.is_current) return 'Current board';
        if (wall.status === 'draft') return 'Draft — ' + name;
        return 'Old — ' + name;
    }

    function populateWallSelect() {
        if (boardTitleEl) {
            boardTitleEl.textContent = (currentWall && currentWall.name) || 'Spray wall';
        }
        if (!wallSelect) return;
        if (!walls.length) {
            wallSelect.hidden = true;
            if (wallSelect.parentNode) wallSelect.parentNode.hidden = true;
            return;
        }
        var currentSlug = (currentWall && currentWall.slug) || '';
        var ordered = walls.slice().sort(function (a, b) {
            return (b.is_current ? 1 : 0) - (a.is_current ? 1 : 0);
        });
        var html = ordered.map(function (wall) {
            return '<option value="' + esc(wall.slug) + '"' +
                (wall.slug === currentSlug ? ' selected' : '') + '>' +
                esc(wallLabel(wall)) + '</option>';
        }).join('');
        wallSelect.innerHTML = html;
        wallSelect.hidden = walls.length < 2;
        if (wallSelect.parentNode) {
            wallSelect.parentNode.hidden = walls.length < 2;
        }
    }

    function syncBoardMode() {
        var isCurrent = !!(currentWall && currentWall.is_current);
        if (newBtn) newBtn.hidden = !isCurrent;
        if (boardNote) {
            if (!isCurrent && currentWall) {
                boardNote.hidden = false;
                boardNote.textContent = currentWall.status === 'draft' ?
                    'Draft board — staff preview. Not visible to climbers.' :
                    'Old board — read only. These problems are kept as history.';
            } else {
                boardNote.hidden = true;
                boardNote.textContent = '';
            }
        }
    }

    function loadBoard() {
        if (boardLoading) return Promise.resolve(false);
        boardLoading = true;
        APP.classList.remove('is-ready');
        if (boardSkeleton) boardSkeleton.hidden = false;
        if (boardError) boardError.hidden = true;
        return api('board/' + wallQuery()).then(function (data) {
            if (!data || typeof data !== 'object') {
                throw new Error('The board endpoint returned no data.');
            }
            boardData = normaliseBoard(data);
            var wall = boardData.wall || {};
            var svgUrl = firstString(wall.svg_url, WALL_FALLBACK);
            // Always the full, shaded wall: the detail is the board.
            return fetch(svgUrl, {credentials: 'same-origin'})
                .then(function (response) {
                    if (!response.ok) {
                        throw new Error('The wall image failed to load (' + response.status + ').');
                    }
                    return response.text();
                })
                .then(function (text) {
                    var parser = new DOMParser();
                    var doc = parser.parseFromString(text, 'image/svg+xml');
                    if (doc.getElementsByTagName('parsererror').length) {
                        throw new Error('The wall image could not be parsed.');
                    }
                    var svg = doc.documentElement;
                    if (!svg || svg.nodeName.toLowerCase() !== 'svg') {
                        throw new Error('The wall image is not an SVG.');
                    }
                    // Trusted static file, but never let a stray script run.
                    Array.prototype.forEach.call(
                        svg.querySelectorAll('script'),
                        function (node) { node.parentNode.removeChild(node); });
                    readViewBox(svg);
                    svg.removeAttribute('width');
                    svg.removeAttribute('height');
                    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
                    if (content) {
                        content.style.width = vb.w + 'px';
                        content.style.height = vb.h + 'px';
                    }
                    if (ringsEl) {
                        ringsEl.setAttribute('viewBox', '0 0 ' + vb.w + ' ' + vb.h);
                    }
                    if (wallEl) {
                        wallEl.innerHTML = '';
                        wallEl.appendChild(svg);
                    }
                    buildHoldElements(svg);
                    paintBoard();
                    positionKickLine(svg);
                    boardLoading = false;
                    hideBoardStates();
                    APP.classList.add('is-ready');
                    if (view) view.refresh();
                    window.requestAnimationFrame(function () {
                        fitBoard();
                        if (selectedDetail) {
                            applyDetailVisuals(selectedDetail);
                        }
                    });
                    return true;
                });
        }).catch(function (error) {
            boardLoading = false;
            APP.classList.remove('is-ready');
            setBoardError(error && error.message ? error.message : 'The board could not load.');
            toast('Could not load the wall. ' +
                (error && error.message ? error.message : ''), 'error');
            return false;
        });
    }

    function createWallView() {
        if (!viewport || !content || !window.WallView) {
            window.requestAnimationFrame(fitBoard);
            return;
        }
        view = window.WallView.create({
            viewport: viewport,
            content: content,
            onTransform: onZoom,
        });
        window.requestAnimationFrame(function () {
            fitBoard();
        });
        window.addEventListener('resize', function () {
            if (view) view.refresh();
        });
        window.addEventListener('orientationchange', function () {
            if (view) view.refresh();
        });
    }

    /* --- hit testing and taps ------------------------------------------- */

    function holdAt(clientX, clientY) {
        if (!content || !holds.length) return null;
        var rect = content.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        var boardX = (clientX - rect.left) * vb.w / rect.width;
        var boardY = (clientY - rect.top) * vb.h / rect.height;
        var scale = rect.width / vb.w || 1;
        var threshold = TAP_RADIUS / scale;
        var best = null;
        var bestScore = Infinity;
        for (var i = 0; i < holds.length; i += 1) {
            var hold = holds[i];
            var distance = Math.hypot(boardX - hold.cx, boardY - hold.cy);
            // Distance to the hold silhouette, not its centre: tapping the
            // rim of a large hold at deep zoom still counts. A point inside
            // always wins over a near miss.
            var score = distance - hold.r;
            if (distance <= hold.r) score = -1 - (hold.r - distance) * 0.001;
            if (score < bestScore) {
                bestScore = score;
                best = hold;
            }
        }
        if (!best) return null;
        if (bestScore <= threshold) return best;
        return null;
    }

    function bindViewportTaps() {
        if (!viewport) return;
        var tapStart = null;
        var activePointers = 0;
        var lastEditTap = {t: 0, x: 0, y: 0};

        viewport.addEventListener('pointerdown', function (event) {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            activePointers += 1;
            if (activePointers === 1) {
                tapStart = {x: event.clientX, y: event.clientY, t: Date.now()};
            } else {
                tapStart = null;
            }
            // A second touch or tap cancels a pending hold assignment. On a
            // double-tap this is the first tap of the zoom gesture.
            if (tapTimer) {
                clearTimeout(tapTimer);
                tapTimer = 0;
            }
        });

        function endPointer(event, cancelled) {
            var wasSingle = activePointers === 1;
            activePointers = Math.max(0, activePointers - 1);
            var start = tapStart;
            tapStart = null;
            if (cancelled || !start || !wasSingle || mode !== 'edit') {
                if (activePointers === 0) tapStart = null;
                return;
            }
            var moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
            var held = Date.now() - start.t;
            if (moved > 12 || held > 650) return;
            handleEditTap(event.clientX, event.clientY, lastEditTap);
        }

        viewport.addEventListener('pointerup', function (event) {
            endPointer(event, false);
        });
        viewport.addEventListener('pointercancel', function (event) {
            endPointer(event, true);
        });
    }

    function handleEditTap(clientX, clientY, lastTap) {
        var now = Date.now();
        // Let WallView keep its double-tap zoom; a double tap on the board
        // must never assign or clear a hold.
        if (now - lastTap.t < 350 &&
                Math.hypot(clientX - lastTap.x, clientY - lastTap.y) < 40) {
            lastTap.t = 0;
            return;
        }
        lastTap.t = now;
        lastTap.x = clientX;
        lastTap.y = clientY;
        var hold = holdAt(clientX, clientY);
        if (!hold) {
            announce('No hold there.');
            return;
        }
        // Wait out a possible double tap: WallView owns that gesture.
        if (tapTimer) clearTimeout(tapTimer);
        tapTimer = setTimeout(function () {
            tapTimer = 0;
            assignHold(hold);
        }, 300);
    }

    /* --- list ------------------------------------------------------------ */

    function fillGradeSelect(select, blankLabel) {
        if (!select) return;
        var html = '<option value="">' + esc(blankLabel) + '</option>';
        GRADES.forEach(function (grade) {
            html += '<option value="' + esc(grade) + '">' + esc(grade) + '</option>';
        });
        select.innerHTML = html;
    }

    function populateGradeSelects() {
        fillGradeSelect(gradeMin, 'Any');
        fillGradeSelect(gradeMax, 'Any');
        if (gradeSelect) {
            gradeSelect.innerHTML = GRADES.map(function (grade) {
                return '<option value="' + esc(grade) + '">' + esc(grade) + '</option>';
            }).join('');
        }
        renderStylePicker();
    }

    function isFiltered() {
        return !!(filters.q || filters.gradeMin || filters.gradeMax ||
            filters.stars || filters.styles.length ||
            (AUTHED && filters.status !== 'all'));
    }

    function setStylePressed() {
        styleButtons.forEach(function (button) {
            var key = button.getAttribute('data-style-filter');
            button.setAttribute('aria-pressed',
                filters.styles.indexOf(key) >= 0 ? 'true' : 'false');
        });
    }

    function renderStylePicker() {
        stylePickButtons.forEach(function (button) {
            var key = button.getAttribute('data-style-set');
            button.setAttribute('aria-pressed',
                selectedStyles.indexOf(key) >= 0 ? 'true' : 'false');
        });
    }

    function toggleStyle(key) {
        if (!key) return;
        var index = selectedStyles.indexOf(key);
        if (index >= 0) selectedStyles.splice(index, 1);
        else selectedStyles.push(key);
        renderStylePicker();
    }

    stylePickButtons.forEach(function (button) {
        button.addEventListener('click', function () {
            toggleStyle(button.getAttribute('data-style-set'));
        });
    });

    function setStatusPressed() {
        statusButtons.forEach(function (button) {
            button.setAttribute('aria-pressed',
                button.getAttribute('data-status-filter') === filters.status ?
                    'true' : 'false');
        });
    }

    function setListLoading(loading, append) {
        if (append) {
            if (loadMoreBtn) {
                loadMoreBtn.disabled = loading;
                loadMoreBtn.textContent = loading ? 'Loading…' : 'Load more';
            }
            return;
        }
        if (loading) {
            if (listSkeleton) listSkeleton.hidden = false;
            if (listEmpty) listEmpty.hidden = true;
            if (listError) listError.hidden = true;
            if (listSummary) listSummary.textContent = 'Loading problems…';
            if (loadMoreBtn) loadMoreBtn.hidden = true;
        } else if (listSkeleton) {
            listSkeleton.hidden = true;
        }
        if (listEl) listEl.setAttribute('aria-busy', loading ? 'true' : 'false');
    }

    function marksHtml(item) {
        var ascent = item && item.my_ascent;
        if (!ascent || typeof ascent !== 'object') return '';
        if (ascentIsFlash(ascent)) {
            return '<span class="spray-mark spray-mark-flash" role="img" aria-label="Flashed">' +
                '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
                '<path d="M13 2 4.5 13.5H11L9.5 22 19.5 10H13l1-8Z"/></svg></span>';
        }
        return '<span class="spray-mark spray-mark-send" role="img" aria-label="Sent">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
            'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true"><path d="m5 13 4 4L19 7"/></svg></span>';
    }

    function mergeSummary(target, detail) {
        var keys = ['name', 'grade', 'setter', 'setter_avatar', 'status',
            'stars', 'star_count', 'ascent_count', 'send_count', 'flash_count',
            'my_ascent', 'my_rating', 'my_grade', 'can_edit', 'hold_count'];
        keys.forEach(function (key) {
            if (detail[key] !== undefined) target[key] = detail[key];
        });
        return target;
    }

    function cardHtml(item) {
        var id = intOr(item && item.id, 0);
        if (!id) return '';
        var name = (item && item.name) || 'Untitled problem';
        var grade = (item && item.grade) || '—';
        var status = (item && item.status) || 'published';
        var setter = item && item.setter;
        if (setter && typeof setter === 'object') setter = setter.username;
        var rating = numOr(item && item.stars, null);
        var starCount = intOr(item && item.star_count, 0);
        var selected = selectedId === id;
        var chips = '';
        if (status === 'retired') {
            chips = '<span class="spray-chip spray-chip-retired">Retired</span>';
        } else if (status !== 'published') {
            chips = '<span class="spray-chip spray-chip-draft">Draft</span>';
        }
        var styleKeys = asArray(item && item.styles);
        var styleLabels = asArray(item && item.style_labels);
        if (!styleKeys.length && item && item.style) styleKeys = [item.style];
        if (!styleLabels.length) {
            styleLabels = styleKeys.map(function (key) {
                return STYLE_LABELS[key] || key;
            });
        }
        var styleBit = styleLabels.length ? styleLabels.map(function (label, index) {
            var key = styleKeys[index] || '';
            return '<span class="spray-style-chip style-' + esc(key) + '">' +
                esc(label) + '</span>';
        }).join(' ') + ' · ' : '';
        var ratingBit = rating !== null && starCount ?
            '<span class="spray-card-stars" role="img" aria-label="Rated ' +
            rating.toFixed(1) + ' out of 5 from ' + starCount + ' ratings">★ ' +
            rating.toFixed(1) + '</span> <span class="spray-muted">(' + starCount + ')</span>' :
            '<span class="spray-muted">No ratings</span>';
        var mark = marksHtml(item);
        var canShare = status === 'published';
        var shareButton = canShare ?
            '<button type="button" class="spray-card-share" data-share-problem="' +
            id + '" aria-label="Share ' + esc(name) + '">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
            'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true"><circle cx="18" cy="5" r="3"/>' +
            '<circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>' +
            '<path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/></svg></button>' : '';
        return '<li class="spray-card' + (selected ? ' is-selected' : '') +
            (canShare ? ' has-share' : '') +
            '" data-card-id="' + id + '">' +
            '<button type="button" class="spray-card-main" data-problem-id="' + id + '"' +
            (selected ? ' aria-current="true"' : '') +
            ' aria-label="Open ' + esc(name) + ', ' + esc(grade) + '">' +
            '<span class="spray-grade-badge grade-color grade-' +
                esc(String(grade).toLowerCase()) + '">' + esc(grade) + '</span>' +
            '<span class="spray-card-body">' +
            '<span class="spray-card-name"><span class="spray-card-title-text">' +
            esc(name) + '</span>' + chips + '</span>' +
            '<span class="spray-card-meta">' +
            (setter ? 'set by <strong>' + esc(setter) + '</strong>' : 'unknown setter') +
            ' · ' + styleBit + ratingBit +
            '</span></span>' +
            '<span class="spray-card-marks">' + mark + '</span>' +
            '</button>' + shareButton + '</li>';
    }

    function updateListSummary() {
        if (!listSummary) return;
        if (list.loading && !list.items.length) {
            listSummary.textContent = 'Loading problems…';
            return;
        }
        if (!list.items.length) {
            listSummary.textContent = 'No problems';
            return;
        }
        var total = Math.max(list.total, list.items.length);
        listSummary.textContent = list.items.length < total ?
            list.items.length + ' of ' + total + ' problems' :
            total + (total === 1 ? ' problem' : ' problems');
    }

    function renderList() {
        if (listEl) {
            listEl.innerHTML = '';
            var fragment = document.createDocumentFragment();
            list.items.forEach(function (item) {
                var html = cardHtml(item);
                if (!html) return;
                var wrap = document.createElement('div');
                wrap.innerHTML = html;
                if (wrap.firstChild) fragment.appendChild(wrap.firstChild);
            });
            listEl.appendChild(fragment);
        }
        if (listSkeleton) listSkeleton.hidden = true;
        if (listError) listError.hidden = true;
        var filtered = isFiltered();
        var oldBoard = !!(currentWall && !currentWall.is_current);
        if (!list.items.length) {
            if (listEmpty) listEmpty.hidden = false;
            if (listEmptyText) {
                listEmptyText.textContent = filtered ?
                    'No problems match those filters.' :
                    (oldBoard ? 'No problems on this old board.' :
                        'No problems yet. Set the first one.');
            }
            var emptyReset = $('spray-list-empty-reset');
            if (emptyReset) {
                emptyReset.textContent = filtered ? 'Clear filters' :
                    (oldBoard ? 'Back to current board' : 'Set a problem');
            }
        } else if (listEmpty) {
            listEmpty.hidden = true;
        }
        if (loadMoreBtn) {
            loadMoreBtn.hidden = !list.hasMore;
            loadMoreBtn.disabled = false;
            loadMoreBtn.textContent = 'Load more';
        }
        updateListSummary();
    }

    function loadProblems(options) {
        options = options || {};
        var append = !!options.append;
        if (append && list.loading) return;
        list.loading = true;
        if (listEl) listEl.setAttribute('aria-busy', 'true');
        var token = ++list.seq;
        if (!append) {
            list.items = [];
            list.total = 0;
            list.hasMore = false;
            if (listEl) listEl.innerHTML = '';
            setListLoading(true, false);
        } else {
            setListLoading(true, true);
        }
        var params = new URLSearchParams();
        params.set('limit', String(LIST_LIMIT));
        params.set('offset', String(append ? list.items.length : 0));
        params.set('sort', filters.sort || 'popular');
        var boardSlug = (currentWall && currentWall.slug) || WALL_SLUG;
        if (boardSlug) params.set('wall', boardSlug);
        if (filters.styles.length) {
            params.set('styles', filters.styles.join(','));
        }
        if (filters.gradeMin) params.set('grade_min', filters.gradeMin);
        if (filters.gradeMax) params.set('grade_max', filters.gradeMax);
        if (filters.q) params.set('q', filters.q);
        if (filters.stars) params.set('stars', String(filters.stars));
        if (AUTHED && filters.status !== 'all') params.set('status', filters.status);

        api('problems/?' + params.toString()).then(function (data) {
            if (token !== list.seq) return;
            var items;
            if (Array.isArray(data)) {
                items = data;
            } else {
                items = asArray(data && (data.problems || data.results || data.items));
            }
            if (!append) list.items = items;
            else list.items = list.items.concat(items);
            var total = data && typeof data === 'object' && data.total !== undefined ?
                intOr(data.total, list.items.length) : list.items.length;
            list.total = Math.max(total, list.items.length);
            if (data && typeof data.has_more === 'boolean') {
                list.hasMore = data.has_more;
            } else if (data && typeof data === 'object' && data.total !== undefined) {
                list.hasMore = list.items.length < list.total;
            } else {
                list.hasMore = items.length >= LIST_LIMIT;
            }
            list.loading = false;
            if (listEl) listEl.setAttribute('aria-busy', 'false');
            renderList();
            if (!append && selectedId) highlightCards();
            updateDetailNav();
            updateFilterBadge();
            updateBar();
            if (!append && !selectedId && !deepLinkId) restoreSelection();
        }).catch(function (error) {
            if (token !== list.seq) return;
            list.loading = false;
            if (listEl) listEl.setAttribute('aria-busy', 'false');
            setListLoading(false, append);
            if (!append) {
                if (listError) listError.hidden = false;
                if (listErrorMsg) listErrorMsg.textContent = errorLines(error)[0];
                if (listEmpty) listEmpty.hidden = true;
                if (loadMoreBtn) loadMoreBtn.hidden = true;
                updateListSummary();
                if (listSummary && !list.items.length) listSummary.textContent = 'Problems unavailable';
            } else {
                if (loadMoreBtn) {
                    loadMoreBtn.hidden = false;
                    loadMoreBtn.disabled = false;
                    loadMoreBtn.textContent = 'Load more';
                }
                toast(errorLines(error)[0], 'error');
            }
        });
    }

    function highlightCards() {
        if (!listEl) return;
        Array.prototype.forEach.call(
            listEl.querySelectorAll('.spray-card'), function (card) {
                var id = intOr(card.getAttribute('data-card-id'), 0);
                var selected = !!selectedId && id === selectedId;
                card.classList.toggle('is-selected', selected);
                var button = card.querySelector('.spray-card-main');
                if (button) {
                    if (selected) button.setAttribute('aria-current', 'true');
                    else button.removeAttribute('aria-current');
                }
            });
    }

    function updateCardFromDetail(detail) {
        if (!detail || !listEl) return;
        var id = intOr(detail.id, 0);
        if (!id) return;
        var item = null;
        list.items.forEach(function (candidate) {
            if (intOr(candidate.id, 0) === id) item = candidate;
        });
        if (!item) return;
        mergeSummary(item, detail);
        var oldCard = listEl.querySelector('.spray-card[data-card-id="' + id + '"]');
        if (oldCard) {
            var wrap = document.createElement('div');
            wrap.innerHTML = cardHtml(item);
            if (wrap.firstChild) oldCard.parentNode.replaceChild(wrap.firstChild, oldCard);
        }
    }

    function resetFilters() {
        filters = {
            gradeMin: '', gradeMax: '', sort: 'popular', q: '',
            stars: 0, status: 'all', styles: [],
        };
        if (qInput) qInput.value = '';
        if (qClear) qClear.hidden = true;
        if (gradeMin) gradeMin.value = '';
        if (gradeMax) gradeMax.value = '';
        if (sortSelect) sortSelect.value = 'popular';
        if (starsSelect) starsSelect.value = '0';
        setStatusPressed();
        setStylePressed();
        loadProblems();
    }

    function syncFilterClear() {
        if (!qClear) return;
        qClear.hidden = !(qInput && qInput.value);
    }

    /* --- detail ---------------------------------------------------------- */

    function cacheDetail(detail) {
        if (!detail) return;
        var id = intOr(detail.id, selectedId || 0);
        if (!id) return;
        detailCache[id] = {data: detail, at: Date.now()};
    }

    function roleCounts(refs) {
        var counts = {start: 0, hand: 0, foot: 0, finish: 0};
        asArray(refs).forEach(function (ref) {
            var role = normaliseRole(ref && ref.role);
            if (role) counts[role] += 1;
        });
        return counts;
    }

    function detailSkeletonHtml() {
        return '<div class="spray-detail-skeleton" role="status" aria-label="Loading problem">' +
            '<div class="spray-skel-line is-title"></div>' +
            '<div class="spray-skel-line is-short"></div>' +
            '<div class="spray-skel-block"></div>' +
            '<div class="spray-skel-line"></div>' +
            '<div class="spray-skel-line"></div>' +
            '<div class="spray-skel-line is-short"></div>' +
            '</div>';
    }

    function detailErrorHtml(error) {
        return '<div class="spray-detail-error" role="alert">' +
            '<p>' + esc(errorLines(error)[0]) + '</p>' +
            '<button type="button" class="btn btn-sm btn-secondary" ' +
            'data-action="retry-detail">Try again</button></div>';
    }

    function voteChipsHtml(detail) {
        var votes = asArray(detail.grade_votes).map(function (vote) {
            return {
                grade: String((vote && vote.grade) || ''),
                count: intOr(vote && vote.count, 0),
            };
        }).filter(function (vote) {
            return vote.grade && vote.count > 0;
        });
        votes.sort(function (a, b) {
            return gradeNumber(a.grade) - gradeNumber(b.grade);
        });
        if (!votes.length) {
            return '<p class="spray-muted">No grade votes yet.</p>';
        }
        var total = 0;
        var chips = votes.map(function (vote) {
            total += vote.count;
            var mine = detail.my_grade === vote.grade;
            return '<span class="spray-vote-chip' + (mine ? ' is-mine' : '') + '">' +
                esc(vote.grade) + ' × ' + vote.count + '</span>';
        }).join('');
        return '<div class="spray-votes" aria-label="Grade vote distribution">' +
            chips + '</div><p class="spray-muted">' + total +
            (total === 1 ? ' vote' : ' votes') + '.</p>';
    }

    function recentAscentsHtml(detail) {
        var ascents = asArray(detail.recent_ascents);
        if (!ascents.length) {
            return '<ul class="spray-ascents"><li class="spray-muted">' +
                'No ascents logged yet.</li></ul>';
        }
        var rows = ascents.slice(0, 12).map(function (ascent) {
            var flash = ascentIsFlash(ascent);
            var user = ascent && ascent.user;
            if (user && typeof user === 'object') user = user.username || '';
            user = user || 'climber';
            var tries = triesText(intOr(ascent && ascent.attempts, 0));
            return '<li class="spray-ascent">' +
                '<span><strong>' + esc(user) + '</strong>' +
                (tries ? ' <span class="spray-ascent-sub">' + esc(tries) +
                    '</span>' : '') +
                '</span><span class="spray-ascent-style spray-style-' +
                (flash ? 'flash' : 'send') + '">' +
                esc(flash ? 'Flash' : 'Send') + '</span></li>';
        }).join('');
        return '<ul class="spray-ascents">' + rows + '</ul>';
    }

    function detailHtml(detail) {
        var id = intOr(detail.id, selectedId || 0);
        var name = detail.name || 'Untitled problem';
        var grade = detail.grade || '—';
        var status = detail.status || 'published';
        var setter = detail.setter;
        if (setter && typeof setter === 'object') setter = setter.username;
        var description = typeof detail.description === 'string' ?
            detail.description.trim() : '';
        var counts = roleCounts(detail.holds);
        var totalHolds = intOr(detail.hold_count, null);
        if (totalHolds === null) totalHolds = asArray(detail.holds).length;
        var rating = numOr(detail.stars, null);
        var starCount = intOr(detail.star_count, 0);
        var myAscent = detail.my_ascent && typeof detail.my_ascent === 'object' ?
            detail.my_ascent : null;
        var myRating = intOr(detail.my_rating, 0);
        var myGrade = typeof detail.my_grade === 'string' ? detail.my_grade : '';
        var retired = status === 'retired';
        var draft = status === 'draft';
        var sends = intOr(detail.send_count, intOr(detail.ascent_count, 0));
        var styleKeys = asArray(detail.styles);
        var styleLabels = asArray(detail.style_labels);
        if (!styleKeys.length && detail.style) styleKeys = [detail.style];
        if (!styleLabels.length) {
            styleLabels = styleKeys.map(function (key) {
                return STYLE_LABELS[key] || key;
            });
        }

        var html = [];

        // Header: grade, name, where it lives. The stepper arrows are a
        // desktop-only convenience: on a phone the bar under the wall moves
        // between climbs, but a desktop docks the list and has no bar.
        var prevStep = '<button type="button" class="spray-detail-step" ' +
            'data-step-problem="-1" aria-label="Previous climb">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
            'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>';
        var nextStep = '<button type="button" class="spray-detail-step" ' +
            'data-step-problem="1" aria-label="Next climb">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
            'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>';
        html.push('<div class="spray-detail-head">' +
            prevStep +
            '<div class="spray-detail-title">' +
            '<h3 tabindex="-1">' + esc(name) + '</h3>' +
            '<p class="spray-detail-sub">' +
            '<span class="spray-detail-grade ' + gradeClass(grade) + '">' +
            esc(grade) + '</span> set by <strong>' +
            esc(setter || 'unknown') + '</strong>' +
            (formatDate(detail.published_at || detail.created_at) ?
                ' · ' + esc(formatDate(detail.published_at || detail.created_at)) : '') +
            '</p></div>' + nextStep +
            '<div class="spray-detail-head-actions">' +
            '<button type="button" class="spray-detail-share" data-action="share" ' +
            'aria-label="Share this climb" title="Share">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
            'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true"><circle cx="18" cy="5" r="2.6"/>' +
            '<circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/>' +
            '<path d="m8.4 13.4 7.2 4.2M15.6 6.4l-7.2 4.2"/></svg></button>' +
            '</div></div>');

        // One quiet line of facts: rating, sends, style, holds.
        var metaBits = [];
        metaBits.push(starRowHtml(rating) + ' ' +
            (rating !== null && starCount ? '<strong>' + rating.toFixed(1) +
                '</strong> <span class="spray-muted">(' + starCount + ')</span>' :
                '<span class="spray-muted">No ratings</span>'));
        metaBits.push('<span>' + sends + (sends === 1 ? ' send' : ' sends') + '</span>');
        metaBits.push('<span>' + totalHolds + ' holds</span>');
        html.push('<div class="spray-detail-meta">' +
            metaBits.join('<span class="spray-detail-dot">·</span>') + '</div>');

        if (styleLabels.length || draft || retired) {
            html.push('<div class="spray-detail-chips">' +
                styleLabels.map(function (label, index) {
                    var key = styleKeys[index] || '';
                    return '<span class="spray-style-chip style-' + esc(key) + '">' +
                        esc(label) + '</span>';
                }).join('') +
                (draft ? '<span class="spray-chip spray-chip-draft">Draft</span>' : '') +
                (retired ? '<span class="spray-chip spray-chip-retired">Retired</span>' : '') +
                '</div>');
        }

        // Log state or a single call to action. The wall bar has the same
        // check; this is the second door to it.
        if (retired) {
            html.push('<p class="spray-detail-note">Retired — kept for history, ' +
                'no longer logged or voted on.</p>');
        } else if (draft) {
            html.push('<p class="spray-detail-note">Draft — only you and staff can ' +
                'see it until it is published.</p>');
        } else if (myAscent) {
            // One row per climb: a first-try send is a flash, anything else
            // is a send with its try count. No stored kind, no double duty.
            var myFlash = ascentIsFlash(myAscent);
            html.push('<div class="spray-detail-log is-logged">' +
                '<span class="spray-logged-pill">✓ ' +
                esc(myFlash ? 'Flashed' :
                    'Send · ' + triesText(intOr(myAscent.attempts, 0))) +
                '</span>' +
                '<button type="button" class="spray-link-btn" data-action="log">' +
                'Change log</button></div>');
        } else {
            html.push('<div class="spray-detail-log">' +
                '<button type="button" class="spray-log-cta" data-action="log">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
                'stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" ' +
                'aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' +
                '<span>Log a send</span></button>' +
                (AUTHED ? '<span class="spray-detail-hint">One tap — set the tries ' +
                    'first for a flash or a send.</span>' : '') + '</div>');
        }

        // Rating, one row, no heading clutter.
        if (AUTHED && !retired && !draft) {
            var stars = [1, 2, 3, 4, 5].map(function (value) {
                var lit = myRating >= value;
                return '<button type="button" class="spray-star-btn' +
                    (lit ? ' is-lit' : '') + '" data-action="rate" data-stars="' +
                    value + '" aria-label="Rate ' + value + ' out of 5" ' +
                    'aria-pressed="' + (myRating === value) + '">' +
                    (lit ? '★' : '☆') + '</button>';
            }).join('');
            html.push('<div class="spray-detail-rate"><span class="spray-detail-label">' +
                'Your rating</span><div class="spray-rate-row" role="group" ' +
                'aria-label="Your star rating">' + stars + '</div>' +
                (myRating ? '<button type="button" class="spray-link-btn" ' +
                    'data-action="rate" data-stars="0">Clear</button>' : '') +
                '</div>');
        }

        // Grade vote as one proposal with softer / harder either side.
        if (!draft) {
            var gradeIndex = GRADES.indexOf(grade);
            var myIndex = GRADES.indexOf(myGrade);
            var myDir = myIndex < 0 ? '' :
                (myIndex > gradeIndex ? 'harder' : (myIndex < gradeIndex ? 'softer' : 'at'));
            var softer = gradeIndex > 0 ? GRADES[gradeIndex - 1] : '';
            var harder = gradeIndex >= 0 && gradeIndex < GRADES.length - 1 ?
                GRADES[gradeIndex + 1] : '';
            var voteBtn = function (dir, label, sub) {
                return '<button type="button" class="spray-vote-btn' +
                    (myDir === dir ? ' is-mine' : '') + '" data-vote-dir="' + dir + '"' +
                    (retired || !label ? ' disabled' : '') +
                    ' aria-pressed="' + (myDir === dir) + '">' +
                    '<strong>' + esc(label || '—') + '</strong>' +
                    '<span>' + esc(sub) + '</span></button>';
            };
            html.push('<h4 class="spray-detail-h4">Grade</h4>' +
                '<div class="spray-vote-row">' +
                voteBtn('softer', softer, 'Softer') +
                voteBtn('at', grade, 'Proposed') +
                voteBtn('harder', harder, 'Harder') +
                '</div>' +
                (myGrade ? '<button type="button" class="spray-link-btn" ' +
                    'data-action="clear-grade">Clear my vote</button>' : '') +
                '<div class="spray-vote-counts">' + voteChipsHtml(detail) + '</div>');
        }

        // Sends: three, then show all.
        var ascents = asArray(detail.recent_ascents);
        if (ascents.length) {
            var row = function (ascent) {
                var flash = ascentIsFlash(ascent);
                var user = ascent && ascent.user;
                if (user && typeof user === 'object') user = user.username || '';
                user = user || 'climber';
                var tries = triesText(intOr(ascent && ascent.attempts, 0));
                return '<li class="spray-ascent"><span><strong>' + esc(user) +
                    '</strong> <span class="spray-ascent-sub">' +
                    esc(tries) + '</span></span>' +
                    '<span class="spray-ascent-style spray-style-' +
                    (flash ? 'flash' : 'send') + '">' +
                    esc(flash ? 'Flash' : 'Send') + '</span></li>';
            };
            var shown = ascents.slice(0, 3).map(row).join('');
            var extra = ascents.slice(3).map(row).join('');
            html.push('<h4 class="spray-detail-h4">Sends (' + ascents.length + ')</h4>' +
                '<ul class="spray-ascents">' + shown + '</ul>' +
                (extra ? '<ul class="spray-ascents spray-ascents-extra" hidden>' +
                    extra + '</ul><button type="button" class="spray-link-btn" ' +
                    'data-action="more-sends">Show all ' + ascents.length +
                    ' sends</button>' : ''));
        }

        // Everything else folds away: description and the hold breakdown.
        var roleChips = ROLE_ORDER.filter(function (role) {
            return counts[role] > 0;
        }).map(function (role) {
            return '<span class="spray-role-chip" data-role="' + esc(role) + '">' +
                '<span class="spray-role-dot" aria-hidden="true"></span>' +
                esc(roleLabel(role)) + ' ' + counts[role] + '</span>';
        }).join('');
        if (description || roleChips) {
            html.push('<details class="spray-detail-more"><summary>About and holds</summary>' +
                '<div class="spray-detail-more-body">' +
                (description ? '<p class="spray-description">' + esc(description) +
                    '</p>' : '') +
                (roleChips ? '<div class="spray-role-chips">' + roleChips + '</div>' : '') +
                '</div></details>');
        }

        if (detail.can_edit) {
            html.push('<div class="spray-owner-actions">' +
                '<button type="button" class="btn btn-sm btn-secondary" ' +
                'data-action="edit">Edit problem</button>' +
                (retired ? '' :
                    '<button type="button" class="btn btn-sm btn-secondary ' +
                    'spray-danger" data-action="retire">Retire</button>') +
                '</div>');
        }

        if (!AUTHED) {
            html.push('<p class="spray-detail-signin"><a class="spray-link-btn" href="' +
                esc(signInHref()) + '">Sign in to log, rate and vote</a></p>');
        }

        return html.join('');
    }

    function starRowHtml(rating) {
        var rounded = rating === null ? 0 : Math.round(rating);
        var out = '';
        for (var i = 1; i <= 5; i += 1) {
            out += '<span class="' + (i <= rounded ? '' : 'is-empty') + '">★</span>';
        }
        return '<span class="spray-star-row" aria-hidden="true">' + out + '</span>';
    }

    function renderDetail(detail) {
        if (!detail) return;
        var id = intOr(detail.id, selectedId || 0);
        if (id) {
            detail.id = id;
            selectedId = selectedId || id;
            cacheDetail(detail);
        }
        selectedDetail = detail;
        var wasFocused = detailEl && detailEl.contains(document.activeElement);
        var entries = applyDetailVisuals(detail);
        if (detailEl) {
            detailEl.innerHTML = detailHtml(detail);
            detailEl.setAttribute('data-detail-id', String(id));
        }
        updateDetailNav();
        if (detailEl) {
            var heading = detailEl.querySelector('h3');
            if (focusDetailHeading && heading && heading.focus) {
                focusDetailHeading = false;
                try { heading.focus({preventScroll: true}); } catch (e) { heading.focus(); }
            } else if (wasFocused && heading && heading.focus) {
                try { heading.focus({preventScroll: true}); } catch (e) { heading.focus(); }
            }
        }
        updateCardFromDetail(detail);
        highlightCards();
        updateBar();
    }

    function loadDetail(id, options) {
        options = options || {};
        var token = ++detailSeq;
        if (!options.quiet && detailEl) {
            detailEl.innerHTML = detailSkeletonHtml();
        }
        return api('problems/' + id + '/').then(function (data) {
            if (token !== detailSeq || selectedId !== id) return;
            if (!data || typeof data !== 'object') {
                throw new Error('That problem returned no data.');
            }
            data.id = intOr(data.id, id);
            stateFromDetail(data);
            renderDetail(data);
        }).catch(function (error) {
            if (token !== detailSeq || selectedId !== id) return;
            if (options.quiet) return;
            if (detailEl) detailEl.innerHTML = detailErrorHtml(error);
            if (isAuthError(error)) toast('Sign in to view that problem.', 'error');
        });
    }

    function stateFromDetail(detail) {
        if (detail.my_ascent && detail.my_ascent.attempts !== undefined) {
            logAttempts = clampInt(detail.my_ascent.attempts, 1, 5);
        } else if (!detail.my_ascent) {
            logAttempts = clampInt(logAttempts, 1, 5);
        }
    }

    function focusDetailHeadingNow() {
        // Focus is only moved when the detail is really on screen; a phone
        // keeps the climb in the bar until the sheet is asked for.
        if (!focusDetailHeading || !detailEl) return;
        var heading = detailEl.querySelector('h3');
        if (!heading || !heading.focus) return;
        focusDetailHeading = false;
        try { heading.focus({preventScroll: true}); } catch (e) { heading.focus(); }
    }

    function showDesktopDetail() {
        // A phone reads the climb from the bar under the wall, but a desktop
        // docks the list and has no bar. Opening the detail in the column is
        // the only way to read, log, rate or edit the climb there.
        if (!isDesktop()) return;
        setView('detail');
        focusDetailHeading = true;
        focusDetailHeadingNow();
    }

    function selectProblem(id, options) {
        options = options || {};
        id = intOr(id, 0);
        if (!id) return;
        selectedId = id;
        logAttempts = 1;
        // Focus only moves into the detail sheet when it is actually shown.
        detailFocusPending = false;
        focusDetailHeading = false;
        var openDetail = isDesktop() && !options.stayClosed;
        syncUrl(id);
        highlightCards();
        updateBar();
        rememberSelection(id);
        if (!isDesktop() && !options.stayClosed) closePanel();
        if (options.openDetail && !isDesktop()) {
            openSheetFor('detail');
            focusDetailHeading = true;
        }
        if (options.detail) {
            var inlineDetail = options.detail;
            inlineDetail.id = intOr(inlineDetail.id, id);
            stateFromDetail(inlineDetail);
            renderDetail(inlineDetail);
            if (openDetail) showDesktopDetail();
            if (!options.skipRefresh) {
                loadDetail(id, {quiet: true});
            }
            return;
        }
        var cached = detailCache[id];
        if (cached && cached.data) {
            stateFromDetail(cached.data);
            renderDetail(cached.data);
            if (openDetail) showDesktopDetail();
            if (Date.now() - cached.at > 30000 && !options.skipRefresh) {
                loadDetail(id, {quiet: true});
            }
            return;
        }
        if (openDetail) {
            // The same skeleton and fetch the sheet would get, in the docked
            // column instead of a modal.
            setView('detail');
            focusDetailHeading = true;
            return;
        }
        var skeleton = detailSkeletonHtml();
        if (detailEl) {
            detailEl.innerHTML = skeleton;
            detailEl.removeAttribute('data-detail-id');
        }
        loadDetail(id);
    }

    function applyStats(payload, forId) {
        if (!selectedDetail) return;
        if (forId && selectedId !== forId) return;
        if (payload && payload.stats && typeof payload.stats === 'object') {
            Object.keys(payload.stats).forEach(function (key) {
                if (payload.stats[key] !== undefined) {
                    selectedDetail[key] = payload.stats[key];
                }
            });
        }
        ['ascent_count', 'send_count', 'flash_count',
            'stars', 'star_count'].forEach(function (key) {
            if (payload && payload[key] !== undefined) {
                selectedDetail[key] = payload[key];
            }
        });
        if (payload && Object.prototype.hasOwnProperty.call(payload, 'my_ascent')) {
            selectedDetail.my_ascent = payload.my_ascent;
        }
        if (payload && Object.prototype.hasOwnProperty.call(payload, 'my_rating')) {
            selectedDetail.my_rating = payload.my_rating;
        }
        if (payload && Object.prototype.hasOwnProperty.call(payload, 'my_grade')) {
            selectedDetail.my_grade = payload.my_grade;
        }
        if (payload && Object.prototype.hasOwnProperty.call(payload, 'grade_votes')) {
            selectedDetail.grade_votes = payload.grade_votes;
        }
        if (selectedDetail.my_ascent && selectedDetail.my_ascent.attempts !== undefined) {
            logAttempts = clampInt(selectedDetail.my_ascent.attempts, 1, 20);
        }
        renderDetail(selectedDetail);
    }

    function withWrite(button, task) {
        if (writeBusy) return;
        writeBusy = true;
        if (button) button.disabled = true;
        Promise.resolve().then(task).catch(function (error) {
            if (isAuthError(error)) {
                toast('Sign in to do that.', 'error');
                showSignIn();
            } else {
                toast(errorLines(error)[0], 'error');
            }
        }).then(function () {
            writeBusy = false;
            if (button && button.isConnected) button.disabled = false;
            if (mode === 'edit') renderEditState();
        });
    }

    function clearLog(button) {
        if (!selectedId) return;
        var id = selectedId;
        withWrite(button, function () {
            return api('problems/' + id + '/log/', {method: 'DELETE'})
                .then(function (payload) {
                    applyStats(payload, id);
                    toast('Log cleared.', 'ok');
                    loadDetail(id, {quiet: true});
                });
        });
    }

    function voteGradeDir(dir, button) {
        if (!AUTHED) { showSignIn(); return; }
        if (!selectedId || !selectedDetail) return;
        var proposed = GRADES.indexOf(selectedDetail.grade || '');
        var index = proposed;
        if (dir === 'softer') index = Math.max(0, proposed - 1);
        else if (dir === 'harder') index = Math.min(GRADES.length - 1, proposed + 1);
        var grade = GRADES[index];
        if (!grade) return;
        var id = selectedId;
        withWrite(button, function () {
            return api('problems/' + id + '/grade/', {
                method: 'POST',
                body: {grade: grade},
            }).then(function (payload) {
                applyStats(payload, id);
                toast('Grade vote saved.', 'ok');
                loadDetail(id, {quiet: true});
            });
        });
    }

    function rateProblem(stars, button) {
        if (!AUTHED || !selectedId) {
            showSignIn();
            return;
        }
        var id = selectedId;
        withWrite(button, function () {
            return api('problems/' + id + '/rate/', {
                method: 'POST',
                body: {stars: stars},
            }).then(function (payload) {
                applyStats(payload, id);
                toast(stars ? 'Rating saved.' : 'Rating cleared.', 'ok');
            });
        });
    }

    function voteGrade(button, clear) {
        if (!AUTHED || !selectedId) {
            showSignIn();
            return;
        }
        var select = detailEl ? detailEl.querySelector('#spray-grade-vote') : null;
        var grade = clear ? '' : (select ? select.value : '');
        if (!clear && !grade) {
            toast('Choose a grade first.', 'info');
            return;
        }
        var id = selectedId;
        withWrite(button, function () {
            return api('problems/' + id + '/grade/', {
                method: 'POST',
                body: {grade: grade},
            }).then(function (payload) {
                applyStats(payload, id);
                toast(grade ? 'Grade vote saved.' : 'Grade vote cleared.', 'ok');
            });
        });
    }

    function retireProblem(button) {
        if (!selectedId || !selectedDetail) return;
        var id = selectedId;
        var name = selectedDetail.name || 'this problem';
        if (!window.confirm('Retire “' + name + '”? It leaves the public list, ' +
                'but its history stays.')) {
            return;
        }
        withWrite(button, function () {
            return api('problems/' + id + '/retire/', {
                method: 'POST', body: {},
            }).then(function () {
                delete detailCache[id];
                if (selectedId === id) {
                    selectedId = null;
                    selectedDetail = null;
                    syncUrl(null);
                    clearBoardLighting();
                    showView('list');
                }
                loadProblems();
                toast('Problem retired.', 'ok');
            });
        });
    }

    function onDetailClick(event) {
        // Grade chips have no data-action: the direction is the payload.
        var vote = event.target.closest('[data-vote-dir]');
        if (vote && detailEl && detailEl.contains(vote) && !vote.disabled) {
            voteGradeDir(vote.getAttribute('data-vote-dir'), vote);
            return;
        }
        var button = event.target.closest('[data-action]');
        if (!button || !detailEl || !detailEl.contains(button)) return;
        var action = button.getAttribute('data-action');
        if (action === 'log') {
            openLogSheet(button);
        } else if (action === 'clear-log') {
            clearLog(button);
        } else if (action === 'rate') {
            rateProblem(intOr(button.getAttribute('data-stars'), 0), button);
        } else if (action === 'vote-grade') {
            voteGrade(button, false);
        } else if (action === 'clear-grade') {
            voteGrade(button, true);
        } else if (action === 'retry-detail') {
            if (selectedId) loadDetail(selectedId);
        } else if (action === 'edit') {
            if (selectedDetail) enterEdit(selectedDetail, {openForm: true});
        } else if (action === 'retire') {
            retireProblem(button);
        } else if (action === 'share') {
            shareProblem(selectedDetail || (detailCache[selectedId] &&
                detailCache[selectedId].data));
        } else if (action === 'more-sends') {
            var extra = detailEl.querySelector('.spray-ascents-extra');
            if (!extra) return;
            extra.hidden = !extra.hidden;
            button.textContent = extra.hidden ?
                'Show all ' + detailEl.querySelectorAll('.spray-ascent').length +
                ' sends' : 'Show fewer';
        }
    }

    /* --- spray ranks ----------------------------------------------------- */

    function leaderboardSkeletonHtml() {
        return '<div class="spray-detail-skeleton" role="status" ' +
            'aria-label="Loading leaderboard">' +
            '<div class="spray-skel-block"></div>' +
            '<div class="spray-skel-line is-title"></div>' +
            '<div class="spray-skel-line"></div>' +
            '<div class="spray-skel-line"></div>' +
            '</div>';
    }

    function leaderboardHtml(data) {
        var rows = asArray(data && data.rows);
        var wall = (data && data.wall) || {};
        var wallName = wall.name || 'Spray wall';
        var total = intOr(data && data.total_climbers, rows.length);
        var head = '<div class="spray-leaderboard-head">' +
            '<h3>' + esc(wallName) + '</h3>' +
            '<span class="spray-muted">' + total +
            ' climber' + (total === 1 ? '' : 's') + '</span></div>';
        if (!rows.length) {
            return '<div class="spray-leaderboard">' + head +
                '<p class="spray-muted spray-rank-empty">No sends on this board ' +
                'yet. Log one and take the first place.</p></div>';
        }

        function avatarFor(row) {
            return row.avatar ?
                '<img src="' + esc(row.avatar) + '" alt="" class="avatar-sm">' :
                '<span class="avatar-sm avatar-fallback" aria-hidden="true">' +
                esc((row.user || '?').charAt(0).toUpperCase()) + '</span>';
        }

        var top = rows.slice(0, 3);
        var order = top.length === 1 ? [0] : (top.length === 2 ? [1, 0] : [1, 0, 2]);
        var podium = '<div class="spray-podium' +
            (top.length === 1 ? ' is-solo' : '') + '">' +
            order.map(function (index) {
                var row = top[index];
                var place = intOr(row.rank, index + 1);
                return '<article class="spray-podium-card place-' + place + '" ' +
                    'aria-label="' + place + ' place, ' +
                    esc(row.user || 'climber') + '">' +
                    '<span class="spray-podium-rank" aria-hidden="true">' +
                    place + '</span>' +
                    '<span class="spray-podium-avatar">' + avatarFor(row) + '</span>' +
                    '<strong class="spray-podium-name">' +
                    esc(row.user || 'climber') + '</strong>' +
                    '<span class="spray-podium-points">' + intOr(row.points, 0) +
                    ' <small>pts</small></span>' +
                    '<span class="spray-podium-meta">' + intOr(row.sends, 0) +
                    ' sends</span>' +
                    '<span class="spray-podium-best">Best ' +
                    esc(row.best_grade || '—') + '</span></article>';
            }).join('') + '</div>';

        var rest = rows.slice(3);
        var table = '';
        if (rest.length) {
            var body = rest.map(function (row) {
                return '<tr>' +
                    '<td class="is-rank">' + intOr(row.rank, 0) + '</td>' +
                    '<td><span class="spray-rank-climber">' + avatarFor(row) +
                    '<strong>' + esc(row.user || 'climber') + '</strong></span></td>' +
                    '<td>' + intOr(row.sends, 0) + '</td>' +
                    '<td>' + esc(row.best_grade || '—') + '</td>' +
                    '<td class="is-points">' + intOr(row.points, 0) + '</td>' +
                    '</tr>';
            }).join('');
            table = '<div class="spray-rank-rest">' +
                '<h4>Everyone else</h4>' +
                '<table class="spray-rank-table"><thead><tr>' +
                '<th scope="col">#</th><th scope="col">Climber</th>' +
                '<th scope="col">Sends</th><th scope="col">Best</th>' +
                '<th scope="col">Points</th>' +
                '</tr></thead><tbody>' + body + '</tbody></table></div>';
        }

        return '<div class="spray-leaderboard">' + head + podium + table +
            '<p class="spray-muted spray-rank-note">10 + 5 × grade points a send, ' +
            'plus 5 for a flash.</p></div>';
    }

    function loadLeaderboard() {
        if (!leaderboardEl) return;
        leaderboardEl.innerHTML = leaderboardSkeletonHtml();
        leaderboardEl.setAttribute('aria-busy', 'true');
        api('leaderboard/' + wallQuery()).then(function (data) {
            leaderboardEl.innerHTML = leaderboardHtml(data);
            leaderboardEl.setAttribute('aria-busy', 'false');
        }).catch(function (error) {
            leaderboardEl.setAttribute('aria-busy', 'false');
            leaderboardEl.innerHTML = '<div class="spray-detail-error" role="alert">' +
                '<p>' + esc(errorLines(error)[0]) + '</p>' +
                '<button type="button" class="btn btn-sm btn-secondary" ' +
                'data-ranks-retry>Try again</button></div>';
        });
    }

    /* --- the climb bar and the log sheet ---------------------------------- */

    function selectedSummary() {
        var id = intOr(selectedId, 0);
        if (!id) return null;
        if (selectedDetail && intOr(selectedDetail.id, 0) === id) {
            return selectedDetail;
        }
        for (var i = 0; i < list.items.length; i += 1) {
            if (intOr(list.items[i].id, 0) === id) return list.items[i];
        }
        return null;
    }

    function gradeClass(grade) {
        return 'grade-color grade-' + String(grade || '').toLowerCase();
    }

    function updateBar() {
        if (!browseBar || !climbBar) return;
        var editing = mode === 'edit';
        var item = (editing || !selectedId) ? null : selectedSummary();
        if (editing) {
            browseBar.hidden = true;
            climbBar.hidden = true;
            return;
        }
        if (!item) {
            climbBar.hidden = true;
            browseBar.hidden = false;
            if (browseCount) {
                browseCount.textContent = list.total ?
                    (list.total + (list.total === 1 ? ' climb' : ' climbs')) :
                    'Climbs';
            }
            return;
        }
        browseBar.hidden = true;
        climbBar.hidden = false;
        var grade = item.grade || '—';
        if (climbGradeEl) {
            climbGradeEl.textContent = grade;
            climbGradeEl.className = 'spray-climb-grade ' + gradeClass(grade);
        }
        if (climbNameEl) climbNameEl.textContent = item.name || 'Climb';
        if (climbMetaEl) {
            var bits = [];
            var sends = intOr(item.send_count, intOr(item.ascent_count, 0));
            if (sends) bits.push(sends + (sends === 1 ? ' send' : ' sends'));
            if (item.stars) bits.push('★ ' + Number(item.stars).toFixed(1));
            asArray(item.style_labels).slice(0, 2).forEach(function (label) {
                bits.push(label);
            });
            if (item.status === 'draft') bits.push('Draft');
            climbMetaEl.textContent = bits.join(' · ');
        }
        var ascent = item.my_ascent;
        if (logBtn) {
            logBtn.classList.toggle('is-logged', !!ascent);
            logBtn.setAttribute('aria-label', ascent ?
                (ascentIsFlash(ascent) ?
                    'Flashed — change or clear your log' :
                    'Send logged — change or clear your log') :
                'Log this climb');
        }
        var index = detailIndex();
        if (climbPrev) climbPrev.disabled = index <= 0;
        if (climbNext) {
            climbNext.disabled = index < 0 || index >= list.items.length - 1;
        }
    }

    function selectionKey() {
        return 'summit:spray:' +
            ((currentWall && currentWall.slug) || WALL_SLUG || '') + ':last';
    }

    function rememberSelection(id) {
        try {
            if (id) window.localStorage.setItem(selectionKey(), String(id));
            else window.localStorage.removeItem(selectionKey());
        } catch (e) { /* private mode: no memory, no harm */ }
    }

    function restoreSelection() {
        if (selectedId) return;
        var saved = 0;
        try {
            saved = intOr(window.localStorage.getItem(selectionKey()), 0);
        } catch (e) { saved = 0; }
        if (!saved) return;
        var found = false;
        for (var i = 0; i < list.items.length; i += 1) {
            if (intOr(list.items[i].id, 0) === saved) { found = true; break; }
        }
        if (!found) return;
        selectProblem(saved, {stayClosed: true, skipRefresh: true});
    }

    function renderAttempts() {
        // Tries top out at 5+: nobody counts past that on a spray wall.
        var tries = clampInt(logAttempts, 1, 5);
        logAttempts = tries;
        if (attemptsValueEl) {
            attemptsValueEl.textContent = tries >= 5 ? '5+' : String(tries);
        }
        if (attemptsWordEl) {
            attemptsWordEl.textContent = tries === 1 ? 'try' : 'tries';
        }
        if (attemptsHintEl) {
            attemptsHintEl.textContent = tries === 1 ?
                'First go — this logs a flash.' :
                (tries >= 5 ? 'Five or more — logged as 5+.' :
                    ('Sent on try ' + tries + '.'));
        }
        if (attemptsConfirm) {
            attemptsConfirm.textContent = tries === 1 ?
                'Log the flash' : 'Log the send';
        }
        if (attemptsMinus) attemptsMinus.disabled = tries <= 1;
        if (attemptsPlus) attemptsPlus.disabled = tries >= 5;
    }

    var logSheetReturn = null;

    function openLogSheet(opener) {
        if (!AUTHED) { showSignIn(); return; }
        if (!selectedId) return;
        var item = selectedSummary();
        if (item && item.status === 'draft') {
            toast('Publish it first, then log the send.', 'info');
            return;
        }
        var ascent = item && item.my_ascent;
        logOriginalAttempts = ascent && ascent.attempts ?
            intOr(ascent.attempts, 0) : 0;
        logTriesTouched = false;
        if (ascent && ascent.attempts) {
            logAttempts = clampInt(ascent.attempts, 1, 5);
        }
        if (attemptsSubEl) {
            var name = (item && item.name) || 'this climb';
            var grade = (item && item.grade) || '';
            attemptsSubEl.textContent = grade ? (name + ' · ' + grade) : name;
        }
        if (attemptsClear) attemptsClear.hidden = !ascent;
        renderAttempts();
        if (attemptsEl) {
            attemptsEl.hidden = false;
            attemptsScrim.hidden = false;
            logSheetReturn = opener || null;
        }
    }

    function closeLogSheet() {
        if (attemptsEl) attemptsEl.hidden = true;
        if (attemptsScrim) attemptsScrim.hidden = true;
        if (logSheetReturn && logSheetReturn.focus) {
            try { logSheetReturn.focus({preventScroll: true}); }
            catch (e) { logSheetReturn.focus(); }
        }
        logSheetReturn = null;
    }

    function confirmLog() {
        var id = selectedId;
        if (!id) return;
        var attempts = clampInt(logAttempts, 1, 5);
        if (!logTriesTouched && logOriginalAttempts > 5) {
            attempts = logOriginalAttempts;
        }
        var label = attempts === 1 ? 'Flash' : 'Send';
        if (attemptsConfirm) attemptsConfirm.disabled = true;
        api('problems/' + id + '/log/', {
            method: 'POST',
            body: {attempts: attempts},
        }).then(function (payload) {
            applyStats(payload, id);
            updateBar();
            closeLogSheet();
            toast(label + ' logged.', 'ok');
            loadDetail(id, {quiet: true});
        }).catch(function (error) {
            toast(errorLines(error)[0], 'error');
        }).then(function () {
            if (attemptsConfirm) attemptsConfirm.disabled = false;
        });
    }

    /* --- create / edit --------------------------------------------------- */

    function captureDraft() {
        var roles = [];
        assignments.forEach(function (value, key) {
            roles.push(String(key) + ':' + value.role);
        });
        roles.sort();
        return JSON.stringify({
            name: nameInput ? nameInput.value : '',
            grade: gradeSelect ? gradeSelect.value : '',
            styles: selectedStyles.slice().sort(),
            description: descriptionInput ? descriptionInput.value : '',
            status: '',
            roles: roles,
        });
    }

    function isDirty() {
        return mode === 'edit' && captureDraft() !== initialSnapshot;
    }

    function setActiveRole(role) {
        activeRole = normaliseRole(role) || 'start';
        roleButtons.forEach(function (button) {
            button.setAttribute('aria-pressed',
                button.getAttribute('data-role') === activeRole ? 'true' : 'false');
        });
        announce('Active role: ' + roleLabel(activeRole) + '.');
    }

    function renderEditState() {
        var entries = assignmentEntries();
        drawRings(entries);
        applyLighting(entries);
        var counts = {start: 0, hand: 0, foot: 0, finish: 0};
        entries.forEach(function (entry) { counts[entry.role] += 1; });
        var total = entries.length;
        Array.prototype.forEach.call(roleCountEls, function (el) {
            var role = el.getAttribute('data-role-count');
            el.textContent = String(counts[role] || 0);
            el.classList.toggle('is-set', (counts[role] || 0) > 0);
        });
        if (publishBtn) {
            var publishable = total >= 2 &&
                counts.start >= 1 && counts.start <= 2 &&
                counts.finish >= 1 && counts.finish <= 2;
            publishBtn.disabled = !publishable;
            if (publishable) publishBtn.removeAttribute('title');
            else publishBtn.setAttribute('title',
                'Add 1–2 start holds and 1–2 finish holds to publish');
        }
        if (setterCount) {
            setterCount.textContent = total + ' hold' + (total === 1 ? '' : 's');
        }
        if (undoBtn) undoBtn.disabled = undoStack.length === 0;
        if (clearBtn) clearBtn.disabled = total === 0;
        if (formHolds) {
            if (!total) {
                formHolds.textContent = 'No holds yet — tap the board.';
            } else {
                var bits = ROLE_ORDER.filter(function (role) {
                    return counts[role] > 0;
                }).map(function (role) {
                    return counts[role] + ' ' + roleLabel(role).toLowerCase();
                });
                formHolds.textContent = total + ' hold' + (total === 1 ? '' : 's') +
                    ': ' + bits.join(' · ');
            }
        }
        if (formHint) {
            var problems = [];
            if (counts.start < 1 || counts.start > 2) {
                problems.push('1–2 start holds');
            }
            if (counts.finish < 1 || counts.finish > 2) {
                problems.push('1–2 finish holds');
            }
            if (total < 2) problems.push('at least 2 holds');
            formHint.textContent = problems.length ?
                'To publish, add ' + problems.join(' and ') +
                '. Save draft any time.' : '';
        }
        if (setterTitle) {
            var typed = nameInput ? nameInput.value.trim() : '';
            setterTitle.textContent = editingId ?
                ('Editing ' + (typed || 'problem')) : 'Setting new problem';
        }
    }

    function pushHistory() {
        undoStack.push(captureRoles());
        if (undoStack.length > 60) undoStack.shift();
    }

    function captureRoles() {
        var roles = {};
        assignments.forEach(function (value, key) {
            roles[String(key)] = value.role;
        });
        return roles;
    }

    function restoreRoles(snapshot) {
        assignments = new Map();
        Object.keys(snapshot || {}).forEach(function (key) {
            var hold = holdByKey[String(key)];
            if (hold) assignments.set(hold.key, {hold: hold, role: snapshot[key]});
        });
    }

    function assignHold(hold) {
        if (mode !== 'edit' || !hold) return;
        pushHistory();
        var existing = assignments.get(hold.key);
        var message;
        if (!existing) {
            assignments.set(hold.key, {hold: hold, role: activeRole});
            message = roleLabel(activeRole) + ' set on hold ' + hold.key + '.';
        } else if (existing.role === activeRole) {
            assignments.delete(hold.key);
            message = 'Hold ' + hold.key + ' cleared.';
        } else {
            assignments.set(hold.key, {hold: hold, role: activeRole});
            message = 'Hold ' + hold.key + ' changed to ' + roleLabel(activeRole) + '.';
        }
        renderEditState();
        announce(message);
    }

    function undoAssignment() {
        if (mode !== 'edit' || !undoStack.length) return;
        var snapshot = undoStack.pop();
        restoreRoles(snapshot);
        renderEditState();
        announce('Undone.');
    }

    function clearAssignments() {
        if (mode !== 'edit' || !assignments.size) return;
        pushHistory();
        assignments = new Map();
        renderEditState();
        announce('All holds cleared.');
    }

    function enterEdit(detail, options) {
        options = options || {};
        if (!AUTHED) {
            showSignIn();
            return;
        }
        if (currentWall && !currentWall.is_current) {
            toast('Old boards are read only. Switch to the current board to set.',
                'info');
            return;
        }
        if (detail) {
            var refs = asArray(detail.holds);
            var resolved = 0;
            refs.forEach(function (ref) {
                if (resolveHold(ref) && normaliseRole(ref && ref.role)) resolved += 1;
            });
            // Never let a half-loaded wall turn into a save that drops holds.
            if ((refs.length && (!holds.length || resolved < refs.length)) ||
                    (!refs.length && intOr(detail.hold_count, 0) > 0)) {
                toast('The wall is still loading — try editing again in a moment.',
                    'info');
                return;
            }
        }
        mode = 'edit';
        editingId = detail ? intOr(detail.id, 0) : null;
        assignments = new Map();
        undoStack = [];
        logAttempts = 1;
        activeRole = 'start';
        setActiveRole('start');

        if (detail) {
            asArray(detail.holds).forEach(function (ref) {
                var hold = resolveHold(ref);
                var role = normaliseRole(ref && ref.role);
                if (hold && role) assignments.set(hold.key, {hold: hold, role: role});
            });
            selectedId = editingId;
            if (nameInput) nameInput.value = detail.name || '';
            if (gradeSelect) {
                gradeSelect.value = GRADES.indexOf(detail.grade) >= 0 ?
                    detail.grade : 'V3';
            }
            if (descriptionInput) {
                descriptionInput.value = typeof detail.description === 'string' ?
                    detail.description : '';
            }
            selectedStyles = asArray(detail.styles).length
                ? detail.styles.slice()
                : (detail.style ? [detail.style] : []);
            selectedStyles = selectedStyles.filter(function (key) {
                return !!STYLE_LABELS[key];
            });
            renderStylePicker();
        } else {
            selectedId = null;
            if (nameInput) nameInput.value = '';
            if (gradeSelect) gradeSelect.value = 'V3';
            if (descriptionInput) descriptionInput.value = '';
            selectedStyles = [];
            renderStylePicker();
            syncUrl(null);
            clearBoardLighting();
            highlightCards();
        }

        if (formError) {
            formError.hidden = true;
            formError.textContent = '';
        }
        APP.classList.add('is-editing');
        updateBar();
        if (!isDesktop()) closePanel();
        if (scrim) scrim.hidden = true;
        if (panel) panel.style.removeProperty('--deck-h');
        if (options.openForm) APP.classList.add('is-form-open');
        else APP.classList.remove('is-form-open');
        window.setTimeout(remeasureBoard, 30);
        if (setterDock) setterDock.hidden = false;
        renderEditState();
        initialSnapshot = captureDraft();

        var openForm = !!options.openForm;
        if (isDesktop() || openForm) {
            showView('edit', {opener: options.opener});
        } else {
            setView('edit');
            var active = roleButtons.filter(function (button) {
                return button.getAttribute('data-role') === activeRole;
            })[0];
            if (active && active.focus) {
                try { active.focus({preventScroll: true}); } catch (e) { active.focus(); }
            }
        }
        announce('Setting mode on. Tap holds to assign the active role. ' +
            'Undo is available; Escape cancels.');
    }

    function exitEditMode(options) {
        options = options || {};
        var wasEditing = editingId;
        mode = 'browse';
        editingId = null;
        if (tapTimer) {
            clearTimeout(tapTimer);
            tapTimer = 0;
        }
        APP.classList.remove('is-editing');
        APP.classList.remove('is-form-open');
        updateBar();
        if (panel) panel.style.removeProperty('--deck-h');
        window.setTimeout(remeasureBoard, 30);
        if (setterDock) setterDock.hidden = true;
        undoStack = [];
        if (!options.keepRings) {
            if (wasEditing && detailCache[wasEditing] && selectedId === wasEditing) {
                applyDetailVisuals(detailCache[wasEditing].data);
            } else {
                restoreSelectionVisuals();
            }
        }
        setPanelTitle();
    }

    // Topbar navigation must not silently throw away holds being painted.
    function leaveEditIfNeeded() {
        if (mode !== 'edit') return true;
        if (savingProblem) {
            toast('Still saving that problem…', 'info');
            return false;
        }
        return cancelEdit();
    }

    function cancelEdit(force) {
        if (mode !== 'edit') return true;
        if (!force && isDirty() && !window.confirm(
                'Discard this problem? Unsaved changes will be lost.')) {
            return false;
        }
        var wasEditing = editingId;
        exitEditMode();
        setView('list');
        if (!isDesktop()) closePanel(true);
        if (wasEditing) {
            announce('Setting cancelled. Your saved problem is unchanged.');
        } else {
            announce('Setting cancelled.');
        }
        return true;
    }

    function showFormErrors(lines) {
        if (!formError) return;
        var list = asArray(lines).filter(Boolean);
        if (!list.length) {
            formError.hidden = true;
            formError.textContent = '';
            return;
        }
        formError.innerHTML = list.length === 1 ?
            esc(list[0]) :
            '<ul>' + list.map(function (line) {
                return '<li>' + esc(line) + '</li>';
            }).join('') + '</ul>';
        formError.hidden = false;
        if (panelBody) panelBody.scrollTop = 0;
        formError.scrollIntoView({block: 'nearest'});
    }

    function saveProblem(status, button) {
        if (mode !== 'edit' || savingProblem) return;
        savingProblem = true;
        var name = nameInput ? nameInput.value.trim() : '';
        var grade = gradeSelect ? gradeSelect.value : '';
        var description = descriptionInput ? descriptionInput.value.trim() : '';
        var entries = assignmentEntries();
        var counts = {start: 0, hand: 0, foot: 0, finish: 0};
        entries.forEach(function (entry) { counts[entry.role] += 1; });
        var errors = [];
        if (name.length < 2 || name.length > 120) {
            errors.push('Name must be 2–120 characters.');
        }
        if (GRADES.indexOf(grade) < 0) {
            errors.push('Choose a grade from V0 to V10.');
        }
        if (entries.length > 60) {
            errors.push('A problem can use at most 60 holds.');
        }
        if (status === 'published') {
            if (entries.length < 2) {
                errors.push('Publishing needs at least 2 holds.');
            }
            if (counts.start < 1 || counts.start > 2) {
                errors.push('Publishing needs 1–2 start holds (you have ' +
                    counts.start + ').');
            }
            if (counts.finish < 1 || counts.finish > 2) {
                errors.push('Publishing needs 1–2 finish holds (you have ' +
                    counts.finish + ').');
            }
        }
        if (errors.length) {
            savingProblem = false;
            showFormErrors(errors);
            return;
        }
        showFormErrors([]);
        var holdsPayload = entries.map(function (entry) {
            return {id: entry.hold.key, role: entry.role};
        });
        var path = editingId ? 'problems/' + editingId + '/update/' : 'problems/';
        var submitButtons = form ?
            Array.prototype.slice.call(form.querySelectorAll('button[type="submit"]')) : [];
        submitButtons.forEach(function (submit) { submit.disabled = true; });
        if (button) button.disabled = true;
        api(path, {
            method: 'POST',
            body: {
                name: name,
                grade: grade,
                description: description,
                styles: selectedStyles,
                holds: holdsPayload,
                status: status,
            },
        }).then(function (data) {
            var detail = data && typeof data === 'object' ? data : {};
            var savedId = intOr(detail.id, editingId || 0);
            if (savedId) {
                detail.id = savedId;
                cacheDetail(detail);
            }
            exitEditMode({keepRings: true});
            toast(status === 'published' ? 'Problem published.' : 'Draft saved.', 'ok');
            if (savedId) {
                // Publish/draft saved: drop back to the wall with the
                // new climb lit, rather than leaving the form in the way.
                selectProblem(savedId, {
                    detail: detail.id ? detail : null,
                });
            } else {
                selectedId = null;
                selectedDetail = null;
                clearBoardLighting();
                syncUrl(null);
                setView('list');
                announce('Saved. Find it in the problem list.');
            }
            loadProblems();
        }).catch(function (error) {
            showFormErrors(errorLines(error));
            toast(errorLines(error)[0], 'error');
        }).then(function () {
            savingProblem = false;
            submitButtons.forEach(function (submit) { submit.disabled = false; });
            if (button && button.isConnected) button.disabled = false;
            if (mode === 'edit') renderEditState();
        });
    }

    function onFormSubmit(event) {
        event.preventDefault();
        var submitter = event.submitter;
        // The button is the status: Save draft keeps it private,
        // Publish puts it on the wall. No separate visibility control.
        var status = (submitter && submitter.getAttribute('data-save-status')) ||
            'draft';
        saveProblem(status === 'published' ? 'published' : 'draft', submitter);
    }

    /* --- board event bindings ------------------------------------------- */

    function bindBoard() {
        var retry = $('spray-board-retry');
        if (retry) {
            retry.addEventListener('click', function () {
                loadBoard();
            });
        }
        var fit = $('spray-fit');
        if (fit) {
            fit.addEventListener('click', function () {
                fitBoard();
            });
        }
        if (wallSelect) {
            wallSelect.addEventListener('change', function () {
                if (!leaveEditIfNeeded()) {
                    wallSelect.value = (currentWall && currentWall.slug) || WALL_SLUG;
                    return;
                }
                location.href = '/spray/?wall=' + encodeURIComponent(wallSelect.value);
            });
        }
        if (openListBtn) {
            openListBtn.addEventListener('click', function () {
                if (!leaveEditIfNeeded()) return;
                openSheetFor('list');
                window.requestAnimationFrame(scrollSelectedIntoView);
            });
        }
        if (browseClimbs) {
            browseClimbs.addEventListener('click', function () {
                if (!leaveEditIfNeeded()) return;
                openSheetFor('list');
                window.requestAnimationFrame(scrollSelectedIntoView);
            });
        }
        if (newBtn) newBtn.addEventListener('click', startNewProblem);
        var sheetNew = $('spray-new-sheet');
        if (sheetNew) sheetNew.addEventListener('click', startNewProblem);
        if (panelBack) panelBack.addEventListener('click', goBack);
        if (sheetClose) {
            sheetClose.addEventListener('click', function () { closePanel(); });
        }
        if (scrim) scrim.addEventListener('click', function () { closePanel(); });
        if (ranksLink) {
            ranksLink.addEventListener('click', function (event) {
                event.preventDefault();
                if (!leaveEditIfNeeded()) return;
                openSheetFor('ranks');
                loadLeaderboard();
            });
        }
        if (leaderboardEl) {
            leaderboardEl.addEventListener('click', function (event) {
                if (event.target.closest('[data-ranks-retry]')) loadLeaderboard();
            });
        }
        if (climbPrev) {
            climbPrev.addEventListener('click', function () { stepProblem(-1); });
        }
        if (climbNext) {
            climbNext.addEventListener('click', function () { stepProblem(1); });
        }
        if (climbMain) {
            climbMain.addEventListener('click', function () {
                if (!selectedId) return;
                openSheetFor('detail');
            });
        }
        if (logBtn) {
            logBtn.addEventListener('click', function () { openLogSheet(logBtn); });
        }
        if (attemptsMinus) {
            attemptsMinus.addEventListener('click', function () {
                logTriesTouched = true;
                logAttempts = clampInt(logAttempts - 1, 1, 5);
                renderAttempts();
            });
        }
        if (attemptsPlus) {
            attemptsPlus.addEventListener('click', function () {
                logTriesTouched = true;
                logAttempts = clampInt(logAttempts + 1, 1, 5);
                renderAttempts();
            });
        }
        if (attemptsConfirm) {
            attemptsConfirm.addEventListener('click', function () {
                confirmLog();
            });
        }
        if (attemptsClear) {
            attemptsClear.addEventListener('click', function () {
                var id = selectedId;
                if (!id) return;
                api('problems/' + id + '/log/', {method: 'DELETE'})
                    .then(function (payload) {
                        applyStats(payload, id);
                        updateBar();
                        closeLogSheet();
                        toast('Log cleared.', 'ok');
                        loadDetail(id, {quiet: true});
                    }).catch(function (error) {
                        toast(errorLines(error)[0], 'error');
                    });
            });
        }
        var attemptsCancel = $('spray-attempts-cancel');
        if (attemptsCancel) {
            attemptsCancel.addEventListener('click', closeLogSheet);
        }
        if (attemptsScrim) {
            attemptsScrim.addEventListener('click', closeLogSheet);
        }
    }

    function startNewProblem() {
        if (!AUTHED) { showSignIn(); return; }
        if (!leaveEditIfNeeded()) return;
        enterEdit(null, {openForm: false, opener: newBtn});
    }

    function scrollSelectedIntoView() {
        if (!listEl) return;
        var card = listEl.querySelector('.spray-card.is-selected');
        if (card && card.scrollIntoView) card.scrollIntoView({block: 'nearest'});
    }

    function bindGrabber() {
        // Swipe the sheet down to dismiss. The wall keeps its place.
        var grabber = $('spray-grabber');
        if (!grabber || !panel) return;
        var startY = 0;
        var dragging = false;
        grabber.addEventListener('pointerdown', function (event) {
            if (isDesktop()) return;
            dragging = true;
            startY = event.clientY;
            try { grabber.setPointerCapture(event.pointerId); }
            catch (e) { /* older browsers */ }
        });
        grabber.addEventListener('pointermove', function (event) {
            if (!dragging) return;
            var dy = Math.max(0, event.clientY - startY);
            panel.style.transform = 'translateY(' + dy.toFixed(0) + 'px)';
        });
        function end(event) {
            if (!dragging) return;
            dragging = false;
            panel.style.removeProperty('transform');
            if (event.clientY - startY > 64) closePanel();
        }
        grabber.addEventListener('pointerup', end);
        grabber.addEventListener('pointercancel', end);
    }

    function bindPanelKeyboard() {
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                if (attemptsEl && !attemptsEl.hidden) {
                    closeLogSheet();
                    return;
                }
                if (mode === 'edit') {
                    cancelEdit();
                    return;
                }
                if (panelOpen && !isDesktop()) {
                    closePanel();
                    return;
                }
                // A sheet that is already sliding away keeps its content until
                // it is gone (see closePanel); don't swap the view underneath
                // it on a second Escape.
                if (viewName !== 'list' && !sheetCloseTimer) {
                    setView('list');
                    focusListTarget();
                    return;
                }
                if (toastEl && !toastEl.hidden) toastEl.hidden = true;
                return;
            }
            if (viewName === 'detail' &&
                    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                var tag = (event.target && event.target.tagName) || '';
                if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
                event.preventDefault();
                stepProblem(event.key === 'ArrowLeft' ? -1 : 1);
            }
        });
    }

    function bindBreakpoints() {
        if (!isDesktopQuery) return;
        var handler = function () {
            // Desktop docks the climbs as a sidebar; a phone gets the
            // sheet back as a modal that opens on demand.
            if (isDesktop()) {
                panelOpen = true;
                if (panel) {
                    panel.classList.remove('is-hidden');
                    panel.classList.add('open');
                    panel.hidden = false;
                }
                setPanelHidden(false);
                setPanelModal();
                if (scrim) scrim.hidden = true;
            } else {
                closePanel();
                setPanelModal();
            }
            if (stage) stage.inert = false;
            setPanelTitle();
            syncSheetTrigger();
            window.requestAnimationFrame(function () {
                fitBoard();
            });
        };
        if (isDesktopQuery.addEventListener) isDesktopQuery.addEventListener('change', handler);
        else if (isDesktopQuery.addListener) isDesktopQuery.addListener(handler);
    }

    /* --- list event bindings -------------------------------------------- */

    function bindList() {
        if (listEl) {
            listEl.addEventListener('click', function (event) {
                var share = event.target.closest('[data-share-problem]');
                if (share) {
                    event.preventDefault();
                    event.stopPropagation();
                    var shareId = intOr(share.getAttribute('data-share-problem'), 0);
                    if (!shareId) return;
                    var shareItem = null;
                    list.items.forEach(function (candidate) {
                        if (intOr(candidate.id, 0) === shareId) shareItem = candidate;
                    });
                    shareProblem(shareItem || {id: shareId,
                        name: share.getAttribute('aria-label') || 'Spray problem'});
                    return;
                }
                var button = event.target.closest('[data-problem-id]');
                if (!button) return;
                var id = intOr(button.getAttribute('data-problem-id'), 0);
                if (!id) return;
                selectProblem(id, {opener: button, forceFocus: false});
            });
        }
        if (qInput) {
            var runSearch = debounce(function () {
                filters.q = qInput.value.trim();
                loadProblems();
            }, 300);
            qInput.addEventListener('input', function () {
                syncFilterClear();
                runSearch();
            });
            qInput.addEventListener('search', function () {
                syncFilterClear();
                filters.q = qInput.value.trim();
                loadProblems();
            });
        }
        if (qClear) {
            qClear.addEventListener('click', function () {
                if (!qInput) return;
                qInput.value = '';
                syncFilterClear();
                filters.q = '';
                loadProblems();
                qInput.focus();
            });
        }
        function onGradeRangeChange() {
            var min = gradeMin ? gradeMin.value : '';
            var max = gradeMax ? gradeMax.value : '';
            if (min && max && gradeNumber(min) > gradeNumber(max)) {
                if (document.activeElement === gradeMin && gradeMax) gradeMax.value = min;
                else if (gradeMin) gradeMin.value = max;
            }
            filters.gradeMin = gradeMin ? gradeMin.value : '';
            filters.gradeMax = gradeMax ? gradeMax.value : '';
            loadProblems();
        }
        if (gradeMin) gradeMin.addEventListener('change', onGradeRangeChange);
        if (gradeMax) gradeMax.addEventListener('change', onGradeRangeChange);
        if (sortSelect) {
            sortSelect.addEventListener('change', function () {
                filters.sort = sortSelect.value || 'popular';
                loadProblems();
            });
        }
        if (starsSelect) {
            starsSelect.addEventListener('change', function () {
                filters.stars = intOr(starsSelect.value, 0);
                loadProblems();
            });
        }
        statusButtons.forEach(function (button) {
            button.addEventListener('click', function () {
                filters.status = button.getAttribute('data-status-filter') || 'all';
                setStatusPressed();
                loadProblems();
            });
        });
        styleButtons.forEach(function (button) {
            button.addEventListener('click', function () {
                var key = button.getAttribute('data-style-filter');
                var index = filters.styles.indexOf(key);
                if (index >= 0) filters.styles.splice(index, 1);
                else filters.styles.push(key);
                setStylePressed();
                loadProblems();
            });
        });
        if (resetBtn) {
            resetBtn.addEventListener('click', resetFilters);
        }
        var emptyReset = $('spray-list-empty-reset');
        if (emptyReset) {
            emptyReset.addEventListener('click', function () {
                if (isFiltered()) resetFilters();
                else if (currentWall && !currentWall.is_current) {
                    location.href = '/spray/';
                } else if (!AUTHED) showSignIn();
                else enterEdit(null, {openForm: false, opener: newBtn});
            });
        }
        var retry = $('spray-list-retry');
        if (retry) {
            retry.addEventListener('click', function () {
                loadProblems();
            });
        }
        if (loadMoreBtn) {
            loadMoreBtn.addEventListener('click', function () {
                if (list.hasMore && !list.loading) loadProblems({append: true});
            });
        }
        if (statusFilter) statusFilter.hidden = !AUTHED;
        setStatusPressed();
        filterToggles.forEach(function (toggle) {
            toggle.addEventListener('click', function () {
                setFilterOpen(!filtersEl.classList.contains('is-open'));
            });
        });
        var filterDone = $('spray-filter-done');
        if (filterDone) {
            filterDone.addEventListener('click', function () {
                setFilterOpen(false);
            });
        }
        var filterClose = $('spray-filter-close');
        if (filterClose) {
            filterClose.addEventListener('click', function () {
                setFilterOpen(false);
                if (filterToggle) filterToggle.focus({preventScroll: true});
            });
        }
        // Swipe the detail card left/right to step through the filtered
        // climbs. Vertical drags stay with the panel's own scroll.
        var swipe = null;
        if (detailEl) {
            detailEl.addEventListener('pointerdown', function (event) {
                if (viewName !== 'detail') return;
                if (event.pointerType === 'mouse') return;
                if (event.target.closest('button, a, input, select, textarea')) return;
                swipe = {x: event.clientX, y: event.clientY};
            });
            detailEl.addEventListener('pointerup', function (event) {
                if (!swipe || viewName !== 'detail') { swipe = null; return; }
                var dx = event.clientX - swipe.x;
                var dy = event.clientY - swipe.y;
                swipe = null;
                if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
                stepProblem(dx < 0 ? 1 : -1);
            });
            detailEl.addEventListener('pointercancel', function () {
                swipe = null;
            });
        }
    }

    /* --- edit event bindings -------------------------------------------- */

    function bindEdit() {
        roleButtons.forEach(function (button) {
            button.addEventListener('click', function () {
                setActiveRole(button.getAttribute('data-role'));
            });
        });
        if (undoBtn) undoBtn.addEventListener('click', undoAssignment);
        if (clearBtn) clearBtn.addEventListener('click', clearAssignments);
        var cancelDock = $('spray-cancel-edit');
        if (cancelDock) cancelDock.addEventListener('click', function () { cancelEdit(); });
        var formCancel = $('spray-form-cancel');
        if (formCancel) formCancel.addEventListener('click', function () { cancelEdit(); });
        if (detailsBtn) {
            detailsBtn.addEventListener('click', function () {
                if (mode !== 'edit') return;
                APP.classList.add('is-form-open');
                showView('edit', {opener: detailsBtn});
                window.setTimeout(remeasureBoard, 30);
            });
        }
        if (form) form.addEventListener('submit', onFormSubmit);
        if (nameInput) {
            nameInput.addEventListener('input', function () {
                if (!setterTitle) return;
                var typed = nameInput.value.trim();
                setterTitle.textContent = editingId ?
                    ('Editing ' + (typed || 'problem')) : 'Setting new problem';
            });
        }
        window.addEventListener('beforeunload', function (event) {
            if (mode === 'edit' && isDirty()) {
                event.preventDefault();
                event.returnValue = '';
                return '';
            }
            return undefined;
        });
    }

    /* --- init ------------------------------------------------------------ */

    function init() {
        populateGradeSelects();
        bindBoard();
        bindList();
        bindEdit();
        bindPanelKeyboard();
        bindGrabber();
        bindBreakpoints();
        bindViewportTaps();
        if (detailEl) {
            detailEl.addEventListener('click', function (event) {
                var step = event.target.closest('[data-step-problem]');
                if (step) {
                    stepProblem(intOr(step.getAttribute('data-step-problem'), 0));
                    return;
                }
                onDetailClick(event);
            });
        }
        window.addEventListener('online', function () {
            syncOnline();
            toast('Back online.', 'ok');
        });
        window.addEventListener('offline', function () {
            syncOnline();
            toast('You are offline. Changes will not save.', 'error');
        });
        syncOnline();

        // Switching themes changes whether the board's paint needs the paper
        // grade; repaint it in place, leaving the zoom and the lit climb alone.
        if (window.MutationObserver && document.documentElement) {
            new MutationObserver(function () {
                paintBoard();
            }).observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['data-theme'],
            });
        }

        createWallView();
        setView('list');
        setPanelModal();
        // The wall is the page: the climbs sheet opens on demand.
        panelOpen = !isDesktop();
        setPanelHidden(panelOpen);
        if (panel) {
            panel.classList.remove('open');
            panel.hidden = panelOpen;
        }
        if (scrim) scrim.hidden = true;
        if (stage) stage.inert = false;
        setFilterOpen(false);
        updateFilterBadge();
        setActiveRole('start');
        if (qClear) syncFilterClear();

        loadProblems();
        if (deepLinkId) {
            selectProblem(deepLinkId, {fromDeepLink: true, forceFocus: true});
        }
        var boardPromise = loadBoard();
        if (boardPromise && boardPromise.then) {
            boardPromise.then(function (ok) {
                if (!ok) return;
                if (deepLinkId && selectedId === deepLinkId && selectedDetail) {
                    applyDetailVisuals(selectedDetail);
                }
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
