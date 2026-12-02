/* Invite and share plumbing for Summit Map.
 *
 * One quiet growth loop, in the places where sharing is a natural
 * afterthought: the app-bar share button opens an invite sheet, and
 * any page can call window.summitShare() from a contextual button
 * (climb sheet, after a send, leaderboard, profile).
 *
 * Native share sheet where the browser offers one; clipboard copy as
 * the fallback. No tracking, no third-party scripts.
 */
(function () {
    'use strict';

    var sheet = document.getElementById('invite');
    var openBtn = document.getElementById('invite-open');
    if (!sheet || !openBtn) return;

    var canvas = document.getElementById('invite-qr');
    var qrWrap = document.getElementById('invite-qr-wrap');
    var urlInput = document.getElementById('invite-url');
    var note = document.getElementById('invite-note');
    var copyBtn = document.getElementById('invite-copy');
    var shareBtn = document.getElementById('invite-share');
    var lastFocus = null;

    function siteUrl() {
        return window.location.origin + '/';
    }

    function inviteText() {
        return 'Summit Map — every climb on the wall, mapped and logged.';
    }

    /* --- Small shared helpers --------------------------------------- */

    function toast(message) {
        var wrap = document.querySelector('.toast-wrap');
        if (!wrap) {
            wrap = document.createElement('div');
            wrap.className = 'toast-wrap';
            wrap.setAttribute('role', 'status');
            wrap.setAttribute('aria-live', 'polite');
            document.body.appendChild(wrap);
        }
        var el = document.createElement('div');
        el.className = 'toast';
        el.textContent = message;
        wrap.appendChild(el);
        window.setTimeout(function () {
            el.classList.add('is-out');
            window.setTimeout(function () { el.remove(); }, 190);
        }, 2600);
    }

    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).then(function () {
                return true;
            }).catch(function () { return legacyCopy(text); });
        }
        return Promise.resolve(legacyCopy(text));
    }

    function legacyCopy(text) {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '-1000px';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        area.remove();
        return ok;
    }

    function nativeShare(payload) {
        if (typeof navigator.share !== 'function') return Promise.resolve(false);
        return navigator.share(payload).then(function () {
            return true;
        }).catch(function (err) {
            // The user closing the OS share sheet is not a failure.
            if (err && err.name === 'AbortError') return true;
            return false;
        });
    }

    /* --- QR ---------------------------------------------------------- */

    var qrLoading = false;
    var qrLoaded = false;

    function drawQr(url) {
        if (!window.qrcode || !canvas) return false;
        try {
            var qr = window.qrcode(0, 'M');
            qr.addData(url);
            qr.make();
            var count = qr.getModuleCount();
            var quiet = 4;
            var cell = Math.max(4, Math.ceil(344 / (count + quiet * 2)));
            var size = (count + quiet * 2) * cell;
            canvas.width = size;
            canvas.height = size;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, size, size);
            ctx.fillStyle = '#0b1520';
            for (var r = 0; r < count; r += 1) {
                for (var c = 0; c < count; c += 1) {
                    if (qr.isDark(r, c)) {
                        ctx.fillRect((c + quiet) * cell, (r + quiet) * cell,
                            cell, cell);
                    }
                }
            }
            if (qrWrap) qrWrap.classList.remove('is-loading');
            return true;
        } catch (e) {
            return false;
        }
    }

    function ensureQr(url) {
        if (qrLoaded) return;
        if (window.qrcode) {
            qrLoaded = drawQr(url);
            return;
        }
        if (qrLoading) return;
        qrLoading = true;
        var src = sheet.getAttribute('data-qr-src');
        if (!src) return;
        var script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = function () {
            qrLoading = false;
            qrLoaded = drawQr(url);
        };
        script.onerror = function () {
            qrLoading = false;
            if (qrWrap) qrWrap.classList.add('is-empty');
        };
        document.head.appendChild(script);
    }

    /* --- Invite sheet ------------------------------------------------- */

    function openSheet() {
        lastFocus = document.activeElement;
        var url = siteUrl();
        if (urlInput) urlInput.value = url;
        if (note) note.textContent = '';
        sheet.classList.add('is-open');
        sheet.setAttribute('aria-hidden', 'false');
        openBtn.setAttribute('aria-expanded', 'true');
        ensureQr(url);
        // Do not focus an input on phones: it opens the keyboard and
        // turns an invitation into a form. Keyboard users get a target.
        if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
            var close = sheet.querySelector('.invite-x');
            if (close) close.focus();
        }
    }

    function closeSheet() {
        sheet.classList.remove('is-open');
        sheet.setAttribute('aria-hidden', 'true');
        openBtn.setAttribute('aria-expanded', 'false');
        if (lastFocus && lastFocus.focus) lastFocus.focus();
        lastFocus = null;
    }

    function isOpen() {
        return sheet.classList.contains('is-open');
    }

    openBtn.addEventListener('click', openSheet);
    document.querySelectorAll('[data-invite-open]').forEach(function (btn) {
        btn.addEventListener('click', openSheet);
    });
    sheet.addEventListener('click', function (e) {
        if (e.target.closest('[data-invite-close]')) closeSheet();
    });
    document.addEventListener('keydown', function (e) {
        if (!isOpen()) return;
        if (e.key === 'Escape') {
            closeSheet();
            return;
        }
        // Keep tab inside the dialog while it is open.
        if (e.key !== 'Tab') return;
        var focusable = sheet.querySelectorAll(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!focusable.length) return;
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        } else if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        }
    });

    if (copyBtn) copyBtn.addEventListener('click', function () {
        copyText(siteUrl()).then(function (ok) {
            if (note) note.textContent = ok ? 'Link copied.' : 'Could not copy — select the link instead.';
        });
    });

    if (shareBtn) shareBtn.addEventListener('click', function () {
        var url = siteUrl();
        var text = inviteText();
        nativeShare({ title: 'Summit Map', text: text, url: url }).then(function (shared) {
            if (shared) return;
            return copyText(text + '\n' + url).then(function (ok) {
                if (note) note.textContent = ok ? 'Link copied.' : 'Could not share — copy the link instead.';
            });
        });
    });

    /* --- Public API used by contextual share buttons ------------------ */

    window.summitToast = toast;
    // A direct invite link: summit.andw.net/#invite opens the sheet.
    if (window.location.hash === '#invite') openSheet();

    window.summitShare = function (opts) {
        opts = opts || {};
        var url = opts.url || siteUrl();
        var title = opts.title || 'Summit Map';
        var text = opts.text || inviteText();
        return nativeShare({ title: title, text: text, url: url }).then(function (shared) {
            if (shared) return true;
            return copyText(text + '\n' + url).then(function (ok) {
                toast(ok ? 'Link copied' : 'Could not copy the link');
                return ok;
            });
        });
    };
})();
