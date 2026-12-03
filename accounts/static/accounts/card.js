/* Climber card: a light that follows the phone, and a real download.
 *
 * The card is deliberately server-rendered; this file only adds the
 * two things a still page cannot do. The sheen follows device tilt
 * where the browser allows it and falls back to the pointer on a
 * desktop. Download draws the card to a canvas at 1080x720, so the
 * saved image is a proper share card rather than a screenshot.
 */
(function () {
    'use strict';

    var card = document.querySelector('.profile-card');
    if (!card) return;

    var reduceMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* --- Sheen ------------------------------------------------------- */

    function initSheen() {
        var shine = card.querySelector('.profile-card-shine');
        if (!shine) return;
        card.classList.add('is-shiny');
        if (reduceMotion) return;

        var frame = null;
        var target = { x: 58, y: 28, tilt: 0 };

        function clamp(n, min, max) {
            return Math.max(min, Math.min(max, n));
        }

        function paint() {
            frame = null;
            card.style.setProperty('--shine-x', target.x.toFixed(1) + '%');
            card.style.setProperty('--shine-y', target.y.toFixed(1) + '%');
            card.style.setProperty('--shine-tilt', target.tilt.toFixed(1) + 'deg');
        }

        function move(x, y, tilt) {
            target.x = clamp(x, 4, 96);
            target.y = clamp(y, 6, 94);
            target.tilt = clamp(tilt, -12, 12);
            if (frame) return;
            frame = window.requestAnimationFrame(paint);
        }

        function onOrient(event) {
            if (event.gamma == null && event.beta == null) return;
            // gamma: left/right tilt. beta: front/back tilt. Centre a
            // phone held at a normal reading angle, not flat on a table.
            var gamma = event.gamma || 0;
            var beta = event.beta == null ? 55 : event.beta;
            move(50 + gamma * 1.15, 30 + (beta - 55) * 0.72, gamma * 0.22);
        }

        function listenForTilt() {
            window.addEventListener('deviceorientation', onOrient, { passive: true });
        }

        var needsPermission = window.DeviceOrientationEvent &&
            typeof window.DeviceOrientationEvent.requestPermission === 'function';

        if (needsPermission) {
            // iOS only offers motion after a gesture. Ask once, quietly,
            // on the first interaction with the card.
            card.addEventListener('click', function () {
                window.DeviceOrientationEvent.requestPermission().then(function () {
                    // Chrome exposes the method but does not gate events;
                    // listening anyway is harmless where permission is denied.
                    listenForTilt();
                }).catch(listenForTilt);
            }, { once: true });
        } else if (window.DeviceOrientationEvent) {
            listenForTilt();
        }

        card.addEventListener('pointermove', function (event) {
            if (event.pointerType === 'touch') return;
            var box = card.getBoundingClientRect();
            move(((event.clientX - box.left) / box.width) * 100,
                 ((event.clientY - box.top) / box.height) * 100,
                 ((event.clientX - box.left) / box.width - 0.5) * 24);
        });
        card.addEventListener('pointerleave', function () {
            move(58, 28, 0);
        });
    }

    /* --- Download ---------------------------------------------------- */

    function cssVar(name, fallback) {
        var value = window.getComputedStyle(document.documentElement)
            .getPropertyValue(name).trim();
        return value || fallback;
    }

    function bodyText(el, fallback) {
        return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : fallback;
    }

    function roundRect(ctx, x, y, w, h, r) {
        if (typeof ctx.roundRect === 'function') {
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, r);
            return;
        }
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    function ellipsize(ctx, text, maxWidth) {
        if (ctx.measureText(text).width <= maxWidth) return text;
        var cut = text;
        while (cut.length > 1 && ctx.measureText(cut + '…').width > maxWidth) {
            cut = cut.slice(0, -1);
        }
        return cut + '…';
    }

    function drawCover(ctx, image, x, y, w, h, r) {
        var iw = image.naturalWidth || image.width;
        var ih = image.naturalHeight || image.height;
        if (!iw || !ih) return false;
        var scale = Math.max(w / iw, h / ih);
        var dw = iw * scale;
        var dh = ih * scale;
        ctx.save();
        roundRect(ctx, x, y, w, h, r);
        ctx.clip();
        ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
        ctx.restore();
        return true;
    }

    function renderCard() {
        var width = 1080;
        var height = 720;
        var canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        var ctx = canvas.getContext('2d');
        var surface = cssVar('--surface', '#111820');
        var surface2 = cssVar('--surface-2', '#1a232e');
        var text = cssVar('--text', '#eef3f8');
        var muted = cssVar('--muted', '#94a3b3');
        var border = cssVar('--border-soft', 'rgba(255,255,255,.12)');
        var accent = cssVar('--accent', '#6ee7b7');
        var accentInk = cssVar('--accent-ink', '#061018');
        var star = cssVar('--star', '#f5c451');

        var identity = card.querySelector('.profile-card-identity h2');
        var display = window.getComputedStyle(identity).fontFamily;
        var body = window.getComputedStyle(card).fontFamily;
        var mono = window.getComputedStyle(
            card.querySelector('.profile-card-brand')).fontFamily;

        // Ground: theme surface, a wash of accent, and the card's dots.
        var ground = ctx.createLinearGradient(0, 0, width, height);
        ground.addColorStop(0, surface);
        ground.addColorStop(1, surface2);
        ctx.fillStyle = ground;
        ctx.fillRect(0, 0, width, height);

        var glow = ctx.createRadialGradient(940, -40, 0, 940, -40, 520);
        glow.addColorStop(0, accent);
        glow.addColorStop(1, 'transparent');
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;

        ctx.fillStyle = text;
        ctx.globalAlpha = 0.06;
        for (var dotX = 760; dotX < width; dotX += 26) {
            for (var dotY = 28; dotY < 300; dotY += 26) {
                ctx.beginPath();
                ctx.arc(dotX, dotY, 1.4, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.globalAlpha = 1;

        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.20;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(1010, 20, 150, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;

        var pad = 64;

        // Brand and card tag.
        ctx.textBaseline = 'alphabetic';
        ctx.font = '800 30px ' + mono;
        ctx.fillStyle = text;
        ctx.fillText('summit', pad, 78);
        var summitWidth = ctx.measureText('summit').width;
        ctx.fillStyle = accent;
        ctx.fillText('_map', pad + summitWidth, 78);

        ctx.font = '700 17px ' + display;
        var tag = 'CLIMBER CARD';
        var tagWidth = ctx.measureText(tag).width + 34;
        var tagX = width - pad - tagWidth;
        roundRect(ctx, tagX, 52, tagWidth, 36, 18);
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = accent;
        ctx.fillText(tag, tagX + 17, 76);

        // Avatar.
        var avatar = card.querySelector('.profile-card-avatar-media img');
        var avatarX = pad;
        var avatarY = 146;
        var avatarSize = 152;
        var avatarRadius = 34;
        ctx.save();
        roundRect(ctx, avatarX, avatarY, avatarSize, avatarSize, avatarRadius);
        ctx.clip();
        ctx.fillStyle = surface2;
        ctx.fillRect(avatarX, avatarY, avatarSize, avatarSize);
        var drewImage = avatar && avatar.complete &&
            drawCover(ctx, avatar, avatarX, avatarY, avatarSize, avatarSize,
                avatarRadius);
        if (!drewImage) {
            var initial = bodyText(identity, '?').charAt(0).toUpperCase();
            ctx.fillStyle = accent;
            ctx.font = '800 68px ' + display;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(initial, avatarX + avatarSize / 2,
                avatarY + avatarSize / 2 + 4);
            ctx.textAlign = 'left';
            ctx.textBaseline = 'alphabetic';
        }
        ctx.restore();
        roundRect(ctx, avatarX, avatarY, avatarSize, avatarSize, avatarRadius);
        ctx.strokeStyle = border;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Identity.
        var identityX = avatarX + avatarSize + 34;
        var identityMax = width - pad - identityX;
        ctx.fillStyle = muted;
        ctx.font = '700 17px ' + display;
        ctx.fillText('CLIMBER', identityX, 186);

        var name = bodyText(identity, 'Climber');
        var nameSize = 58;
        ctx.font = '800 ' + nameSize + 'px ' + display;
        while (nameSize > 34 && ctx.measureText(name).width > identityMax) {
            nameSize -= 2;
            ctx.font = '800 ' + nameSize + 'px ' + display;
        }
        ctx.fillStyle = text;
        ctx.fillText(ellipsize(ctx, name, identityMax), identityX, 252);

        var since = bodyText(card.querySelector('.profile-card-identity p'), '');
        since = since.split('·')[0].trim();
        if (since) {
            ctx.fillStyle = muted;
            ctx.font = '400 22px ' + body;
            ctx.fillText(ellipsize(ctx, since, identityMax), identityX, 292);
        }

        // Stats strip.
        var stats = Array.prototype.map.call(
            card.querySelectorAll('.profile-card-stats > div'),
            function (item) {
                return {
                    number: bodyText(item.querySelector('.stat-num'), '—'),
                    label: bodyText(item.querySelector('.stat-label'), ''),
                };
            });
        var statsY = 350;
        var statsH = 112;
        roundRect(ctx, pad, statsY, width - pad * 2, statsH, 20);
        ctx.fillStyle = surface;
        ctx.globalAlpha = 0.62;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        var cellW = (width - pad * 2) / Math.max(stats.length, 1);
        stats.forEach(function (stat, index) {
            var cellX = pad + index * cellW;
            if (index) {
                ctx.strokeStyle = border;
                ctx.globalAlpha = 0.8;
                ctx.beginPath();
                ctx.moveTo(cellX, statsY + 20);
                ctx.lineTo(cellX, statsY + statsH - 20);
                ctx.stroke();
                ctx.globalAlpha = 1;
            }
            ctx.fillStyle = text;
            ctx.font = '800 44px ' + display;
            ctx.fillText(stat.number, cellX + 28, statsY + 62);
            ctx.fillStyle = muted;
            ctx.font = '700 16px ' + body;
            ctx.fillText(stat.label.toUpperCase(), cellX + 28, statsY + 89);
        });

        // Rank pills: one row where they fit, two if needed.
        var ranks = Array.prototype.map.call(
            card.querySelectorAll('.profile-card-rank'),
            function (item) {
                var label = item.querySelector('span');
                var strong = item.querySelector('strong');
                return {
                    label: bodyText(label, ''),
                    value: bodyText(strong, ''),
                };
            });
        var rankX = pad;
        var rankY = 500;
        var rankHeight = 44;
        ranks.forEach(function (rank) {
            ctx.font = '600 18px ' + body;
            var labelWidth = ctx.measureText(rank.label).width;
            ctx.font = '700 18px ' + body;
            var valueWidth = ctx.measureText(rank.value).width;
            var pillWidth = labelWidth + valueWidth + 58;
            if (rankX + pillWidth > width - pad) {
                rankX = pad;
                rankY += rankHeight + 12;
            }
            roundRect(ctx, rankX, rankY, pillWidth, rankHeight, rankHeight / 2);
            ctx.fillStyle = surface;
            ctx.globalAlpha = 0.5;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = border;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.fillStyle = muted;
            ctx.font = '600 18px ' + body;
            ctx.fillText(rank.label, rankX + 17, rankY + 28);
            ctx.fillStyle = star;
            ctx.font = '700 18px ' + body;
            ctx.fillText(rank.value, rankX + 17 + labelWidth + 12, rankY + 28);
            rankX += pillWidth + 12;
        });

        // Footer.
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(pad, 624);
        ctx.lineTo(width - pad, 624);
        ctx.stroke();
        ctx.fillStyle = muted;
        ctx.font = '400 19px ' + mono;
        ctx.fillText('summit.andw.net', pad, 664);

        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(width - pad - 7, 657, 7, 0, Math.PI * 2);
        ctx.fill();

        return canvas;
    }

    function downloadCard(button) {
        var username = (button.dataset.cardUser || 'climber')
            .replace(/[^a-z0-9_-]+/gi, '-');
        try {
            var canvas = renderCard();
            var link = document.createElement('a');
            link.href = canvas.toDataURL('image/png');
            link.download = 'summit-map-' + username + '.png';
            document.body.appendChild(link);
            link.click();
            link.remove();
            if (window.summitToast) window.summitToast('Card downloaded');
        } catch (error) {
            if (window.summitToast) {
                window.summitToast('Could not save the card', 'error');
            }
        }
    }

    initSheen();

    var buttons = document.querySelectorAll('[data-card-download]');
    Array.prototype.forEach.call(buttons, function (button) {
        button.addEventListener('click', function () {
            downloadCard(button);
        });
    });
})();
