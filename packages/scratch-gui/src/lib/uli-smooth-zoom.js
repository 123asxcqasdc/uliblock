const isReducedMotion = () => (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

const zoomStates = new WeakMap();

export const installUliSmoothZoom = ScratchBlocks => {
    if (!ScratchBlocks || !ScratchBlocks.WorkspaceSvg || ScratchBlocks.__uliSmoothZoomInstalled) return;
    ScratchBlocks.__uliSmoothZoomInstalled = true;

    const wsProto = ScratchBlocks.WorkspaceSvg.prototype;
    const origZoom = wsProto.zoom;
    const origSetScale = wsProto.setScale;

    if (typeof origZoom !== 'function' || typeof origSetScale !== 'function') return;

    let inSmoothStep = false;

    const stopZoomAnimation = workspace => {
        const state = zoomStates.get(workspace);
        if (!state) return;
        if (state.rafId) {
            cancelAnimationFrame(state.rafId);
            state.rafId = 0;
        }
        state.active = false;
        state.scrollToCenter = false;
    };

    const getOrCreateState = workspace => {
        let state = zoomStates.get(workspace);
        if (!state) {
            state = {
                active: false,
                targetScale: workspace.scale || 0.675,
                anchorX: 0,
                anchorY: 0,
                scrollToCenter: false,
                lastTime: 0,
                rafId: 0
            };
            zoomStates.set(workspace, state);
        }
        return state;
    };

    const applyScaleAtAnchor = (workspace, nextScale, anchorX, anchorY) => {
        const prevScale = workspace.scale || 0.675;
        if (prevScale > 0 && Math.abs(nextScale - prevScale) > 1e-6) {
            try {
                const canvas = typeof workspace.getCanvas === 'function' ? workspace.getCanvas() : null;
                const parentSvg = typeof workspace.getParentSvg === 'function' ? workspace.getParentSvg() : null;
                const metrics = typeof workspace.getMetrics === 'function' ? workspace.getMetrics() : null;
                if (canvas && parentSvg && metrics && typeof parentSvg.createSVGPoint === 'function') {
                    const ctm = typeof canvas.getCTM === 'function' ? canvas.getCTM() : null;
                    if (ctm) {
                        const pt = parentSvg.createSVGPoint();
                        pt.x = anchorX;
                        pt.y = anchorY;
                        const wsPt = pt.matrixTransform(ctm.inverse());
                        const factor = nextScale / prevScale;
                        if (workspace.scrollbar) {
                            const nextCtm = ctm
                                .translate(wsPt.x * (1 - factor), wsPt.y * (1 - factor))
                                .scale(factor);
                            workspace.scrollX = nextCtm.e - metrics.absoluteLeft;
                            workspace.scrollY = nextCtm.f - metrics.absoluteTop;
                        }
                    }
                }
            } catch {
                // Fallback to plain setScale below
            }
        }

        inSmoothStep = true;
        try {
            origSetScale.call(workspace, nextScale);
        } finally {
            inSmoothStep = false;
        }
    };

    const startZoomLoop = workspace => {
        const state = getOrCreateState(workspace);
        if (state.rafId) return;
        state.active = true;
        state.lastTime = performance.now();

        const step = now => {
            if (!state.active || workspace.disposed) {
                stopZoomAnimation(workspace);
                return;
            }
            if (typeof workspace.isDragging === 'function' && workspace.isDragging()) {
                stopZoomAnimation(workspace);
                return;
            }

            const dt = Math.min(0.032, Math.max(0.001, (now - state.lastTime) / 1000));
            state.lastTime = now;
            const lerp = 1 - Math.exp(-dt * 18);

            const curScale = Math.max(1e-4, workspace.scale || 0.675);
            const curLog = Math.log(curScale);
            const tgtLog = Math.log(Math.max(1e-4, state.targetScale));
            const scaleSettled = Math.abs(tgtLog - curLog) < 0.0012;
            const nextScale = scaleSettled ?
                state.targetScale :
                Math.exp(curLog + ((tgtLog - curLog) * lerp));

            applyScaleAtAnchor(workspace, nextScale, state.anchorX, state.anchorY);

            let scrollSettled = true;
            if (state.scrollToCenter && workspace.scrollbar && typeof workspace.getMetrics === 'function') {
                const m = workspace.getMetrics();
                if (m) {
                    const targetBarX = ((m.contentWidth - m.viewWidth) / 2) -
                        (workspace.flyout_ ? workspace.flyout_.width_ / 2 : 0);
                    const targetBarY = (m.contentHeight - m.viewHeight) / 2;
                    const curBarX = -workspace.scrollX - m.contentLeft;
                    const curBarY = -workspace.scrollY - m.contentTop;
                    const dx = targetBarX - curBarX;
                    const dy = targetBarY - curBarY;
                    if (Math.hypot(dx, dy) >= 0.8) {
                        scrollSettled = false;
                        workspace.scrollbar.set(
                            curBarX + (dx * lerp),
                            curBarY + (dy * lerp)
                        );
                    } else if (scaleSettled && typeof workspace.scrollCenter === 'function') {
                        workspace.scrollCenter();
                    }
                }
            }

            if (scaleSettled && scrollSettled) {
                stopZoomAnimation(workspace);
                return;
            }

            state.rafId = requestAnimationFrame(step);
        };

        state.rafId = requestAnimationFrame(step);
    };

    wsProto.setScale = function (newScale, ...rest) {
        if (!inSmoothStep) {
            stopZoomAnimation(this);
        }
        return origSetScale.call(this, newScale, ...rest);
    };

    wsProto.zoom = function (x, y, amount) {
        if (isReducedMotion() || typeof requestAnimationFrame !== 'function') {
            stopZoomAnimation(this);
            return origZoom.call(this, x, y, amount);
        }

        const zoomOpts = (this.options && this.options.zoomOptions) || {};
        const scaleSpeed = zoomOpts.scaleSpeed || 1.1;
        const minScale = zoomOpts.minScale || 0.3;
        const maxScale = zoomOpts.maxScale || 3.0;

        const state = getOrCreateState(this);
        const baseScale = state.active ? state.targetScale : (this.scale || 0.675);
        const nextTarget = clamp(baseScale * Math.pow(scaleSpeed, amount), minScale, maxScale);

        if (Math.abs(nextTarget - (this.scale || 0.675)) < 1e-4 && !state.active) {
            return;
        }

        state.targetScale = nextTarget;
        state.anchorX = x;
        state.anchorY = y;
        state.scrollToCenter = false;

        try {
            if (ScratchBlocks.WidgetDiv && typeof ScratchBlocks.WidgetDiv.hide === 'function') {
                ScratchBlocks.WidgetDiv.hide(true);
            }
            if (ScratchBlocks.DropDownDiv && typeof ScratchBlocks.DropDownDiv.hideWithoutAnimation === 'function') {
                ScratchBlocks.DropDownDiv.hideWithoutAnimation();
            }
        } catch {
            // Ignore chaff hide errors
        }

        startZoomLoop(this);
    };

    const smoothResetZoom = workspace => {
        if (!workspace) return;
        const zoomOpts = (workspace.options && workspace.options.zoomOptions) || {};
        const startScale = zoomOpts.startScale || 0.675;
        if (isReducedMotion() || typeof requestAnimationFrame !== 'function') {
            stopZoomAnimation(workspace);
            origSetScale.call(workspace, startScale);
            if (typeof workspace.scrollCenter === 'function') {
                workspace.scrollCenter();
            }
            return;
        }

        const metrics = typeof workspace.getMetrics === 'function' ? workspace.getMetrics() : null;
        const state = getOrCreateState(workspace);
        state.targetScale = startScale;
        state.anchorX = metrics ? (metrics.viewWidth / 2) : 0;
        state.anchorY = metrics ? (metrics.viewHeight / 2) : 0;
        state.scrollToCenter = true;

        try {
            if (ScratchBlocks.WidgetDiv && typeof ScratchBlocks.WidgetDiv.hide === 'function') {
                ScratchBlocks.WidgetDiv.hide(true);
            }
            if (ScratchBlocks.DropDownDiv && typeof ScratchBlocks.DropDownDiv.hideWithoutAnimation === 'function') {
                ScratchBlocks.DropDownDiv.hideWithoutAnimation();
            }
        } catch {
            // Ignore
        }

        startZoomLoop(workspace);
    };

    if (ScratchBlocks.ZoomControls && ScratchBlocks.ZoomControls.prototype) {
        const zcProto = ScratchBlocks.ZoomControls.prototype;
        const origCreateDom = zcProto.createDom;
        if (typeof origCreateDom === 'function') {
            zcProto.createDom = function (...args) {
                const svgGroup = origCreateDom.apply(this, args);
                if (svgGroup && typeof svgGroup.addEventListener === 'function') {
                    const resetPath = this.ZOOM_RESET_PATH_ || 'zoom-reset.svg';
                    const onResetPointer = e => {
                        if (isReducedMotion()) return;
                        const target = e.target;
                        if (!target) return;
                        const href = (typeof target.getAttribute === 'function' && (
                            target.getAttribute('xlink:href') || target.getAttribute('href')
                        )) || '';
                        const images = typeof svgGroup.querySelectorAll === 'function' ?
                            svgGroup.querySelectorAll('image') :
                            null;
                        const isResetTarget = href.includes(resetPath) ||
                            (images && images[2] && (target === images[2] || images[2].contains(target)));
                        if (!isResetTarget) return;

                        e.stopImmediatePropagation();
                        e.stopPropagation();
                        e.preventDefault();
                        const ws = this.workspace_;
                        if (ws) {
                            if (typeof ws.markFocused === 'function') ws.markFocused();
                            if (ScratchBlocks.Touch && typeof ScratchBlocks.Touch.clearTouchIdentifier === 'function') {
                                ScratchBlocks.Touch.clearTouchIdentifier();
                            }
                            smoothResetZoom(ws);
                        }
                    };
                    svgGroup.addEventListener('mousedown', onResetPointer, true);
                    svgGroup.addEventListener('touchstart', onResetPointer, true);
                }
                return svgGroup;
            };
        }
    }
};
