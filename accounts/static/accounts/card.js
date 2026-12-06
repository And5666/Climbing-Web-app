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

    var reduceMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* --- Sheen ------------------------------------------------------- */

    function initSheen(card) {
        if (reduceMotion) {
            card.classList.add('is-shiny');
            return;
        }

        // The card turns like a physical object: a finger drag, the mouse,
        // or the phone's own tilt all feed the same rotation and light.
        var MAX_TILT = 18;          // degrees, each way
        var DRAG_LERP = 0.3;        // share of the gap closed each frame
        var RETURN_LERP = 0.18;     // a touch slower on the way back to rest
        var current = { rx: 0, ry: 0, sx: 50, sy: 50 };
        var target = { rx: 0, ry: 0, sx: 50, sy: 50 };

        // A touch that starts on the card belongs to the card. Without
        // this, iOS hands the gesture to the page mid-drag, pointermove
        // stops arriving and the card feels dead. Browsers without
        // pointer events keep the old pan-y behaviour.
        if (window.PointerEvent) card.classList.add('has-tilt');

        // Card size in CSS px, for the reflection maths. Cached so the
        // animation never forces a layout read per frame.
        var cardSize = { w: 1, h: 1 };
        function measureCard() {
            cardSize.w = card.offsetWidth || 1;
            cardSize.h = card.offsetHeight || 1;
        }
        measureCard();
        window.addEventListener('resize', measureCard);
        if ('ResizeObserver' in window) {
            new ResizeObserver(measureCard).observe(card);
        }

        // A point light up and to the left of the card, and the eye.
        var LIGHT = { x: -0.55, y: -0.85, z: 1.55 };
        var EYE = { x: 0.05, y: 0.05, z: 2.3 };

        function specularStats(rx, ry, shininess) {
            var rad = Math.PI / 180;
            var srx = Math.sin(rx * rad), crx = Math.cos(rx * rad);
            var sry = Math.sin(ry * rad), cry = Math.cos(ry * rad);
            // normal after CSS rotateX(rx) rotateY(ry)
            var nx = sry;
            var ny = -cry * srx;
            var nz = cry * crx;
            var aspect = cardSize.w / cardSize.h || 1;
            var hy = 1 / aspect;
            var cols = 13;
            var rows = 9;
            var total = 0;
            var sx = 0;
            var sy = 0;
            var power = [];
            for (var iy = 0; iy < rows; iy += 1) {
                var y = -hy + 2 * hy * (iy / (rows - 1));
                for (var ix = 0; ix < cols; ix += 1) {
                    var x = -1 + 2 * (ix / (cols - 1));
                    var lx = LIGHT.x - x;
                    var ly = LIGHT.y - y;
                    var lz = LIGHT.z;
                    var ll = Math.hypot(lx, ly, lz) || 1;
                    var ex = EYE.x - x;
                    var ey = EYE.y - y;
                    var ez = EYE.z;
                    var el = Math.hypot(ex, ey, ez) || 1;
                    var hx = lx / ll + ex / el;
                    var hyv = ly / ll + ey / el;
                    var hz = lz / ll + ez / el;
                    var hl = Math.hypot(hx, hyv, hz) || 1;
                    var dot = (nx * hx + ny * hyv + nz * hz) / hl;
                    if (dot <= 0) continue;
                    var spec = Math.pow(dot, shininess);
                    if (spec < 1e-4) continue;
                    total += spec;
                    sx += x * spec;
                    sy += y * spec;
                    power.push([x, y, spec]);
                }
            }
            if (total <= 1e-6) return null;
            var cx = sx / total;
            var cy = sy / total;
            var vxx = 0;
            var vyy = 0;
            var vxy = 0;
            var peak = 0;
            for (var i = 0; i < power.length; i += 1) {
                var dx = power[i][0] - cx;
                var dy = power[i][1] - cy;
                var p = power[i][2];
                vxx += p * dx * dx;
                vyy += p * dy * dy;
                vxy += p * dx * dy;
                if (p > peak) peak = p;
            }
            vxx /= total;
            vyy /= total;
            vxy /= total;
            var tr = vxx + vyy;
            var det = vxx * vyy - vxy * vxy;
            var disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
            var l1 = tr / 2 + disc;
            var l2 = Math.max(0, tr / 2 - disc);
            return {
                xPct: (cx + 1) / 2 * 100,
                yPct: (cy + hy) / (2 * hy) * 100,
                spreadX: Math.sqrt(Math.max(l1, 1e-6)),
                spreadY: Math.sqrt(Math.max(l2, 1e-6)),
                hy: hy,
                angle: 0.5 * Math.atan2(2 * vxy, vxx - vyy) / rad,
                peak: peak
            };
        }
        var frame = null;
        var pointerActive = false;
        var activePointer = null;
        var restTimer = null;
        var sensorSeen = false;

        function clamp(n, min, max) {
            return Math.max(min, Math.min(max, n));
        }

        // The diamond's colour is a function of the viewing angle, the
        // way a real interference film is: each band carries its own
        // weight, so the blue, the lilac and the pink slide at
        // different rates and the card never reads as one flat hue.
        var isPrism = card.dataset.cardTier === 'diamond';
        var PRISM = [
            [187, 1.0],     // cyan
            [310, 1.35],    // magenta
            [163, -0.8],    // mint
            [196, 1.1],     // pale base
            [258, 1.25]     // lilac
        ];

        function paintPrism() {
            if (!isPrism) return;
            var shift = -current.ry * 2.4 + current.rx * 1.0;
            for (var i = 0; i < PRISM.length; i += 1) {
                var h = PRISM[i][0] + shift * PRISM[i][1];
                h = ((h % 360) + 360) % 360;
                card.style.setProperty(
                    '--prism-h' + (i + 1), h.toFixed(1));
            }
        }

        function paint() {
            frame = null;
            card.style.setProperty('--tilt-x', current.rx.toFixed(2) + 'deg');
            card.style.setProperty('--tilt-y', current.ry.toFixed(2) + 'deg');
            paintPrism();
            card.style.setProperty('--shine-x', current.sx.toFixed(1) + '%');
            card.style.setProperty('--shine-y', current.sy.toFixed(1) + '%');
            card.style.setProperty(
                '--shine-tilt', (current.ry * 0.8).toFixed(2) + 'deg');
            // Real reflection: where the point light lands on this
            // orientation, and how it spreads there. The sharp glint and
            // the wide room reflection are separate shininess values.
            var sharp = specularStats(current.rx, current.ry, 26);
            var wide = specularStats(current.rx, current.ry, 5);
            if (sharp) {
                card.style.setProperty('--g-x', sharp.xPct.toFixed(1) + '%');
                card.style.setProperty('--g-y', sharp.yPct.toFixed(1) + '%');
                card.style.setProperty('--g-w',
                    Math.max(12, sharp.spreadX * 124).toFixed(1) + '%');
                card.style.setProperty('--g-h',
                    Math.max(5, sharp.spreadY / sharp.hy * 46).toFixed(1) + '%');
                card.style.setProperty('--g-rot', sharp.angle.toFixed(1) + 'deg');
                card.style.setProperty('--g-alpha',
                    (0.45 + 0.5 * sharp.peak).toFixed(3));
                card.style.setProperty('--shine-x', sharp.xPct.toFixed(1) + '%');
                card.style.setProperty('--shine-y', sharp.yPct.toFixed(1) + '%');
                // Shade the side facing away from the reflection.
                var shadeAngle = Math.atan2(
                    sharp.yPct - 50, sharp.xPct - 50) * 180 / Math.PI + 180;
                card.style.setProperty(
                    '--shade-angle', shadeAngle.toFixed(1) + 'deg');
                var strength = Math.min(1,
                    (Math.abs(current.rx) + Math.abs(current.ry)) /
                        (MAX_TILT * 1.3));
                card.style.setProperty(
                    '--shade-alpha', (0.02 + strength * 0.22).toFixed(3));
            } else {
                card.style.setProperty('--g-alpha', '0');
            }
            if (wide) {
                card.style.setProperty('--g2-w',
                    Math.max(36, wide.spreadX * 200).toFixed(1) + '%');
                card.style.setProperty('--g2-h',
                    Math.max(22, wide.spreadY / wide.hy * 150).toFixed(1) + '%');
                card.style.setProperty('--shine2-x', wide.xPct.toFixed(1) + '%');
                card.style.setProperty('--shine2-y', wide.yPct.toFixed(1) + '%');
            }
            // How hard the card is turned, 0..1: the granite glints use
            // it so the specks only sparkle when the stone is moved.
            var strength = Math.min(1,
                (Math.abs(current.rx) + Math.abs(current.ry)) / (MAX_TILT * 1.3));
            card.style.setProperty('--tilt-strength', strength.toFixed(3));
            card.style.setProperty(
                '--glint-opacity', (0.38 + strength * 0.62).toFixed(3));
        }

        function settled() {
            return Math.abs(target.rx - current.rx) < 0.05 &&
                Math.abs(target.ry - current.ry) < 0.05 &&
                Math.abs(target.sx - current.sx) < 0.15 &&
                Math.abs(target.sy - current.sy) < 0.15;
        }

        function tick() {
            var lerp = pointerActive ? DRAG_LERP : RETURN_LERP;
            current.rx += (target.rx - current.rx) * lerp;
            current.ry += (target.ry - current.ry) * lerp;
            current.sx += (target.sx - current.sx) * (lerp + 0.04);
            current.sy += (target.sy - current.sy) * (lerp + 0.04);
            paint();
            if (settled() && !pointerActive) {
                current.rx = target.rx;
                current.ry = target.ry;
                current.sx = target.sx;
                current.sy = target.sy;
                paint();
                card.classList.remove('is-dragging');
                return;
            }
            frame = window.requestAnimationFrame(tick);
        }

        function schedule() {
            if (frame) return;
            frame = window.requestAnimationFrame(tick);
        }

        // A fixed light in front of the card. Tilting the face one way
        // throws the reflection the other way, so the glare never sits
        // under the finger: rotate right and the light runs left, tip
        // the top away and it slides down.
        function aim(rx, ry) {
            target.rx = clamp(rx, -MAX_TILT, MAX_TILT);
            target.ry = clamp(ry, -MAX_TILT, MAX_TILT);
            target.sx = 50 - (target.ry / MAX_TILT) * 46;
            target.sy = 50 + (target.rx / MAX_TILT) * 46;
            schedule();
        }

        function rest() {
            aim(0, 0);
        }

        function fromPointer(event) {
            var box = card.getBoundingClientRect();
            if (!box.width || !box.height) return;
            var xPct = ((event.clientX - box.left) / box.width) * 100;
            var yPct = ((event.clientY - box.top) / box.height) * 100;
            // Dragging the top of the card away tips it back and turns
            // it towards the pointer; the light follows the angle only.
            // The gain lets the outer half of the card reach the full
            // angle, so a short drag at the edge still feels alive.
            aim(-(yPct - 50) / 50 * MAX_TILT * 1.25,
                (xPct - 50) / 50 * MAX_TILT * 1.25);
        }

        function capturePointer(event) {
            if (!card.setPointerCapture) return;
            try {
                card.setPointerCapture(event.pointerId);
            } catch (err) { /* track the drag without capture */ }
        }

        function releasePointer(event) {
            if (!card.releasePointerCapture) return;
            try {
                card.releasePointerCapture(event.pointerId);
            } catch (err) { /* capture already gone */ }
        }

        var downAt = 0;
        var downX = 0;
        var downY = 0;
        var pointerCaptured = false;

        card.addEventListener('pointerdown', function (event) {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            if (activePointer !== null) {
                // A second finger belongs to the page, not the card —
                // unless the first pointer got lost (no up/cancel came
                // back), in which case take the card over again.
                if (Date.now() - downAt < 5000) return;
                endPointer(null, false);
            }
            activePointer = event.pointerId;
            pointerActive = true;
            downAt = Date.now();
            downX = event.clientX;
            downY = event.clientY;
            pointerCaptured = false;
            if (restTimer) {
                window.clearTimeout(restTimer);
                restTimer = null;
            }
            card.classList.add('is-dragging');
            // No capture yet: a tap has to reach the avatar button
            // inside the card. Capture on the first real movement below.
            fromPointer(event);
            askForSensor();
        });

        card.addEventListener('pointermove', function (event) {
            if (pointerActive) {
                if (event.pointerId !== activePointer) return;
                if (!pointerCaptured &&
                        Math.hypot(event.clientX - downX,
                            event.clientY - downY) > 4) {
                    // Once the gesture is a drag, take the pointer so the
                    // card keeps receiving moves even outside its box.
                    capturePointer(event);
                    pointerCaptured = true;
                }
                fromPointer(event);
                return;
            }
            if (event.pointerType === 'mouse') fromPointer(event);
        });

        // If the first move lands outside the card (a flick from the
        // edge), capture it anyway rather than losing the drag.
        window.addEventListener('pointermove', function (event) {
            if (!pointerActive || event.pointerId !== activePointer) return;
            if (!pointerCaptured) {
                capturePointer(event);
                pointerCaptured = true;
            }
            fromPointer(event);
        }, { passive: true });

        function endPointer(event, cancelled) {
            if (activePointer === null) return;
            if (event && event.pointerId !== activePointer) return;
            activePointer = null;
            pointerActive = false;
            pointerCaptured = false;
            card.classList.remove('is-dragging');
            if (event) releasePointer(event);
            if (!event) {
                rest();
                return;
            }
            if (event.pointerType === 'mouse') {
                // The mouse keeps its angle while it stays over the card,
                // so a click does not flip it flat; it settles on leave.
                var box = card.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right ||
                        event.clientY < box.top || event.clientY > box.bottom) {
                    rest();
                }
                return;
            }
            if (cancelled) {
                // The browser took the gesture away (system swipe, scroll
                // takeover, app switch). Hold the angle for a beat, then
                // ease home instead of slapping the card flat while the
                // finger may still be down.
                if (restTimer) window.clearTimeout(restTimer);
                restTimer = window.setTimeout(function () {
                    restTimer = null;
                    rest();
                }, 500);
                return;
            }
            rest();
        }

        card.addEventListener('pointerup', function (event) {
            endPointer(event, false);
        });
        card.addEventListener('pointercancel', function (event) {
            endPointer(event, true);
        });

        // Capture can be lost on iOS when a system gesture wins; treat
        // that as a cancelled drag rather than a stuck one. Only react
        // when the card itself held the capture: a child element's
        // implicit touch capture also fires this as it bubbles up.
        card.addEventListener('lostpointercapture', function (event) {
            if (event.target !== card) return;
            endPointer(event, true);
        });

        // If capture silently failed the release lands on the page, not
        // the card. The activePointer guard makes this copy a no-op when
        // the card already handled it.
        ['pointerup', 'pointercancel'].forEach(function (name) {
            window.addEventListener(name, function (event) {
                endPointer(event, name === 'pointercancel');
            }, { passive: true });
        });

        window.addEventListener('blur', function () {
            endPointer(null, false);
        });

        card.addEventListener('pointerleave', function (event) {
            if (event.pointerType === 'touch') return;
            if (pointerActive) return;
            rest();
        });

        // Some iOS versions ignore touch-action: once a drag has started
        // on the card, keep the page still. Taps and swipes that start
        // anywhere else are untouched.
        card.addEventListener('touchmove', function (event) {
            if (!pointerActive) return;
            if (event.cancelable) event.preventDefault();
        }, { passive: false });

        /* Device tilt. iOS gates the sensor behind a gesture, so the
           first press on the card asks; elsewhere listening is free. */
        function onOrient(event) {
            if (pointerActive) return;
            if (event.gamma == null && event.beta == null) return;
            sensorSeen = true;
            var gamma = clamp(event.gamma || 0, -30, 30);   // left/right
            var beta = event.beta == null ? 55 : event.beta; // front/back
            var betaOffset = clamp((beta - 55) * 0.75, -30, 30);
            aim(-betaOffset / 30 * MAX_TILT, gamma / 30 * MAX_TILT);
        }

        var sensorListening = false;
        function listenForTilt() {
            if (sensorListening || !window.DeviceOrientationEvent) return;
            sensorListening = true;
            window.addEventListener('deviceorientation', onOrient,
                { passive: true });
        }

        var asked = false;
        function askForSensor() {
            if (asked || !window.DeviceOrientationEvent) return;
            asked = true;
            if (typeof window.DeviceOrientationEvent.requestPermission ===
                    'function') {
                window.DeviceOrientationEvent.requestPermission()
                    .then(function (state) {
                        if (state === 'granted') listenForTilt();
                    })
                    .catch(function () { /* pointer tilt still works */ });
            } else {
                listenForTilt();
            }
        }

        if (!(window.DeviceOrientationEvent &&
                typeof window.DeviceOrientationEvent.requestPermission ===
                    'function')) {
            listenForTilt();
        }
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

    /* The downloaded silver card is the same plate as the one on the
       page: a diagonal base roll, the broad brushed passes, a specular
       band laid along the brushing, and the dark inner bevel at the
       bottom edge. Colours/positions mirror .card-tier-silver in
       style.css, so the share image never looks flatter than the card. */
    function paintSilverMetal(ctx, width, height) {
        var base = ctx.createLinearGradient(0, 0, width * 0.58, height);
        base.addColorStop(0, '#f9fbfd');
        base.addColorStop(0.1, '#e9eef3');
        base.addColorStop(0.22, '#cfd8e0');
        base.addColorStop(0.32, '#fdfeff');
        base.addColorStop(0.37, '#f4f7fa');
        base.addColorStop(0.42, '#dce4ea');
        base.addColorStop(0.54, '#aebac5');
        base.addColorStop(0.64, '#8a99a6');
        base.addColorStop(0.74, '#b3bfc9');
        base.addColorStop(0.88, '#7a8a97');
        base.addColorStop(1, '#61717e');
        ctx.fillStyle = base;
        ctx.fillRect(0, 0, width, height);

        // Brushing runs up to the right, the way the 158deg grain in
        // the CSS does; the bands below live in that rotated frame.
        var phi = 22 * Math.PI / 180;
        var axis = width * Math.sin(phi) + height * Math.cos(phi);
        var halfX = (width * Math.cos(phi) + height * Math.sin(phi)) / 2;
        var halfY = axis / 2;
        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.rotate(-phi);   // stripes along local x

        // Wide bright and shadow passes.
        var passes = ctx.createLinearGradient(0, -halfY, 0, halfY);
        passes.addColorStop(0, 'rgba(255,255,255,0.2)');
        passes.addColorStop(0.12, 'rgba(255,255,255,0.02)');
        passes.addColorStop(0.24, 'rgba(58,76,94,0.2)');
        passes.addColorStop(0.36, 'rgba(255,255,255,0.12)');
        passes.addColorStop(0.47, 'rgba(255,255,255,0.02)');
        passes.addColorStop(0.58, 'rgba(58,76,94,0.24)');
        passes.addColorStop(0.7, 'rgba(255,255,255,0.13)');
        passes.addColorStop(0.8, 'rgba(255,255,255,0.02)');
        passes.addColorStop(0.91, 'rgba(58,76,94,0.18)');
        passes.addColorStop(1, 'rgba(255,255,255,0.07)');
        ctx.fillStyle = passes;
        ctx.fillRect(-halfX, -halfY, halfX * 2, halfY * 2);

        // Fine brushed grain, one line every few pixels.
        for (var y = -halfY; y < halfY; y += 4) {
            ctx.strokeStyle = Math.round(y / 4) % 2 === 0
                ? 'rgba(255,255,255,0.07)'
                : 'rgba(74,92,110,0.06)';
            ctx.beginPath();
            ctx.moveTo(-halfX, y);
            ctx.lineTo(halfX, y);
            ctx.stroke();
        }

        // The specular band and the thinner catch light below it.
        var band = ctx.createLinearGradient(0, -halfY, 0, halfY);
        band.addColorStop(0.26, 'rgba(255,255,255,0)');
        band.addColorStop(0.35, 'rgba(255,255,255,0.14)');
        band.addColorStop(0.4, 'rgba(255,255,255,0.62)');
        band.addColorStop(0.43, 'rgba(255,255,255,0.95)');
        band.addColorStop(0.47, 'rgba(255,255,255,0.36)');
        band.addColorStop(0.56, 'rgba(255,255,255,0)');
        band.addColorStop(0.635, 'rgba(255,255,255,0.3)');
        band.addColorStop(0.67, 'rgba(255,255,255,0.04)');
        band.addColorStop(0.71, 'rgba(255,255,255,0)');
        ctx.fillStyle = band;
        ctx.fillRect(-halfX, -halfY, halfX * 2, halfY * 2);
        ctx.restore();

        // Bottom bevel: the plate curls away from the light.
        var bevel = ctx.createLinearGradient(0, height, 0, height * 0.84);
        bevel.addColorStop(0, 'rgba(22,36,50,0.5)');
        bevel.addColorStop(0.25, 'rgba(34,50,64,0.22)');
        bevel.addColorStop(0.6, 'rgba(50,66,80,0.05)');
        bevel.addColorStop(1, 'rgba(50,66,80,0)');
        ctx.fillStyle = bevel;
        ctx.fillRect(0, height * 0.84, width, height * 0.16);

        // Crisp rim: bright across the top, dark along the bottom.
        var rim = ctx.createLinearGradient(0, 0, 0, height);
        rim.addColorStop(0, 'rgba(255,255,255,0.95)');
        rim.addColorStop(0.008, 'rgba(255,255,255,0.55)');
        rim.addColorStop(0.02, 'rgba(255,255,255,0)');
        rim.addColorStop(0.97, 'rgba(255,255,255,0)');
        rim.addColorStop(0.993, 'rgba(30,44,58,0.28)');
        rim.addColorStop(1, 'rgba(20,34,48,0.48)');
        ctx.fillStyle = rim;
        ctx.fillRect(0, 0, width, height);

        // A slim catch light down the sides.
        var edges = ctx.createLinearGradient(0, 0, width, 0);
        edges.addColorStop(0, 'rgba(255,255,255,0.3)');
        edges.addColorStop(0.012, 'rgba(255,255,255,0)');
        edges.addColorStop(0.988, 'rgba(60,78,94,0.16)');
        edges.addColorStop(1, 'rgba(40,56,70,0.32)');
        ctx.fillStyle = edges;
        ctx.fillRect(0, 0, width, height);
    }

    function renderCard(cardEl) {
        var card = cardEl;
        var width = 1080;
        var height = 720;
        var canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        var ctx = canvas.getContext('2d');
        var cardStyle = window.getComputedStyle(card);
        function cardVar(name, fallback) {
            return (cardStyle.getPropertyValue(name) || '').trim() || fallback;
        }
        // The saved image keeps the card's own metal, ink and tier colour.
        var surface = cardVar('--canvas-a', cssVar('--surface', '#111820'));
        var surface2 = cardVar('--canvas-b', cssVar('--surface-2', '#1a232e'));
        var text = cardVar('--card-ink', cssVar('--text', '#eef3f8'));
        var muted = cardVar('--card-ink-soft', cssVar('--muted', '#94a3b3'));
        var border = cardVar('--card-line', cssVar('--border-soft', 'rgba(255,255,255,.12)'));
        var accent = cssVar('--accent', '#6ee7b7');
        var star = cssVar('--star', '#f5c451');
        var tierEl = card.querySelector('.profile-card-tier');
        var tierName = bodyText(tierEl, 'Climber card')
            .replace(/\s*card$/i, '')
            .toUpperCase();
        var tierColor = cardVar('--tier-color', accent);
        var shineEl = card.querySelector('.profile-card-shine');
        var tierShine = shineEl
            ? (parseFloat(window.getComputedStyle(shineEl).opacity) || 0)
            : 0;

        var identity = card.querySelector('.profile-card-identity h2');
        var display = window.getComputedStyle(identity).fontFamily;
        var body = window.getComputedStyle(card).fontFamily;
        var mono = window.getComputedStyle(
            card.querySelector('.profile-card-brand')).fontFamily;

        // Ground: silver paints its own plate, so the saved image carries
        // the same rolled, brushed metal as the page card. Every other
        // tier keeps the theme surface, accent wash and dot field.
        if (card.dataset.cardTier === 'silver') {
            paintSilverMetal(ctx, width, height);
        } else {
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

            // Tier foil: the higher the card, the more it catches the light.
            var tierGlow = ctx.createRadialGradient(950, 30, 0, 950, 30, 460);
            tierGlow.addColorStop(0, tierColor);
            tierGlow.addColorStop(1, 'transparent');
            ctx.globalAlpha = Math.min(0.16, tierShine * 0.2);
            ctx.fillStyle = tierGlow;
            ctx.fillRect(0, 0, width, height);
            ctx.globalAlpha = 1;

            var foil = ctx.createLinearGradient(0, height, width, 0);
            foil.addColorStop(0.3, 'transparent');
            foil.addColorStop(0.46, tierColor);
            foil.addColorStop(0.54, 'transparent');
            ctx.globalAlpha = Math.min(0.11, tierShine * 0.16);
            ctx.fillStyle = foil;
            ctx.fillRect(0, 0, width, height);
            ctx.globalAlpha = 1;

            ctx.strokeStyle = tierColor;
            ctx.globalAlpha = 0.20;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(1010, 20, 150, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;
        }

        var pad = 64;

        // Brand and card tag.
        ctx.textBaseline = 'alphabetic';
        ctx.font = '800 30px ' + mono;
        ctx.fillStyle = text;
        ctx.fillText('summit', pad, 78);
        var summitWidth = ctx.measureText('summit').width;
        ctx.fillStyle = tierColor;
        ctx.fillText('_map', pad + summitWidth, 78);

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
            ctx.fillStyle = text;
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
            ctx.fillStyle = text;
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

        ctx.fillStyle = tierColor;
        ctx.beginPath();
        ctx.arc(width - pad - 7, 657, 7, 0, Math.PI * 2);
        ctx.fill();

        return canvas;
    }

    function isIOSDevice() {
        // iPadOS reports a Mac platform, so touch points are the tell.
        return /iphone|ipad|ipod/i.test(navigator.userAgent || '') ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function dataUrlToBlob(dataUrl) {
        var parts = String(dataUrl || '').split(',');
        if (parts.length !== 2) return null;
        var mime = (/:(.*?);/.exec(parts[0]) || [])[1] || 'image/png';
        try {
            var binary = window.atob(parts[1]);
            var bytes = new Uint8Array(binary.length);
            for (var i = 0; i < binary.length; i += 1) {
                bytes[i] = binary.charCodeAt(i);
            }
            return new Blob([bytes], {type: mime});
        } catch (error) {
            return null;
        }
    }

    function shareCard(canvas, filename) {
        // An <a download> on an installed iPhone PWA opens a bare image with
        // no browser chrome to get back from, or quietly does nothing. The
        // share sheet writes the PNG to Photos/Files instead. The File is
        // built synchronously in the click so iOS keeps the user gesture.
        if (!isIOSDevice() || !navigator.canShare || typeof File !== 'function') {
            return false;
        }
        var blob = dataUrlToBlob(canvas.toDataURL('image/png'));
        if (!blob) return false;
        var file;
        try {
            file = new File([blob], filename, {type: 'image/png'});
        } catch (error) {
            return false;
        }
        if (!navigator.canShare({files: [file]})) return false;
        navigator.share({files: [file], title: 'Summit Map card'})
            .then(function () {
                if (window.summitToast) {
                    window.summitToast('Card ready to save or share');
                }
            })
            .catch(function (error) {
                if (error && error.name === 'AbortError') return;
                if (window.summitToast) {
                    window.summitToast('Could not share the card', 'error');
                }
            });
        return true;
    }

    function downloadCard(button) {
        var wrap = button.closest('.climber-card-wrap');
        var cardEl = (wrap && wrap.querySelector('.profile-card')) ||
            document.querySelector('.profile-card');
        if (!cardEl) return;
        var username = (button.dataset.cardUser || 'climber')
            .replace(/[^a-z0-9_-]+/gi, '-');
        var filename = 'summit-map-' + username + '.png';
        try {
            var canvas = renderCard(cardEl);
            if (shareCard(canvas, filename)) return;
            var link = document.createElement('a');
            link.href = canvas.toDataURL('image/png');
            link.download = filename;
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

    function initCard(cardEl) {
        if (cardEl.dataset.cardReady) return;
        cardEl.dataset.cardReady = '1';
        initSheen(cardEl);
    }

    function initCards(root) {
        var scope = root || document;
        if (scope.nodeType === 1 && scope.matches('.profile-card')) {
            initCard(scope);
        }
        if (!scope.querySelectorAll) return;
        Array.prototype.forEach.call(
            scope.querySelectorAll('.profile-card'), initCard);
    }

    // The popup inserts its card after a fetch, so expose the init for
    // base.html and use one delegated handler for every download.
    window.summitCardsInit = initCards;
    document.addEventListener('click', function (event) {
        var button = event.target.closest('[data-card-download]');
        if (!button) return;
        event.preventDefault();
        downloadCard(button);
    });

    initCards(document);
})();
