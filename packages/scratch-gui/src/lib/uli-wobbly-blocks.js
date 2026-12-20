import {installUliDustBlocks} from './uli-dust-blocks';
import {installUliSmoothZoom} from './uli-smooth-zoom';
import {isUliReducedMotion} from './uli-animations';

const isReducedMotion = isUliReducedMotion;

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

const activeBlockAnimations = new WeakMap();
const draggerStates = new WeakMap();

let pointerTrackingInstalled = false;
let lastPointerDown = null;
let lastPointerMove = null;

const getEventClientXY = e => {
    if (!e) return null;
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        return {x: e.clientX, y: e.clientY};
    }
    const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
    if (touch && Number.isFinite(touch.clientX) && Number.isFinite(touch.clientY)) {
        return {x: touch.clientX, y: touch.clientY};
    }
    return null;
};

const ensurePointerTracking = () => {
    if (pointerTrackingInstalled || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
        return;
    }
    pointerTrackingInstalled = true;

    const recordDown = e => {
        const pt = getEventClientXY(e);
        if (!pt) return;
        const entry = {x: pt.x, y: pt.y, time: performance.now()};
        lastPointerDown = entry;
        lastPointerMove = entry;
    };

    const recordMove = e => {
        const pt = getEventClientXY(e);
        if (!pt) return;
        lastPointerMove = {x: pt.x, y: pt.y, time: performance.now()};
    };

    const opts = {capture: true, passive: true};
    window.addEventListener('pointerdown', recordDown, opts);
    window.addEventListener('mousedown', recordDown, opts);
    window.addEventListener('touchstart', recordDown, opts);
    window.addEventListener('pointermove', recordMove, opts);
    window.addEventListener('mousemove', recordMove, opts);
    window.addEventListener('touchmove', recordMove, opts);
};

const getCursorBlockPivot = (svgRoot, clientX, clientY) => {
    if (!svgRoot || !Number.isFinite(clientX) || !Number.isFinite(clientY)) {
        return null;
    }
    const prevTransform = svgRoot.style ? svgRoot.style.transform : '';
    try {
        if (prevTransform && svgRoot.style) {
            svgRoot.style.transform = '';
        }
        const ownerSvg = svgRoot.ownerSVGElement || (typeof svgRoot.closest === 'function' ? svgRoot.closest('svg') : null);
        const ctm = typeof svgRoot.getScreenCTM === 'function' ? svgRoot.getScreenCTM() : null;
        if (!ownerSvg || typeof ownerSvg.createSVGPoint !== 'function' || !ctm) {
            return null;
        }
        const inv = ctm.inverse();
        const pt = ownerSvg.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        const local = pt.matrixTransform(inv);
        if (!Number.isFinite(local.x) || !Number.isFinite(local.y)) {
            return null;
        }
        if (typeof svgRoot.getBBox === 'function') {
            const bbox = svgRoot.getBBox();
            if (bbox && bbox.width > 0 && bbox.height > 0) {
                const margin = 48;
                if (
                    local.x < bbox.x - margin ||
                    local.x > bbox.x + bbox.width + margin ||
                    local.y < bbox.y - margin ||
                    local.y > bbox.y + bbox.height + margin
                ) {
                    return null;
                }
            }
        }
        return {cx: local.x, cy: local.y};
    } catch {
        return null;
    } finally {
        if (prevTransform && svgRoot.style) {
            svgRoot.style.transform = prevTransform;
        }
    }
};

const computeWobbleAngles = (lagX, lagY) => ({
    skewX: clamp(-lagX * 0.24, -15, 15),
    skewY: clamp(lagY * 0.12, -8, 8),
    rotate: clamp(lagX * 0.06, -6, 6),
    scaleX: clamp(1 + (Math.abs(lagX) * 0.0011) - (Math.abs(lagY) * 0.0007), 0.93, 1.07),
    scaleY: clamp(1 + (Math.abs(lagY) * 0.0014) - (Math.abs(lagX) * 0.0007), 0.93, 1.08)
});

const getBlockPivot = block => {
    try {
        if (block && typeof block.getHeightWidth === 'function') {
            const hw = block.getHeightWidth();
            if (hw && Number.isFinite(hw.width) && hw.width > 0) {
                return {
                    cx: (block.RTL ? -hw.width : hw.width) * 0.5,
                    cy: Math.min(20, Math.max(12, hw.height * 0.25))
                };
            }
        }
    } catch {
        // Ignore
    }
    return {cx: 48, cy: 18};
};

const DEG_TO_RAD = Math.PI / 180;

const computeWobbleMatrix = (posX, posY, pivot, lagX, lagY) => {
    const {skewX, skewY, rotate, scaleX, scaleY} = computeWobbleAngles(lagX, lagY);
    const {cx, cy} = pivot;
    const rad = rotate * DEG_TO_RAD;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const tx = Math.tan(skewX * DEG_TO_RAD);
    const ty = Math.tan(skewY * DEG_TO_RAD);

    // M = T(posX + cx, posY + cy) * R(rotate) * SkewX(skewX) * SkewY(skewY) * Scale(scaleX, scaleY) * T(-cx, -cy)
    const m00 = scaleX + (tx * scaleX * ty);
    const m01 = tx * scaleY;
    const m10 = scaleX * ty;
    const m11 = scaleY;

    const a = (cos * m00) - (sin * m10);
    const b = (sin * m00) + (cos * m10);
    const c = (cos * m01) - (sin * m11);
    const d = (sin * m01) + (cos * m11);
    const e = (posX + cx) - ((a * cx) + (c * cy));
    const f = (posY + cy) - ((b * cx) + (d * cy));

    // Uses CSS matrix(...) with no "translate" token and leaves SVG transform attributes untouched,
    // so Blockly.utils.getRelativeXY / getScale_ always read exact native block coordinates.
    return `matrix(${a.toFixed(5)},${b.toFixed(5)},${c.toFixed(5)},${d.toFixed(5)},${e.toFixed(2)},${f.toFixed(2)})`;
};

const applyCssWobbleMatrix = (svgRoot, posX, posY, pivot, lagX, lagY) => {
    svgRoot.style.transformBox = 'view-box';
    svgRoot.style.transformOrigin = '0px 0px';
    svgRoot.style.transform = computeWobbleMatrix(posX, posY, pivot, lagX, lagY);
};

const clearCssWobbleMatrix = svgRoot => {
    if (!svgRoot || !svgRoot.style) return;
    svgRoot.style.transform = '';
    svgRoot.style.transformOrigin = '';
    svgRoot.style.transformBox = '';
};

export const stopBlockWobble = block => {
    if (!block) return;
    const entry = activeBlockAnimations.get(block);
    if (!entry) return;
    if (entry.rafId) {
        cancelAnimationFrame(entry.rafId);
    }
    activeBlockAnimations.delete(block);
    clearCssWobbleMatrix(entry.svgRoot);
};

/**
 * Animates a block on the workspace canvas with KDE-style damped spring wobble,
 * optionally flying from `startXY` to `targetXY` (used by Clean up Blocks).
 */
export const startBlockWobble = (block, {
    startXY = null,
    targetXY = null,
    pivot: customPivot = null,
    initialLagX = 0,
    initialLagY = 0,
    initialLagVelX = 0,
    initialLagVelY = 0,
    delayMs = 0
} = {}) => {
    if (!block || block.disposed || !block.workspace || isReducedMotion()) return;
    if (typeof block.isInFlyout === 'boolean' && block.isInFlyout) return;
    const svgRoot = typeof block.getSvgRoot === 'function' ? block.getSvgRoot() : null;
    if (!svgRoot || !svgRoot.isConnected) return;

    stopBlockWobble(block);

    const fixedTarget = Boolean(targetXY);
    const getLiveEndXY = () => (
        typeof block.getRelativeToSurfaceXY === 'function' ?
            block.getRelativeToSurfaceXY() :
            {x: 0, y: 0}
    );
    const initialEndXY = targetXY || getLiveEndXY();
    const beginXY = startXY || initialEndXY;
    const pivot = (
        customPivot &&
        Number.isFinite(customPivot.cx) &&
        Number.isFinite(customPivot.cy)
    ) ? customPivot : getBlockPivot(block);

    let posX = beginXY.x;
    let posY = beginXY.y;
    let posVx = 0;
    let posVy = 0;

    let lagX = initialLagX;
    let lagY = initialLagY;
    let lagVx = initialLagVelX;
    let lagVy = initialLagVelY;

    const posStiffness = 195;
    const posDamping = 21;
    const wobbleStiffness = 225;
    const wobbleDamping = 13.0;

    const createdAt = performance.now();
    let lastTime = createdAt;
    let started = delayMs <= 0;

    if (!started) {
        applyCssWobbleMatrix(svgRoot, beginXY.x, beginXY.y, pivot, 0, 0);
    }

    const entry = {
        rafId: 0,
        svgRoot
    };
    activeBlockAnimations.set(block, entry);

    const step = now => {
        if (activeBlockAnimations.get(block) !== entry) return;
        if (block.disposed || !block.workspace || !svgRoot.isConnected) {
            activeBlockAnimations.delete(block);
            clearCssWobbleMatrix(svgRoot);
            return;
        }

        if (!started) {
            if (now - createdAt < delayMs) {
                entry.rafId = requestAnimationFrame(step);
                return;
            }
            started = true;
            lastTime = now;
        }

        const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const endXY = fixedTarget ? initialEndXY : getLiveEndXY();

        // Position spring (slides block from old position to new clean-up / bumped position)
        const dx = endXY.x - posX;
        const dy = endXY.y - posY;
        const posAx = (posStiffness * dx) - (posDamping * posVx);
        const posAy = (posStiffness * dy) - (posDamping * posVy);
        posVx += posAx * dt;
        posVy += posAy * dt;
        posX += posVx * dt;
        posY += posVy * dt;

        // Wobbly spring excited by movement velocity + damped inertia
        const targetLagX = clamp(posVx * 0.055, -36, 36);
        const targetLagY = clamp(posVy * 0.055, -32, 32);
        const wAx = (wobbleStiffness * (targetLagX - lagX)) - (wobbleDamping * lagVx);
        const wAy = (wobbleStiffness * (targetLagY - lagY)) - (wobbleDamping * lagVy);
        lagVx += wAx * dt;
        lagVy += wAy * dt;
        lagX += lagVx * dt;
        lagY += lagVy * dt;

        applyCssWobbleMatrix(svgRoot, posX, posY, pivot, lagX, lagY);

        const settledPos = Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25 &&
            Math.abs(posVx) < 1 && Math.abs(posVy) < 1;
        const settledWobble = Math.abs(lagX) < 0.15 && Math.abs(lagY) < 0.15 &&
            Math.abs(lagVx) < 1.5 && Math.abs(lagVy) < 1.5;
        const timedOut = (now - createdAt) > (delayMs + 1100);

        if ((settledPos && settledWobble) || timedOut) {
            activeBlockAnimations.delete(block);
            clearCssWobbleMatrix(svgRoot);
            return;
        }

        entry.rafId = requestAnimationFrame(step);
    };

    entry.rafId = requestAnimationFrame(step);
};

const clearDragSurfaceWobble = dragger => {
    const state = draggerStates.get(dragger);
    if (!state) return null;
    if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
    }
    clearCssWobbleMatrix(state.svgRoot);
    draggerStates.delete(dragger);
    return state;
};

const startDragSurfaceLoop = (dragger, workspace, svgRoot, block) => {
    const now = performance.now();
    const downSample = lastPointerDown && (now - lastPointerDown.time) < 2000 ? lastPointerDown : null;
    const moveSample = lastPointerMove && (now - lastPointerMove.time) < 400 ? lastPointerMove : null;
    const initialPointer = downSample || moveSample;
    const cursorPivot = initialPointer ?
        getCursorBlockPivot(svgRoot, initialPointer.x, initialPointer.y) :
        null;
    const pivot = cursorPivot || getBlockPivot(block);

    const state = {
        workspace,
        svgRoot,
        pivot,
        hasCursorPivot: Boolean(cursorPivot),
        refinedWithDragEvent: false,
        targetVx: 0,
        targetVy: 0,
        lagX: 0,
        lagY: 0,
        lagVx: 0,
        lagVy: 0,
        lastMouseXY: null,
        lastEventTime: now,
        lastFrameTime: now,
        rafId: 0
    };
    draggerStates.set(dragger, state);

    const dragSurface = workspace && workspace.blockDragSurface_;
    if (dragSurface && dragSurface.SVG_) {
        dragSurface.SVG_.style.overflow = 'visible';
    }

    const stiffness = 210;
    const damping = 13.5;

    const tick = now => {
        if (draggerStates.get(dragger) !== state) return;
        if (!svgRoot.isConnected || (block && block.disposed)) {
            clearDragSurfaceWobble(dragger);
            return;
        }
        const dt = Math.min(0.032, Math.max(0.001, (now - state.lastFrameTime) / 1000));
        state.lastFrameTime = now;

        // Decay target velocity if pointer pauses while dragging
        const idleMs = now - state.lastEventTime;
        if (idleMs > 30) {
            const decay = Math.exp(-dt * 12);
            state.targetVx *= decay;
            state.targetVy *= decay;
        }

        const goalLagX = clamp(state.targetVx * 0.042, -38, 38);
        const goalLagY = clamp(state.targetVy * 0.042, -32, 32);

        const ax = (stiffness * (goalLagX - state.lagX)) - (damping * state.lagVx);
        const ay = (stiffness * (goalLagY - state.lagY)) - (damping * state.lagVy);
        state.lagVx += ax * dt;
        state.lagVy += ay * dt;
        state.lagX += state.lagVx * dt;
        state.lagY += state.lagVy * dt;

        // Visual-only CSS matrix(...) on svgRoot inside dragGroup_: preserves dragGroup_'s
        // translate(...) scale(workspaceScale) and keeps Blockly's getRelativeXY() at (0,0).
        applyCssWobbleMatrix(svgRoot, 0, 0, state.pivot, state.lagX, state.lagY);

        state.rafId = requestAnimationFrame(tick);
    };

    state.rafId = requestAnimationFrame(tick);
    return state;
};

export const animateCleanUpWobble = (workspace, beforePositions) => {
    if (!workspace || !beforePositions || isReducedMotion()) return;
    if (typeof workspace.getTopBlocks !== 'function') return;

    const topBlocks = workspace.getTopBlocks(false);
    if (!Array.isArray(topBlocks) || topBlocks.length === 0) return;

    // Sort top-to-bottom, left-to-right for a pleasing wave cascade
    const entries = topBlocks
        .filter(block => block && !block.disposed && typeof block.getRelativeToSurfaceXY === 'function')
        .map(block => {
            const afterXY = block.getRelativeToSurfaceXY();
            const beforeXY = beforePositions.get(block.id) || afterXY;
            return {block, beforeXY, afterXY};
        })
        .sort((a, b) => (a.afterXY.x - b.afterXY.x) || (a.afterXY.y - b.afterXY.y));

    entries.forEach((item, index) => {
        const dx = item.afterXY.x - item.beforeXY.x;
        const dy = item.afterXY.y - item.beforeXY.y;
        const moved = Math.abs(dx) + Math.abs(dy) > 1;
        const delayMs = Math.min(index, 20) * 16;

        startBlockWobble(item.block, {
            startXY: item.beforeXY,
            targetXY: item.afterXY,
            initialLagX: moved ? clamp(-dx * 0.08, -14, 14) : 0,
            initialLagY: moved ? clamp(-dy * 0.08, -14, 14) : 0,
            initialLagVelX: moved ? 0 : 75,
            initialLagVelY: moved ? 0 : 120,
            delayMs
        });
    });
};

export const installUliWobblyBlocks = ScratchBlocks => {
    if (!ScratchBlocks) return;
    ensurePointerTracking();
    installUliDustBlocks(ScratchBlocks);
    installUliSmoothZoom(ScratchBlocks);
    if (ScratchBlocks.__uliWobblyInstalled) return;
    ScratchBlocks.__uliWobblyInstalled = true;

    // 1. Patch BlockDragger for live KDE Wobbly Window feel during script dragging + landing wobble
    if (ScratchBlocks.BlockDragger && ScratchBlocks.BlockDragger.prototype) {
        const proto = ScratchBlocks.BlockDragger.prototype;
        const origStart = proto.startBlockDrag;
        const origDrag = proto.dragBlock;
        const origEnd = proto.endBlockDrag;
        const origDispose = proto.dispose;

        if (typeof origStart === 'function') {
            proto.startBlockDrag = function (...args) {
                if (this.draggingBlock_) {
                    stopBlockWobble(
                        typeof this.draggingBlock_.getRootBlock === 'function' ?
                            this.draggingBlock_.getRootBlock() :
                            this.draggingBlock_
                    );
                }
                const result = origStart.apply(this, args);
                if (!isReducedMotion()) {
                    const dragSurface = this.workspace_ && this.workspace_.blockDragSurface_;
                    const svgRoot = (
                        dragSurface &&
                        typeof dragSurface.getCurrentBlock === 'function' ?
                            dragSurface.getCurrentBlock() :
                            null
                    ) || (dragSurface && dragSurface.dragGroup_ && dragSurface.dragGroup_.firstChild);
                    if (svgRoot) {
                        clearDragSurfaceWobble(this);
                        startDragSurfaceLoop(this, this.workspace_, svgRoot, this.draggingBlock_);
                    }
                }
                return result;
            };
        }

        if (typeof origDrag === 'function') {
            proto.dragBlock = function (...args) {
                const dragEvent = args[0];
                const currentDragDeltaXY = args[1];
                const state = draggerStates.get(this);
                if (state && currentDragDeltaXY) {
                    const now = performance.now();
                    const dt = Math.max(0.008, (now - state.lastEventTime) / 1000);
                    if (state.lastMouseXY) {
                        const instVx = (currentDragDeltaXY.x - state.lastMouseXY.x) / dt;
                        const instVy = (currentDragDeltaXY.y - state.lastMouseXY.y) / dt;
                        state.targetVx = (state.targetVx * 0.45) + (instVx * 0.55);
                        state.targetVy = (state.targetVy * 0.45) + (instVy * 0.55);
                    }
                    state.lastMouseXY = {x: currentDragDeltaXY.x, y: currentDragDeltaXY.y};
                    state.lastEventTime = now;
                }
                const result = origDrag.apply(this, args);
                if (state && !state.refinedWithDragEvent) {
                    state.refinedWithDragEvent = true;
                    const eventPt = getEventClientXY(dragEvent);
                    if (eventPt) {
                        const refined = getCursorBlockPivot(state.svgRoot, eventPt.x, eventPt.y);
                        if (refined) {
                            state.pivot = refined;
                            state.hasCursorPivot = true;
                        }
                    }
                }
                return result;
            };
        }

        if (typeof origEnd === 'function') {
            proto.endBlockDrag = function (...args) {
                const state = clearDragSurfaceWobble(this);
                const draggingBlock = this.draggingBlock_;
                const result = origEnd.apply(this, args);

                if (
                    state &&
                    !isReducedMotion() &&
                    !this.wouldDeleteBlock_ &&
                    !this.wasOutside_ &&
                    draggingBlock &&
                    !draggingBlock.disposed &&
                    draggingBlock.workspace
                ) {
                    const rootBlock = typeof draggingBlock.getRootBlock === 'function' ?
                        draggingBlock.getRootBlock() :
                        draggingBlock;
                    const attachedToParent = rootBlock !== draggingBlock;
                    let landingPivot = null;
                    if (state.hasCursorPivot && state.pivot) {
                        if (
                            attachedToParent &&
                            typeof draggingBlock.getRelativeToSurfaceXY === 'function' &&
                            typeof rootBlock.getRelativeToSurfaceXY === 'function'
                        ) {
                            const dragRel = draggingBlock.getRelativeToSurfaceXY();
                            const rootRel = rootBlock.getRelativeToSurfaceXY();
                            landingPivot = {
                                cx: state.pivot.cx + (dragRel.x - rootRel.x),
                                cy: state.pivot.cy + (dragRel.y - rootRel.y)
                            };
                        } else {
                            landingPivot = state.pivot;
                        }
                    }
                    startBlockWobble(rootBlock, {
                        pivot: landingPivot,
                        initialLagX: state.lagX,
                        initialLagY: state.lagY,
                        initialLagVelX: state.lagVx,
                        initialLagVelY: state.lagVy + (attachedToParent ? 150 : 60)
                    });
                }
                return result;
            };
        }

        if (typeof origDispose === 'function') {
            proto.dispose = function (...args) {
                clearDragSurfaceWobble(this);
                return origDispose.apply(this, args);
            };
        }
    }

    // 2. Patch WorkspaceSvg.prototype.cleanUp safely (compatible with DevTools Clean Up Plus)
    if (ScratchBlocks.WorkspaceSvg && ScratchBlocks.WorkspaceSvg.prototype) {
        const wsProto = ScratchBlocks.WorkspaceSvg.prototype;
        const baseCleanUp = wsProto.cleanUp;
        if (typeof baseCleanUp === 'function') {
            let overrideCleanUp = null;
            let inCleanUp = false;

            const wrappedCleanUp = function (...args) {
                if (inCleanUp) {
                    return baseCleanUp.apply(this, args);
                }
                if (isReducedMotion() || typeof this.getTopBlocks !== 'function') {
                    inCleanUp = true;
                    try {
                        return (overrideCleanUp || baseCleanUp).apply(this, args);
                    } finally {
                        inCleanUp = false;
                    }
                }

                const beforePositions = new Map();
                const topBlocks = this.getTopBlocks(false);
                if (Array.isArray(topBlocks)) {
                    for (const block of topBlocks) {
                        if (block && !block.disposed && typeof block.getRelativeToSurfaceXY === 'function') {
                            stopBlockWobble(block);
                            const xy = block.getRelativeToSurfaceXY();
                            beforePositions.set(block.id, {x: xy.x, y: xy.y});
                        }
                    }
                }

                inCleanUp = true;
                let res;
                try {
                    res = (overrideCleanUp || baseCleanUp).apply(this, args);
                } finally {
                    inCleanUp = false;
                }

                animateCleanUpWobble(this, beforePositions);
                return res;
            };

            Object.defineProperty(wsProto, 'cleanUp', {
                configurable: true,
                enumerable: true,
                get () {
                    return wrappedCleanUp;
                },
                set (fn) {
                    overrideCleanUp = typeof fn === 'function' ? fn : null;
                }
            });
        }
    }
};
