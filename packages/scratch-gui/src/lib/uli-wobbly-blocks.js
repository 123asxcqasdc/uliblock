const isReducedMotion = () => (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

const activeBlockAnimations = new WeakMap();
const draggerStates = new WeakMap();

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

const applyLocalSvgWobbleTransform = (svgRoot, pivot, lagX, lagY) => {
    const {skewX, skewY, rotate, scaleX, scaleY} = computeWobbleAngles(lagX, lagY);
    const {cx, cy} = pivot;
    svgRoot.setAttribute(
        'transform',
        `translate(${cx.toFixed(1)},${cy.toFixed(1)}) ` +
        `rotate(${rotate.toFixed(2)}) ` +
        `skewX(${skewX.toFixed(2)}) ` +
        `skewY(${skewY.toFixed(2)}) ` +
        `scale(${scaleX.toFixed(4)},${scaleY.toFixed(4)}) ` +
        `translate(${(-cx).toFixed(1)},${(-cy).toFixed(1)})`
    );
};

const applySvgWobbleTransform = (svgRoot, posX, posY, pivot, lagX, lagY) => {
    const {skewX, skewY, rotate, scaleX, scaleY} = computeWobbleAngles(lagX, lagY);
    const {cx, cy} = pivot;
    svgRoot.setAttribute(
        'transform',
        `translate(${posX.toFixed(2)},${posY.toFixed(2)}) ` +
        `translate(${cx.toFixed(1)},${cy.toFixed(1)}) ` +
        `rotate(${rotate.toFixed(2)}) ` +
        `skewX(${skewX.toFixed(2)}) ` +
        `skewY(${skewY.toFixed(2)}) ` +
        `scale(${scaleX.toFixed(4)},${scaleY.toFixed(4)}) ` +
        `translate(${(-cx).toFixed(1)},${(-cy).toFixed(1)})`
    );
};

export const stopBlockWobble = block => {
    if (!block) return;
    const entry = activeBlockAnimations.get(block);
    if (!entry) return;
    if (entry.rafId) {
        cancelAnimationFrame(entry.rafId);
    }
    activeBlockAnimations.delete(block);
    try {
        if (!block.disposed && block.workspace && typeof block.getSvgRoot === 'function') {
            const svgRoot = block.getSvgRoot();
            const xy = typeof block.getRelativeToSurfaceXY === 'function' ?
                block.getRelativeToSurfaceXY() :
                entry.targetXY;
            if (svgRoot && xy) {
                svgRoot.setAttribute('transform', `translate(${xy.x},${xy.y})`);
            }
        }
    } catch {
        // Ignore cleanup errors on disposed blocks
    }
};

/**
 * Animates a block on the workspace canvas with KDE-style damped spring wobble,
 * optionally flying from `startXY` to `targetXY` (used by Clean up Blocks).
 */
export const startBlockWobble = (block, {
    startXY = null,
    targetXY = null,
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

    const endXY = targetXY || (
        typeof block.getRelativeToSurfaceXY === 'function' ?
            block.getRelativeToSurfaceXY() :
            {x: 0, y: 0}
    );
    const beginXY = startXY || endXY;
    const pivot = getBlockPivot(block);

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
        svgRoot.setAttribute('transform', `translate(${beginXY.x.toFixed(2)},${beginXY.y.toFixed(2)})`);
    }

    const entry = {
        rafId: 0,
        targetXY: endXY
    };
    activeBlockAnimations.set(block, entry);

    const step = now => {
        if (activeBlockAnimations.get(block) !== entry) return;
        if (block.disposed || !block.workspace || !svgRoot.isConnected) {
            activeBlockAnimations.delete(block);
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

        // Position spring (slides block from old position to new clean-up position)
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

        applySvgWobbleTransform(svgRoot, posX, posY, pivot, lagX, lagY);

        const settledPos = Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25 &&
            Math.abs(posVx) < 1 && Math.abs(posVy) < 1;
        const settledWobble = Math.abs(lagX) < 0.15 && Math.abs(lagY) < 0.15 &&
            Math.abs(lagVx) < 1.5 && Math.abs(lagVy) < 1.5;
        const timedOut = (now - createdAt) > (delayMs + 1100);

        if ((settledPos && settledWobble) || timedOut) {
            activeBlockAnimations.delete(block);
            svgRoot.setAttribute('transform', `translate(${endXY.x},${endXY.y})`);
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
    if (state.svgRoot) {
        state.svgRoot.removeAttribute('transform');
    }
    draggerStates.delete(dragger);
    return state;
};

const startDragSurfaceLoop = (dragger, workspace, svgRoot, block) => {
    const pivot = getBlockPivot(block);
    const state = {
        workspace,
        svgRoot,
        pivot,
        targetVx: 0,
        targetVy: 0,
        lagX: 0,
        lagY: 0,
        lagVx: 0,
        lagVy: 0,
        lastMouseXY: null,
        lastEventTime: performance.now(),
        lastFrameTime: performance.now(),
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

        // Transform the dragged block's own <g> inside dragGroup_ so dragGroup_'s
        // translate(...) scale(workspaceScale) SVG transform remains untouched.
        applyLocalSvgWobbleTransform(svgRoot, state.pivot, state.lagX, state.lagY);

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
    if (!ScratchBlocks || ScratchBlocks.__uliWobblyInstalled) return;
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
                return origDrag.apply(this, args);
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
                    startBlockWobble(rootBlock, {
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
