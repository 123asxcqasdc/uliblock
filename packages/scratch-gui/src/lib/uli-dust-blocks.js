const isReducedMotion = () => (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

const MAX_OFFSCREEN_DIM = 440;
const MAX_TOTAL_PARTICLES = 4500;
const DISSOLVE_DURATION_MS = 270;
const PARTICLE_MIN_LIFE_MS = 420;
const PARTICLE_LIFE_JITTER_MS = 260;

let overlayCanvas = null;
let overlayCtx = null;
let overlayDpr = 1;
let overlayWidth = 0;
let overlayHeight = 0;
let rafId = 0;

const activeDissolves = [];
const activeParticles = [];

const getBlockColorFallback = block => {
    try {
        if (block && typeof block.getColour === 'function') {
            const c = block.getColour();
            if (typeof c === 'string' && c) return c;
        }
    } catch {
        // Ignore
    }
    return '#4C97FF';
};

const clearVisualWobbleStyles = svgRoot => {
    if (!svgRoot || !svgRoot.style) return;
    svgRoot.style.transform = '';
    svgRoot.style.transformOrigin = '';
    svgRoot.style.transformBox = '';
};

const parsePolygonPoints = pointsAttr => {
    if (!pointsAttr) return [];
    const nums = pointsAttr.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
    const pts = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
        pts.push({x: nums[i], y: nums[i + 1]});
    }
    return pts;
};

const isPaintVisible = val => (
    typeof val === 'string' &&
    val !== '' &&
    val !== 'none' &&
    val !== 'transparent' &&
    val !== 'rgba(0, 0, 0, 0)'
);

const drawRoundedRect = (ctx, x, y, w, h, rx, ry) => {
    const rX = Math.min(Math.max(0, rx || 0), w * 0.5);
    const rY = Math.min(Math.max(0, ry || rx || 0), h * 0.5);
    if (rX <= 0 && rY <= 0) {
        ctx.rect(x, y, w, h);
        return;
    }
    ctx.moveTo(x + rX, y);
    ctx.lineTo(x + w - rX, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rY);
    ctx.lineTo(x + w, y + h - rY);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rX, y + h);
    ctx.lineTo(x + rX, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rY);
    ctx.lineTo(x, y + rY);
    ctx.quadraticCurveTo(x, y, x + rX, y);
    ctx.closePath();
};

const getNodeFillStroke = (el, cs) => {
    const fill = (cs && isPaintVisible(cs.fill)) ? cs.fill : el.getAttribute('fill');
    const stroke = (cs && isPaintVisible(cs.stroke)) ? cs.stroke : el.getAttribute('stroke');
    const strokeWidthRaw = cs && cs.strokeWidth ? parseFloat(cs.strokeWidth) : parseFloat(el.getAttribute('stroke-width'));
    const strokeWidth = Number.isFinite(strokeWidthRaw) ? strokeWidthRaw : 1;
    return {
        fill: isPaintVisible(fill) ? fill : null,
        stroke: isPaintVisible(stroke) && strokeWidth > 0 ? stroke : null,
        strokeWidth
    };
};

const renderBlockToBitmap = (block, svgRoot, rect) => {
    if (typeof document === 'undefined' || !svgRoot) return null;

    let bBox = null;
    try {
        if (typeof svgRoot.getBBox === 'function') {
            bBox = svgRoot.getBBox();
        }
    } catch {
        bBox = null;
    }

    const hasValidBBox = bBox && Number.isFinite(bBox.width) && bBox.width > 0 &&
        Number.isFinite(bBox.height) && bBox.height > 0;

    const sampleScale = Math.min(1, MAX_OFFSCREEN_DIM / Math.max(rect.width, rect.height));
    const cw = Math.max(4, Math.round(rect.width * sampleScale));
    const ch = Math.max(4, Math.round(rect.height * sampleScale));

    const offCanvas = document.createElement('canvas');
    offCanvas.width = cw;
    offCanvas.height = ch;
    const ctx = offCanvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) return null;

    let paintedCount = 0;

    if (hasValidBBox && typeof svgRoot.querySelectorAll === 'function') {
        let rootInv = null;
        try {
            const rootCtm = typeof svgRoot.getScreenCTM === 'function' ? svgRoot.getScreenCTM() : null;
            if (rootCtm) rootInv = rootCtm.inverse();
        } catch {
            rootInv = null;
        }

        const sx = cw / bBox.width;
        const sy = ch / bBox.height;

        const nodes = svgRoot.querySelectorAll('path, rect, circle, ellipse, polygon, text');
        for (let i = 0; i < nodes.length; i++) {
            const el = nodes[i];
            let cs = null;
            try {
                cs = window.getComputedStyle(el);
            } catch {
                cs = null;
            }
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0)) {
                continue;
            }

            const {fill, stroke, strokeWidth} = getNodeFillStroke(el, cs);
            if (!fill && !stroke) continue;

            let m = {a: 1, b: 0, c: 0, d: 1, e: 0, f: 0};
            if (rootInv && typeof el.getScreenCTM === 'function') {
                try {
                    const elCtm = el.getScreenCTM();
                    if (elCtm) {
                        m = rootInv.multiply(elCtm);
                    }
                } catch {
                    // Keep identity fallback
                }
            }

            ctx.save();
            ctx.setTransform(
                sx * m.a,
                sy * m.b,
                sx * m.c,
                sy * m.d,
                sx * (m.e - bBox.x),
                sy * (m.f - bBox.y)
            );
            if (cs && cs.opacity && parseFloat(cs.opacity) < 1) {
                ctx.globalAlpha = clamp(parseFloat(cs.opacity), 0, 1);
            }

            const tag = el.tagName ? el.tagName.toLowerCase() : '';
            if (tag === 'path') {
                const d = el.getAttribute('d');
                if (d && typeof Path2D === 'function') {
                    try {
                        const path2d = new Path2D(d);
                        if (fill) {
                            ctx.fillStyle = fill;
                            ctx.fill(path2d);
                            paintedCount++;
                        }
                        if (stroke) {
                            ctx.strokeStyle = stroke;
                            ctx.lineWidth = strokeWidth;
                            ctx.stroke(path2d);
                            paintedCount++;
                        }
                    } catch {
                        // Ignore invalid path
                    }
                }
            } else if (tag === 'rect') {
                const x = parseFloat(el.getAttribute('x')) || 0;
                const y = parseFloat(el.getAttribute('y')) || 0;
                const w = parseFloat(el.getAttribute('width')) || 0;
                const h = parseFloat(el.getAttribute('height')) || 0;
                const rx = parseFloat(el.getAttribute('rx')) || 0;
                const ry = parseFloat(el.getAttribute('ry')) || rx;
                if (w > 0 && h > 0) {
                    ctx.beginPath();
                    drawRoundedRect(ctx, x, y, w, h, rx, ry);
                    if (fill) {
                        ctx.fillStyle = fill;
                        ctx.fill();
                        paintedCount++;
                    }
                    if (stroke) {
                        ctx.strokeStyle = stroke;
                        ctx.lineWidth = strokeWidth;
                        ctx.stroke();
                        paintedCount++;
                    }
                }
            } else if (tag === 'circle') {
                const cx = parseFloat(el.getAttribute('cx')) || 0;
                const cy = parseFloat(el.getAttribute('cy')) || 0;
                const r = parseFloat(el.getAttribute('r')) || 0;
                if (r > 0) {
                    ctx.beginPath();
                    ctx.arc(cx, cy, r, 0, Math.PI * 2);
                    if (fill) {
                        ctx.fillStyle = fill;
                        ctx.fill();
                        paintedCount++;
                    }
                    if (stroke) {
                        ctx.strokeStyle = stroke;
                        ctx.lineWidth = strokeWidth;
                        ctx.stroke();
                        paintedCount++;
                    }
                }
            } else if (tag === 'ellipse') {
                const cx = parseFloat(el.getAttribute('cx')) || 0;
                const cy = parseFloat(el.getAttribute('cy')) || 0;
                const rx = parseFloat(el.getAttribute('rx')) || 0;
                const ry = parseFloat(el.getAttribute('ry')) || 0;
                if (rx > 0 && ry > 0) {
                    ctx.beginPath();
                    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
                    if (fill) {
                        ctx.fillStyle = fill;
                        ctx.fill();
                        paintedCount++;
                    }
                    if (stroke) {
                        ctx.strokeStyle = stroke;
                        ctx.lineWidth = strokeWidth;
                        ctx.stroke();
                        paintedCount++;
                    }
                }
            } else if (tag === 'polygon') {
                const pts = parsePolygonPoints(el.getAttribute('points'));
                if (pts.length >= 3) {
                    ctx.beginPath();
                    ctx.moveTo(pts[0].x, pts[0].y);
                    for (let p = 1; p < pts.length; p++) {
                        ctx.lineTo(pts[p].x, pts[p].y);
                    }
                    ctx.closePath();
                    if (fill) {
                        ctx.fillStyle = fill;
                        ctx.fill();
                        paintedCount++;
                    }
                    if (stroke) {
                        ctx.strokeStyle = stroke;
                        ctx.lineWidth = strokeWidth;
                        ctx.stroke();
                        paintedCount++;
                    }
                }
            } else if (tag === 'text') {
                const content = el.textContent;
                if (content && content.trim() && fill) {
                    const x = parseFloat(el.getAttribute('x')) || 0;
                    const y = (parseFloat(el.getAttribute('y')) || 0) + (parseFloat(el.getAttribute('dy')) || 0);
                    const fontStyle = (cs && cs.fontStyle) || 'normal';
                    const fontWeight = (cs && cs.fontWeight) || '600';
                    const fontSize = (cs && cs.fontSize) || '12pt';
                    const fontFamily = (cs && cs.fontFamily) || '"Helvetica Neue", Helvetica, Arial, sans-serif';
                    ctx.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
                    const anchor = (cs && cs.textAnchor) || el.getAttribute('text-anchor') || 'start';
                    ctx.textAlign = anchor === 'middle' ? 'center' : (anchor === 'end' ? 'right' : 'left');
                    const baseline = (cs && cs.dominantBaseline) || el.getAttribute('dominant-baseline') || '';
                    ctx.textBaseline = baseline === 'central' || baseline === 'middle' ? 'middle' : 'alphabetic';
                    ctx.fillStyle = fill;
                    ctx.fillText(content, x, y);
                    paintedCount++;
                }
            }

            ctx.restore();
        }
    }

    if (paintedCount === 0) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = getBlockColorFallback(block);
        ctx.beginPath();
        drawRoundedRect(ctx, 1, 1, cw - 2, ch - 2, Math.min(8, cw * 0.15), Math.min(8, ch * 0.25));
        ctx.fill();
    }

    return {
        canvas: offCanvas,
        ctx,
        cw,
        ch,
        sampleScale
    };
};

const ensureOverlayCanvas = () => {
    if (typeof document === 'undefined' || !document.body) return null;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 720;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (!overlayCanvas) {
        overlayCanvas = document.createElement('canvas');
        overlayCanvas.setAttribute('aria-hidden', 'true');
        overlayCanvas.style.cssText =
            'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:45;';
        document.body.appendChild(overlayCanvas);
        overlayCtx = overlayCanvas.getContext('2d');
    }

    if (overlayWidth !== vw || overlayHeight !== vh || overlayDpr !== dpr) {
        overlayWidth = vw;
        overlayHeight = vh;
        overlayDpr = dpr;
        overlayCanvas.width = Math.round(vw * dpr);
        overlayCanvas.height = Math.round(vh * dpr);
    }

    return overlayCtx;
};

const teardownOverlayCanvasIfIdle = () => {
    if (activeDissolves.length > 0 || activeParticles.length > 0) return;
    if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
    }
    if (overlayCanvas && overlayCanvas.parentNode) {
        overlayCanvas.parentNode.removeChild(overlayCanvas);
    }
    overlayCanvas = null;
    overlayCtx = null;
    overlayWidth = 0;
    overlayHeight = 0;
};

const createEdgeProfile = () => {
    const count = 14;
    const offsets = [];
    for (let i = 0; i < count; i++) {
        offsets.push((Math.random() - 0.5) * 0.14);
    }
    return offsets;
};

const drawDissolvingBlockRemnant = (ctx, item, elapsedMs) => {
    const {bitmap, rect, isRtl, cascadeDelayMs, edgeOffsets} = item;
    const localElapsed = elapsedMs - cascadeDelayMs;
    if (localElapsed < 0) {
        ctx.drawImage(bitmap, rect.left, rect.top, rect.width, rect.height);
        return true;
    }
    const progress = localElapsed / DISSOLVE_DURATION_MS;
    if (progress >= 1.05) {
        return false;
    }

    const bands = edgeOffsets.length;
    const bandH = rect.height / bands;
    const fade = clamp(1 - Math.max(0, (progress - 0.72) / 0.33), 0, 1);

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.beginPath();
    if (!isRtl) {
        ctx.moveTo(rect.right + 2, rect.top - 1);
        ctx.lineTo(rect.right + 2, rect.bottom + 1);
        for (let i = bands - 1; i >= 0; i--) {
            const ny = (i + 0.5) / bands;
            const waveX = clamp((progress * 1.15) - (ny * 0.14) + edgeOffsets[i], 0, 1.08);
            const px = rect.left + (waveX * rect.width);
            ctx.lineTo(px, rect.top + ((i + 1) * bandH));
            ctx.lineTo(px, rect.top + (i * bandH));
        }
    } else {
        ctx.moveTo(rect.left - 2, rect.top - 1);
        ctx.lineTo(rect.left - 2, rect.bottom + 1);
        for (let i = bands - 1; i >= 0; i--) {
            const ny = (i + 0.5) / bands;
            const waveX = clamp((progress * 1.15) - (ny * 0.14) + edgeOffsets[i], 0, 1.08);
            const px = rect.right - (waveX * rect.width);
            ctx.lineTo(px, rect.top + ((i + 1) * bandH));
            ctx.lineTo(px, rect.top + (i * bandH));
        }
    }
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(bitmap, rect.left, rect.top, rect.width, rect.height);
    ctx.restore();
    return true;
};

const renderDustFrame = now => {
    const ctx = ensureOverlayCanvas();
    if (!ctx) {
        activeDissolves.length = 0;
        activeParticles.length = 0;
        rafId = 0;
        return;
    }

    ctx.setTransform(overlayDpr, 0, 0, overlayDpr, 0, 0);
    ctx.clearRect(0, 0, overlayWidth, overlayHeight);

    for (let i = activeDissolves.length - 1; i >= 0; i--) {
        const item = activeDissolves[i];
        const elapsed = now - item.startTime;
        const alive = drawDissolvingBlockRemnant(ctx, item, elapsed);
        if (!alive) {
            activeDissolves.splice(i, 1);
        }
    }

    for (let i = activeParticles.length - 1; i >= 0; i--) {
        const p = activeParticles[i];
        const age = now - p.spawnTime;
        if (age < 0) continue;

        if (age >= p.lifeMs) {
            activeParticles.splice(i, 1);
            continue;
        }

        const t = age / 1000;
        const lifeRatio = age / p.lifeMs;
        const alpha = Math.pow(1 - lifeRatio, 1.55);
        if (alpha <= 0.01) continue;

        const swirlX = Math.sin((t * p.freq) + p.phase) * p.swirlAmp;
        const swirlY = Math.cos((t * (p.freq * 0.85)) + p.phase) * (p.swirlAmp * 0.8);

        const x = p.x0 + (p.vx * t) + (0.5 * p.ax * t * t) + swirlX;
        const y = p.y0 + (p.vy * t) + (0.5 * p.ay * t * t) + swirlY;
        const sz = p.size * (1 - (lifeRatio * 0.65));

        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(x - (sz * 0.5), y - (sz * 0.5), sz, sz);
    }

    ctx.globalAlpha = 1;

    if (activeDissolves.length > 0 || activeParticles.length > 0) {
        rafId = requestAnimationFrame(renderDustFrame);
    } else {
        rafId = 0;
        teardownOverlayCanvasIfIdle();
    }
};

const ensureAnimationRunning = () => {
    if (!rafId && typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(renderDustFrame);
    }
};

/**
 * Triggers a Telegram-style particle disintegration animation at the block's screen bounds.
 * Should be called before `block.dispose()` removes the SVG node from DOM.
 */
export const playBlockDustEffect = (block, {playSound = true, cascadeDelayMs = 0} = {}) => {
    if (
        !block ||
        block.disposed ||
        !block.workspace ||
        isReducedMotion() ||
        typeof window === 'undefined' ||
        typeof document === 'undefined'
    ) {
        return false;
    }

    const workspace = block.workspace;
    if (playSound && typeof workspace.getAudioManager === 'function') {
        try {
            const audioMgr = workspace.getAudioManager();
            if (audioMgr && typeof audioMgr.play === 'function') {
                audioMgr.play('delete');
            }
        } catch {
            // Ignore audio errors
        }
    }

    const svgRoot = typeof block.getSvgRoot === 'function' ? block.getSvgRoot() : null;
    if (!svgRoot || !svgRoot.isConnected || typeof svgRoot.getBoundingClientRect !== 'function') {
        return false;
    }

    clearVisualWobbleStyles(svgRoot);
    const rect = svgRoot.getBoundingClientRect();
    if (!rect || rect.width < 2 || rect.height < 2) {
        return false;
    }

    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 720;
    if (rect.right < 0 || rect.left > vw || rect.bottom < 0 || rect.top > vh) {
        return false;
    }

    const rendered = renderBlockToBitmap(block, svgRoot, rect);
    if (!rendered) return false;

    const {canvas, ctx, cw, ch, sampleScale} = rendered;
    let pixels;
    try {
        pixels = ctx.getImageData(0, 0, cw, ch).data;
    } catch {
        return false;
    }

    const remainingBudget = Math.max(120, MAX_TOTAL_PARTICLES - activeParticles.length);
    const perBlockTarget = Math.min(1150, remainingBudget);
    const step = Math.max(2, Math.ceil(Math.sqrt((cw * ch) / perBlockTarget)));

    const now = performance.now();
    const isRtl = Boolean(workspace.RTL);
    const dir = isRtl ? -1 : 1;

    activeDissolves.push({
        bitmap: canvas,
        rect: {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height
        },
        isRtl,
        cascadeDelayMs,
        startTime: now,
        edgeOffsets: createEdgeProfile()
    });

    for (let y = 0; y < ch; y += step) {
        for (let x = 0; x < cw; x += step) {
            const idx = ((y * cw) + x) * 4;
            const alpha = pixels[idx + 3];
            if (alpha < 48) continue;

            const r = pixels[idx];
            const g = pixels[idx + 1];
            const b = pixels[idx + 2];

            const nx = isRtl ? (1 - (x / cw)) : (x / cw);
            const ny = y / ch;
            const noise = (Math.random() - 0.5) * 0.24;
            const wavePos = clamp((nx * 0.72) + (ny * 0.14) + 0.06 + noise, 0, 1);

            const screenX = rect.left + (x / sampleScale) + ((Math.random() - 0.5) * 1.5);
            const screenY = rect.top + (y / sampleScale) + ((Math.random() - 0.5) * 1.5);

            activeParticles.push({
                x0: screenX,
                y0: screenY,
                vx: (dir * (30 + (Math.random() * 88))) + ((Math.random() - 0.5) * 32),
                vy: (-18 - (Math.random() * 70)) + ((Math.random() - 0.5) * 26),
                ax: dir * (28 + (Math.random() * 44)),
                ay: -24 - (Math.random() * 34),
                swirlAmp: 3 + (Math.random() * 8),
                freq: 5 + (Math.random() * 6),
                phase: Math.random() * Math.PI * 2,
                size: Math.max(1.8, (step / sampleScale) * (0.8 + (Math.random() * 0.45))),
                color: `rgb(${r},${g},${b})`,
                spawnTime: now + cascadeDelayMs + (wavePos * DISSOLVE_DURATION_MS),
                lifeMs: PARTICLE_MIN_LIFE_MS + (Math.random() * PARTICLE_LIFE_JITTER_MS)
            });
        }
    }

    ensureOverlayCanvas();
    ensureAnimationRunning();
    return true;
};

export const installUliDustBlocks = ScratchBlocks => {
    if (!ScratchBlocks || !ScratchBlocks.BlockAnimations || ScratchBlocks.__uliDustInstalled) return;
    ScratchBlocks.__uliDustInstalled = true;

    const animations = ScratchBlocks.BlockAnimations;
    const origDisposeUiEffect = animations.disposeUiEffect;

    animations.disposeUiEffect = function (block) {
        if (!isReducedMotion() && playBlockDustEffect(block, {playSound: true})) {
            return;
        }
        if (typeof origDisposeUiEffect === 'function') {
            return origDisposeUiEffect.call(this, block);
        }
    };
};
