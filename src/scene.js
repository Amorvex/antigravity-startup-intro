(() => {
    "use strict";

    const width = 1920, height = 1080, fps = 120, frameCount = 312;
    const cx = width / 2, cy = height / 2;
    const word = "Antigravity";
    const palette = {
        Dark: {
            base: [10, 11, 15], aura: [4.0, 5.5, 10.0], violet: [2.8, 1.2, 5.0],
            flight: [[249, 67, 58], [57, 126, 255], [39, 186, 112], [255, 200, 45]],
            point: [161, 186, 255], wave: [152, 177, 255], ink: "#f6f7fb",
            trailOpacity: .81, waveOpacity: .63, bloomOpacity: .27,
        },
        Light: {
            base: [250, 250, 249], aura: [-2.0, -1.0, .4], violet: [-.2, -.7, .3],
            flight: [[232, 60, 51], [46, 109, 243], [16, 154, 88], [219, 150, 15]],
            point: [98, 136, 236], wave: [108, 139, 220], ink: "#21242b",
            trailOpacity: .63, waveOpacity: .49, bloomOpacity: .17,
        },
    };
    const routes = [
        { delay: 0, arrival: .642, points: [[374, -37], [258, 110], [702, 239], [cx, cy]] },
        { delay: .028, arrival: .651, points: [[1954, 203], [1849, 168], [1302, 229], [cx, cy]] },
        { delay: .056, arrival: .648, points: [[1538, 1119], [1685, 970], [1220, 857], [cx, cy]] },
        { delay: .084, arrival: .655, points: [[-34, 883], [95, 948], [614, 849], [cx, cy]] },
    ];

    const release = 88 / fps;
    const holdStart = 79 / fps;
    const flightEnd = 80 / fps;
    const finalMark = 123, markAtCenter = 192, gap = 34;

    const phase = (t, start, end) => Math.max(0, Math.min(1, (t - start) / (end - start)));
    const smooth = p => p * p * (3 - 2 * p);
    const smoothBetween = (t, start, end) => smooth(phase(t, start, end));
    const mix = (a, b, p) => a + (b - a) * p;
    const easeOut = (p, power) => 1 - (1 - p) ** power;
    const rgba = (color, alpha) => `rgba(${color.join(",")},${alpha})`;

    function surface(w, h) {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        return canvas.getContext("2d", { alpha: false });
    }

    function background(theme) {
        const layer = surface(width, height);
        const bitmap = layer.createImageData(width, height);
        for (let y = 0, i = 0; y < height; y++) {
            const ny = 2 * y / (height - 1) - 1;
            const blueY = (ny + .02) ** 2 / .50;
            const violetY = (ny + .22) ** 2 / .37;
            for (let x = 0; x < width; x++, i += 4) {
                const nx = 2 * x / (width - 1) - 1;
                const blue = Math.exp(-((nx - .09) ** 2 / .30 + blueY));
                const violet = Math.exp(-((nx + .24) ** 2 / .24 + violetY));
                // Fixed, shared-channel sub-LSB dither keeps the quiet gradient from stepping.
                let hash = Math.imul(x + 1, 0x1f123bb5) ^ Math.imul(y + 1, 0x5f356495);
                hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
                const dither = ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
                for (let c = 0; c < 3; c++) {
                    bitmap.data[i + c] = Math.floor(theme.base[c] + theme.aura[c] * blue
                        + theme.violet[c] * violet + dither);
                }
                bitmap.data[i + 3] = 255;
            }
        }
        layer.putImageData(bitmap, 0, 0);
        return layer.canvas;
    }

    function starPath() {
        const path = new Path2D();
        let quadrant = [
            [[.027, -.976], [.033, -.957], [.038, -.934]],
            [[.161, -.491], [.491, -.161], [.934, -.038]],
            [[.957, -.033], [.976, -.027], [.976, 0]],
        ];
        path.moveTo(0, -.976);
        for (let turn = 0; turn < 4; turn++) {
            for (const segment of quadrant) path.bezierCurveTo(...segment.flat());
            quadrant = quadrant.map(segment => segment.map(([x, y]) => [-y, x]));
        }
        path.closePath();
        return path;
    }

    function starTexture() {
        const dimension = 512;
        const layer = surface(dimension, dimension);
        const bitmap = layer.createImageData(dimension, dimension);
        const lights = [
            [[249, 67, 58], .03, -.82, .39, 1.34],
            [[255, 198, 35], -.84, -.10, .38, 1.16],
            [[29, 181, 105], -.16, .82, .40, 1.26],
            [[49, 117, 255], .51, .16, .49, 1.07],
            [[37, 108, 255], .13, .10, .33, .80],
        ];
        for (let y = 0, i = 0; y < dimension; y++) {
            const ny = 2 * y / (dimension - 1) - 1;
            for (let x = 0; x < dimension; x++, i += 4) {
                const nx = 2 * x / (dimension - 1) - 1;
                let sum = 0, red = 0, green = 0, blue = 0;
                for (const [[r, g, b], px, py, sigma, gain] of lights) {
                    const weight = gain * Math.exp(-((nx - px) ** 2 + (ny - py) ** 2) / (2 * sigma ** 2));
                    sum += weight;
                    red += r * weight;
                    green += g * weight;
                    blue += b * weight;
                }
                bitmap.data[i] = red / sum;
                bitmap.data[i + 1] = green / sum;
                bitmap.data[i + 2] = blue / sum;
                bitmap.data[i + 3] = 255;
            }
        }
        layer.putImageData(bitmap, 0, 0);
        return layer.canvas;
    }

    function flightPhase(route, t) {
        return phase(t, route.delay, route.arrival);
    }

    function position(route, t) {
        const p = flightPhase(route, t);
        const u = .24 * p + .76 * p ** 2.05;
        const v = 1 - u;
        const weights = [v ** 3, 3 * v * v * u, 3 * v * u * u, u ** 3];
        return [0, 1].map(axis => route.points.reduce((sum, point, i) => sum + point[axis] * weights[i], 0));
    }

    function circle(ctx, x, y, radius, fill) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
    }

    function glow(ctx, x, y, radius, color, opacity) {
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, rgba(color, opacity));
        gradient.addColorStop(.32, rgba(color, opacity * .64));
        gradient.addColorStop(.63, rgba(color, opacity * .21));
        gradient.addColorStop(1, rgba(color, 0));
        circle(ctx, x, y, radius, gradient);
    }

    function ribbon(ctx, points, widthAtHead, blur, color, opacity) {
        const first = points[0], last = points.at(-1);
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 2) return;

        const left = [], right = [];
        for (let i = 0; i < points.length; i++) {
            const [x, y] = points[i];
            const prev = points[Math.max(i - 1, 0)], next = points[Math.min(i + 1, points.length - 1)];
            const dx = next[0] - prev[0], dy = next[1] - prev[1];
            const halfWidth = mix(.3, widthAtHead / 2, (i / (points.length - 1)) ** 1.18);
            const length = Math.hypot(dx, dy) || 1;
            const nx = -dy * halfWidth / length, ny = dx * halfWidth / length;
            left.push([x + nx, y + ny]);
            right.push([x - nx, y - ny]);
        }

        const gradient = ctx.createLinearGradient(...first, ...last);
        gradient.addColorStop(0, rgba(color, 0));
        gradient.addColorStop(.37, rgba(color, opacity * .16));
        gradient.addColorStop(.75, rgba(color, opacity * .55));
        gradient.addColorStop(1, rgba(color, opacity));
        ctx.save();
        if (blur) ctx.filter = `blur(${blur}px)`;
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.moveTo(...left[0]);
        for (const point of left.slice(1)) ctx.lineTo(...point);
        for (const point of right.reverse()) ctx.lineTo(...point);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    function paintFlight(ctx, t, theme) {
        for (const [i, route] of routes.entries()) {
            const appear = smoothBetween(t, route.delay, route.delay + .106);
            const disappear = 1 - smoothBetween(t, route.arrival - .024, flightEnd);
            if (appear * disappear === 0) continue;

            const flight = flightPhase(route, t);
            const fast = smooth(phase(flight, .19, .81));
            const narrow = smooth(phase(flight, .70, 1));
            const age = mix(.066, .206, fast);
            const first = Math.max(route.delay, t - age);
            const last = Math.min(route.arrival, t);
            const points = Array.from({ length: 37 }, (_, n) => position(route, mix(first, last, n / 36)));
            const color = theme.flight[i];
            const strength = appear * disappear * mix(.15, 1, fast) * theme.trailOpacity;
            ribbon(ctx, points, mix(14, 5.0, narrow), 3, color, strength * .58);
            ribbon(ctx, points, mix(6.7, 2.0, narrow), 0, color, strength);

            const [x, y] = points.at(-1);
            const head = appear * (1 - smoothBetween(t, route.arrival - .012, route.arrival + .006));
            const radius = mix(10, 4.7, narrow);
            glow(ctx, x, y, radius * 2.65, color, .32 * head);
            circle(ctx, x, y, radius, rgba(color, head));
            const core = color.map(channel => Math.round(mix(channel, 255, .43)));
            circle(ctx, x, y, radius * .38, rgba(core, head * .86));
        }
    }

    function paintRelease(ctx, t, theme, dark) {
        const collapse = smoothBetween(t, 75 / fps, holdStart)
            * (1 - smoothBetween(t, release, 93 / fps));
        if (collapse > 0) {
            const breath = phase(t, holdStart, release);
            glow(ctx, cx, cy, mix(34, 28, breath), theme.point, collapse * .65);
            glow(ctx, cx, cy, 13, theme.point, collapse * .79);
            if (!dark) circle(ctx, cx, cy, 7.5, rgba(theme.point, collapse * .59));
            circle(ctx, cx, cy, mix(5.3, 5.7, breath), rgba([255, 255, 255], collapse));
        }

        const bloom = smoothBetween(t, release, 93 / fps) * (1 - smoothBetween(t, 93 / fps, 106 / fps));
        if (bloom > 0) {
            glow(ctx, cx, cy, 96, theme.point, bloom * theme.bloomOpacity);
            glow(ctx, cx, cy, 32, [208, 221, 255], bloom * theme.bloomOpacity * .68);
        }

        const wave = phase(t, release, 128 / fps);
        if (wave <= 0 || wave >= 1) return;
        const radius = mix(19, 268, easeOut(wave, 2.24));
        const opacity = smooth(phase(wave, 0, .13)) * (1 - wave) ** 1.9 * theme.waveOpacity;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.save();
        ctx.filter = "blur(3px)";
        ctx.lineWidth = mix(7, 2, wave);
        ctx.strokeStyle = rgba(theme.wave, opacity * .59);
        ctx.stroke();
        ctx.restore();
        ctx.lineWidth = mix(2.65, .75, wave);
        ctx.strokeStyle = rgba(theme.wave, opacity);
        ctx.stroke();
    }

    const ctx = surface(width, height);
    document.body.replaceChildren(ctx.canvas);
    ctx.imageSmoothingQuality = "high";
    const sparkPath = starPath();
    const spark = starTexture();
    const backgrounds = Object.fromEntries(Object.entries(palette).map(([name, theme]) => [name, background(theme)]));

    function layoutWord() {
        ctx.font = 'bold 93px "Release Gothic"';
        ctx.textBaseline = "alphabetic";
        const letters = [...word].map((char, i) => {
            const metrics = ctx.measureText(char);
            return { char, metrics, x: ctx.measureText(word.slice(0, i + 1)).width - metrics.width };
        });
        const left = Math.min(...letters.map(({ x, metrics }) => x - metrics.actualBoundingBoxLeft));
        const right = Math.max(...letters.map(({ x, metrics }) => x + metrics.actualBoundingBoxRight));
        const ascent = Math.max(...letters.map(({ metrics }) => metrics.actualBoundingBoxAscent));
        const descent = Math.max(...letters.map(({ metrics }) => metrics.actualBoundingBoxDescent));
        const scaleX = 482 / (right - left);
        const visibleMarkWidth = .976 * finalMark;
        const groupLeft = cx - (visibleMarkWidth + gap + 482) / 2;
        return {
            letters, scaleX, left, baseline: (ascent - descent) / 2 + 1,
            markX: groupLeft + visibleMarkWidth / 2,
            wordX: groupLeft + visibleMarkWidth + gap,
        };
    }

    let layout;
    window.renderRelease = (themeName, index) => {
        if (!Number.isInteger(index) || index < 0 || index >= frameCount || !(themeName in palette)) {
            throw new RangeError("Invalid theme or frame index");
        }
        layout ??= layoutWord();
        const t = index / fps;
        const theme = palette[themeName];
        ctx.drawImage(backgrounds[themeName], 0, 0);
        paintFlight(ctx, t, theme);
        paintRelease(ctx, t, theme, themeName === "Dark");

        const rise = smoothBetween(t, 217 / fps, 255 / fps);
        const y = cy - 10 * rise;
        const slide = smoothBetween(t, 132 / fps, 169 / fps);
        const x = mix(cx, layout.markX, slide);
        const starOpacity = smoothBetween(t, 89 / fps, 101 / fps);
        if (starOpacity > 0) {
            const growth = easeOut(phase(t, 89 / fps, 108 / fps), 2.7);
            const settle = smoothBetween(t, 108 / fps, 131 / fps);
            const centralSize = mix(mix(14, markAtCenter * 1.08, growth), markAtCenter, settle);
            const size = mix(centralSize, finalMark, slide);
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(size / 2, size / 2);
            ctx.clip(sparkPath);
            ctx.globalAlpha = starOpacity;
            ctx.drawImage(spark, -1, -1, 2, 2);
            ctx.restore();
        }

        ctx.save();
        ctx.translate(layout.wordX, y);
        ctx.scale(layout.scaleX, 1);
        ctx.fillStyle = theme.ink;
        for (const [i, letter] of layout.letters.entries()) {
            const start = (158 + 3.5 * i) / fps;
            const p = phase(t, start, start + 22 / fps);
            if (p === 0) continue;
            ctx.globalAlpha = smooth(phase(p, .02, .90));
            const offsetY = 11 * (1 - smooth(p));
            ctx.fillText(letter.char, letter.x - layout.left, layout.baseline + offsetY);
        }
        ctx.restore();
        return ctx.canvas.toDataURL("image/png").split(",")[1];
    };
})();
