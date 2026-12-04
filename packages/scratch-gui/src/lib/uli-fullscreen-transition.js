import {isUliReducedMotion} from './uli-animations.js';

const DURATION_MS = 340;
const FADE_OUT_DURATION_MS = 210;
const FADE_IN_DURATION_MS = 250;
const FADE_IN_DELAY_MS = 85;
const EASE_OUT_EXPO = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)';

const isVisibleElement = el => {
    if (!el || !(el instanceof HTMLElement)) return false;
    let cur = el;
    while (cur && cur !== document.body) {
        const cs = window.getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.02) {
            return false;
        }
        cur = cur.parentElement;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
};

const getControlsItems = wrapperEl => {
    const container = wrapperEl.querySelector('[class*="controls_controls-container_"]');
    if (!container) return [];
    const items = [];
    Array.from(container.children).forEach((child, idx) => {
        if (!isVisibleElement(child)) return;
        const cls = typeof child.className === 'string' ? child.className : '';
        let key = `ctrl-${idx}`;
        if (cls.includes('green-flag')) key = 'green-flag';
        else if (cls.includes('stop-all')) key = 'stop-all';
        else if (cls.includes('turbo-mode')) key = 'turbo-mode';
        else if (cls.includes('framerate-indicator')) key = 'framerate';
        else if (cls.includes('sa-')) key = `addon-${cls.split(/\s+/)[0]}`;
        items.push({key, el: child, rect: child.getBoundingClientRect()});
    });
    return items;
};

const getFullscreenButtonItem = wrapperEl => {
    const rightRow = wrapperEl.querySelector(
        '[class*="stage-header_stage-size-row_"], [class*="stage-header_fullscreen-buttons-row_"]'
    );
    if (!rightRow) return null;
    const children = Array.from(rightRow.children).filter(isVisibleElement);
    if (children.length === 0) return null;
    const target = children[children.length - 1];
    return {
        key: 'fullscreen-btn',
        el: target,
        rect: target.getBoundingClientRect()
    };
};

const getEditorOnlyRightControls = wrapperEl => {
    const sizeRow = wrapperEl.querySelector('[class*="stage-header_stage-size-row_"]');
    if (!sizeRow) return [];
    const children = Array.from(sizeRow.children).filter(isVisibleElement);
    // All visible controls in stage-size-row except the last child (fullscreen button)
    if (children.length <= 1) return [];
    return children.slice(0, children.length - 1);
};

const getSettingsButtonItem = wrapperEl => {
    const btn = wrapperEl.querySelector('[class*="stage-header_settings-button_"]');
    return isVisibleElement(btn) ? {key: 'settings-btn', el: btn, rect: btn.getBoundingClientRect()} : null;
};

const buildGhostNode = (el, dir) => {
    const rect = el.getBoundingClientRect();
    const cs = window.getComputedStyle(el);
    const wrapper = document.createElement('div');
    wrapper.setAttribute('aria-hidden', 'true');
    if (dir) wrapper.setAttribute('dir', dir);
    wrapper.style.position = 'fixed';
    wrapper.style.left = `${rect.left}px`;
    wrapper.style.top = `${rect.top}px`;
    wrapper.style.width = `${rect.width}px`;
    wrapper.style.height = `${rect.height}px`;
    wrapper.style.margin = '0';
    wrapper.style.pointerEvents = 'none';
    wrapper.style.zIndex = '505';
    wrapper.style.transformOrigin = 'center center';

    const clone = el.cloneNode(true);
    if (clone instanceof HTMLElement) {
        clone.style.margin = '0';
        clone.style.width = '100%';
        clone.style.height = '100%';
        clone.style.display = cs.display;
        clone.style.alignItems = cs.alignItems;
        clone.style.backgroundColor = cs.backgroundColor;
        clone.style.borderRadius = cs.borderRadius;
        clone.style.gap = cs.gap;
    }
    wrapper.appendChild(clone);
    document.body.appendChild(wrapper);
    return wrapper;
};

/**
 * Captures geometry and disappearing controls right before React toggles `isFullScreen`.
 *
 * @param {HTMLElement} wrapperEl Root element of StageWrapper
 * @param {boolean} wasFullScreen Previous `isFullScreen` state
 * @returns {object | null}
 */
export const captureFullscreenSnapshot = (wrapperEl, wasFullScreen) => {
    if (
        !wrapperEl ||
        typeof window === 'undefined' ||
        typeof Element.prototype.animate !== 'function' ||
        isUliReducedMotion()
    ) {
        return null;
    }

    const stageEl = wrapperEl.querySelector('[class*="stage_stage_"]');
    const stageVisible = isVisibleElement(stageEl);
    const stageRect = stageVisible ? stageEl.getBoundingClientRect() : null;

    const flipTargets = new Map();
    for (const item of getControlsItems(wrapperEl)) {
        flipTargets.set(item.key, item.rect);
    }
    const fsBtn = getFullscreenButtonItem(wrapperEl);
    if (fsBtn) {
        flipTargets.set(fsBtn.key, fsBtn.rect);
    }
    const settingsBtn = getSettingsButtonItem(wrapperEl);
    if (settingsBtn) {
        flipTargets.set(settingsBtn.key, settingsBtn.rect);
    }

    const csWrapper = window.getComputedStyle(wrapperEl);
    const headerOverlay = wrapperEl.querySelector('[class*="stage-header_stage-header-wrapper-overlay_"]');
    const csHeader = headerOverlay ? window.getComputedStyle(headerOverlay) : null;
    const dir = wrapperEl.getAttribute('dir') || document.documentElement.getAttribute('dir') || 'ltr';

    // Capture elements that will unmount when entering fullscreen (size toggle, collapse pane, debugger, etc.)
    const leavingElements = [];
    if (!wasFullScreen) {
        for (const el of getEditorOnlyRightControls(wrapperEl)) {
            leavingElements.push(el);
        }
    }

    return {
        wasFullScreen,
        dir,
        stageRect,
        flipTargets,
        prevWrapperBg: csWrapper ? csWrapper.backgroundColor : '',
        prevHeaderBg: csHeader ? csHeader.backgroundColor : '',
        prevHeaderRect: headerOverlay ? headerOverlay.getBoundingClientRect() : null,
        leavingGhosts: leavingElements.map(el => buildGhostNode(el, dir))
    };
};

/**
 * Plays FLIP + fade choreography right after React commits the `isFullScreen` change.
 *
 * @param {HTMLElement} wrapperEl Root element of StageWrapper
 * @param {object} snapshot Snapshot returned by `captureFullscreenSnapshot`
 * @param {boolean} isFullScreen New `isFullScreen` state
 * @returns {() => void} Cleanup/cancel function
 */
export const playFullscreenTransition = (wrapperEl, snapshot, isFullScreen) => {
    if (!wrapperEl || !snapshot) {
        return () => {};
    }

    const animations = [];
    const tempNodes = [...(snapshot.leavingGhosts || [])];
    const cleanups = [];
    let observer = null;
    let observerTimer = null;
    let finished = false;

    const finishAll = () => {
        if (finished) return;
        finished = true;
        if (observer) {
            observer.disconnect();
            observer = null;
        }
        if (observerTimer) {
            clearTimeout(observerTimer);
            observerTimer = null;
        }
        for (const anim of animations) {
            try {
                anim.cancel();
            } catch {
                // ignore
            }
        }
        animations.length = 0;
        for (const node of tempNodes) {
            if (node && node.parentNode) {
                node.parentNode.removeChild(node);
            }
        }
        tempNodes.length = 0;
        for (const fn of cleanups) {
            try {
                fn();
            } catch {
                // ignore
            }
        }
        cleanups.length = 0;
    };

    const runAnim = (el, keyframes, options) => {
        if (!el || typeof el.animate !== 'function') return null;
        try {
            const anim = el.animate(keyframes, options);
            animations.push(anim);
            return anim;
        } catch {
            return null;
        }
    };

    const stageEl = wrapperEl.querySelector('[class*="stage_stage_"]');
    const stageOverlaysEl = wrapperEl.querySelector('[class*="stage_stage-overlays_"]');
    const stageHeaderEl = wrapperEl.querySelector('[class*="stage-header_stage-header-wrapper_"]');
    const rightPaneWrapper = wrapperEl.closest('[class*="gui_stage-and-target-wrapper_"]');
    const flexWrapper = wrapperEl.closest('[class*="gui_flex-wrapper_"]');
    const bodyWrapper = wrapperEl.closest('[class*="gui_body-wrapper_"]');

    // When exiting fullscreen, keep the shrinking stage above surrounding editor chrome and menu bar
    if (!isFullScreen) {
        if (stageHeaderEl) {
            const prevHeaderZ = stageHeaderEl.style.zIndex;
            const prevHeaderPos = stageHeaderEl.style.position;
            stageHeaderEl.style.position = prevHeaderPos || 'relative';
            stageHeaderEl.style.zIndex = '2';
            cleanups.push(() => {
                stageHeaderEl.style.zIndex = prevHeaderZ;
                stageHeaderEl.style.position = prevHeaderPos;
            });
        }
        if (rightPaneWrapper) {
            const prevZ = rightPaneWrapper.style.zIndex;
            const prevPos = rightPaneWrapper.style.position;
            rightPaneWrapper.style.position = prevPos || 'relative';
            rightPaneWrapper.style.zIndex = '500';
            cleanups.push(() => {
                rightPaneWrapper.style.zIndex = prevZ;
                rightPaneWrapper.style.position = prevPos;
            });
        }
        if (flexWrapper) {
            const prevFlexOverflow = flexWrapper.style.overflow;
            flexWrapper.style.overflow = 'visible';
            cleanups.push(() => {
                flexWrapper.style.overflow = prevFlexOverflow;
            });
        }
        if (bodyWrapper) {
            const prevOverflow = bodyWrapper.style.overflow;
            bodyWrapper.style.overflow = 'visible';
            cleanups.push(() => {
                bodyWrapper.style.overflow = prevOverflow;
            });
        }

        // Crossfade out the previous fullscreen background & header strip behind the shrinking stage
        if (snapshot.prevWrapperBg && snapshot.prevWrapperBg !== 'rgba(0, 0, 0, 0)') {
            const backdrop = document.createElement('div');
            backdrop.setAttribute('aria-hidden', 'true');
            backdrop.style.position = 'fixed';
            backdrop.style.inset = '0';
            backdrop.style.pointerEvents = 'none';
            backdrop.style.zIndex = '495';
            backdrop.style.backgroundColor = snapshot.prevWrapperBg;

            if (snapshot.prevHeaderRect && snapshot.prevHeaderBg) {
                const strip = document.createElement('div');
                strip.style.position = 'absolute';
                strip.style.top = '0';
                strip.style.left = '0';
                strip.style.right = '0';
                strip.style.height = `${snapshot.prevHeaderRect.height}px`;
                strip.style.backgroundColor = snapshot.prevHeaderBg;
                backdrop.appendChild(strip);
            }

            document.body.appendChild(backdrop);
            tempNodes.push(backdrop);
            runAnim(
                backdrop,
                [
                    {opacity: 1},
                    {opacity: 0}
                ],
                {duration: 280, easing: 'ease-out', fill: 'forwards'}
            );
        }
    } else {
        // Entering fullscreen: smoothly fade in fullscreen background and top overlay bar color
        const targetWrapperBg = window.getComputedStyle(wrapperEl).backgroundColor;
        if (targetWrapperBg && targetWrapperBg !== 'rgba(0, 0, 0, 0)') {
            runAnim(
                wrapperEl,
                [
                    {backgroundColor: 'rgba(0, 0, 0, 0)'},
                    {backgroundColor: targetWrapperBg}
                ],
                {duration: 280, easing: 'ease-out'}
            );
        }

        const headerOverlay = wrapperEl.querySelector('[class*="stage-header_stage-header-wrapper-overlay_"]');
        if (headerOverlay) {
            const targetHeaderBg = window.getComputedStyle(headerOverlay).backgroundColor;
            if (targetHeaderBg && targetHeaderBg !== 'rgba(0, 0, 0, 0)') {
                runAnim(
                    headerOverlay,
                    [
                        {backgroundColor: 'rgba(0, 0, 0, 0)'},
                        {backgroundColor: targetHeaderBg}
                    ],
                    {duration: 260, easing: 'ease-out'}
                );
            }
        }
    }

    // 1. Animate Stage FLIP (smooth grow/shrink + translate from old spot to new spot)
    let primaryAnim = null;
    if (stageEl && isVisibleElement(stageEl)) {
        const afterStageRect = stageEl.getBoundingClientRect();
        if (snapshot.stageRect && afterStageRect.width > 0 && afterStageRect.height > 0) {
            const before = snapshot.stageRect;
            const dx = (before.left + (before.width * 0.5)) - (afterStageRect.left + (afterStageRect.width * 0.5));
            const dy = (before.top + (before.height * 0.5)) - (afterStageRect.top + (afterStageRect.height * 0.5));
            const sx = before.width / afterStageRect.width;
            const sy = before.height / afterStageRect.height;

            const prevStageOrigin = stageEl.style.transformOrigin;
            const prevStageWillChange = stageEl.style.willChange;
            stageEl.style.transformOrigin = 'center center';
            stageEl.style.willChange = 'transform';
            cleanups.push(() => {
                stageEl.style.transformOrigin = prevStageOrigin;
                stageEl.style.willChange = prevStageWillChange;
            });

            const fromTransform =
                `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) ` +
                `scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;

            primaryAnim = runAnim(
                stageEl,
                [
                    {transform: fromTransform},
                    {transform: 'translate3d(0, 0, 0) scale(1, 1)'}
                ],
                {duration: DURATION_MS, easing: EASE_OUT_EXPO}
            );

            if (stageOverlaysEl) {
                const prevOvOrigin = stageOverlaysEl.style.transformOrigin;
                const prevOvWillChange = stageOverlaysEl.style.willChange;
                // Offset origin so overlays remain aligned with stage center
                const ovOriginX = `${(afterStageRect.width * 0.5).toFixed(1)}px`;
                const ovOriginY = `${(afterStageRect.height * 0.5).toFixed(1)}px`;
                stageOverlaysEl.style.transformOrigin = `${ovOriginX} ${ovOriginY}`;
                stageOverlaysEl.style.willChange = 'transform';
                cleanups.push(() => {
                    stageOverlaysEl.style.transformOrigin = prevOvOrigin;
                    stageOverlaysEl.style.willChange = prevOvWillChange;
                });

                const existingOvTransform = stageOverlaysEl.style.transform || '';
                const suffix = existingOvTransform ? ` ${existingOvTransform}` : '';
                runAnim(
                    stageOverlaysEl,
                    [
                        {transform: `${fromTransform}${suffix}`},
                        {transform: `translate3d(0, 0, 0) scale(1, 1)${suffix}`}
                    ],
                    {duration: DURATION_MS, easing: EASE_OUT_EXPO}
                );
            }
        } else {
            // Fallback when coming from a collapsed right pane
            primaryAnim = runAnim(
                stageEl,
                [
                    {opacity: 0, transform: 'scale(0.9)'},
                    {opacity: 1, transform: 'scale(1)'}
                ],
                {duration: DURATION_MS, easing: EASE_OUT_EXPO}
            );
        }
    }

    // 2. Animate persistent controls via FLIP (Green Flag, Stop, Turbo, FPS, Fullscreen button)
    const afterControls = [...getControlsItems(wrapperEl)];
    const fsBtnAfter = getFullscreenButtonItem(wrapperEl);
    if (fsBtnAfter) afterControls.push(fsBtnAfter);
    const settingsBtnAfter = getSettingsButtonItem(wrapperEl);
    if (settingsBtnAfter) afterControls.push(settingsBtnAfter);

    for (const item of afterControls) {
        const beforeRect = snapshot.flipTargets.get(item.key);
        if (beforeRect && item.rect.width > 0 && item.rect.height > 0) {
            const dx = (beforeRect.left + (beforeRect.width * 0.5)) - (item.rect.left + (item.rect.width * 0.5));
            const dy = (beforeRect.top + (beforeRect.height * 0.5)) - (item.rect.top + (item.rect.height * 0.5));
            if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
                const prevWC = item.el.style.willChange;
                item.el.style.willChange = 'transform';
                cleanups.push(() => {
                    item.el.style.willChange = prevWC;
                });
                runAnim(
                    item.el,
                    [
                        {transform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`},
                        {transform: 'translate3d(0, 0, 0)'}
                    ],
                    {duration: DURATION_MS, easing: EASE_OUT_EXPO}
                );
            }
        } else {
            // Newly revealed control (e.g. FramerateIndicator or Turbo label when leaving small stage)
            runAnim(
                item.el,
                [
                    {opacity: 0, transform: 'scale(0.8)'},
                    {opacity: 1, transform: 'scale(1)'}
                ],
                {duration: FADE_IN_DURATION_MS, delay: FADE_IN_DELAY_MS, easing: EASE_OUT_EXPO, fill: 'backwards'}
            );
        }
    }

    // 3. Fade out & shrink ghosts of hidden controls (stage size toggles, collapse pane button, debugger button)
    for (const ghost of snapshot.leavingGhosts || []) {
        runAnim(
            ghost,
            [
                {opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)'},
                {opacity: 0, transform: 'translate3d(0, -6px, 0) scale(0.72)'}
            ],
            {duration: FADE_OUT_DURATION_MS, easing: EASE_IN, fill: 'forwards'}
        );
    }

    // 4. When exiting fullscreen, smoothly reveal editor-only buttons (stage size toggles, collapse pane, debugger)
    if (!isFullScreen) {
        const animatedIn = new WeakSet();
        const animateReveal = el => {
            if (!el || animatedIn.has(el) || !isVisibleElement(el)) return;
            animatedIn.add(el);
            runAnim(
                el,
                [
                    {opacity: 0, transform: 'translate3d(0, -6px, 0) scale(0.74)'},
                    {opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)'}
                ],
                {duration: FADE_IN_DURATION_MS, delay: FADE_IN_DELAY_MS, easing: EASE_OUT_EXPO, fill: 'backwards'}
            );
        };

        for (const el of getEditorOnlyRightControls(wrapperEl)) {
            animateReveal(el);
        }

        // Addons like Debugger re-insert their button asynchronously after SET_FULL_SCREEN;
        // watch stage-size-row briefly so it fades in smoothly as well.
        const sizeRow = wrapperEl.querySelector('[class*="stage-header_stage-size-row_"]');
        if (sizeRow && typeof MutationObserver !== 'undefined') {
            observer = new MutationObserver(() => {
                for (const el of getEditorOnlyRightControls(wrapperEl)) {
                    animateReveal(el);
                }
            });
            observer.observe(sizeRow, {childList: true});
            observerTimer = setTimeout(() => {
                if (observer) {
                    observer.disconnect();
                    observer = null;
                }
            }, 220);
        }
    }

    if (primaryAnim && typeof primaryAnim.finished === 'object') {
        primaryAnim.finished.then(finishAll, finishAll);
    }
    const fallbackTimer = setTimeout(finishAll, DURATION_MS + 60);
    cleanups.push(() => clearTimeout(fallbackTimer));

    return finishAll;
};
