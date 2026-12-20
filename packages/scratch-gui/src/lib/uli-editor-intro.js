import {isUliReducedMotion} from './uli-animations';

const PANEL_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const FLYOUT_BACK_OUT_EASE = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const GRAVITY_DROP_EASE = 'cubic-bezier(0.62, 0.04, 0.96, 0.34)';

const INTRO_FLYOUT_BASE_DELAY_MS = 380;
const INTRO_REPLAY_WINDOW_MS = 1800;
const DEFAULT_QUIET_MS = 200;
const STAGE_FALLBACK_QUIET_MS = 550;
const DEFAULT_MAX_WAIT_MS = 10000;

const isReducedMotion = isUliReducedMotion;

const nowMs = () => (
    typeof performance !== 'undefined' && typeof performance.now === 'function' ?
        performance.now() :
        Date.now()
);

const paletteState = {
    blocksMounted: false,
    localePending: false,
    toolboxPending: false,
    lastActivityAt: 0,
    activeIntroStartedAt: 0,
    activeIntroRoot: null,
    activeAllAnims: null,
    activeBlocksIntroStartedAt: 0,
    activeBlocksIntroRoot: null,
    activeBlocksIntroIsRtl: false,
    activeBlocksFlyoutBaseDelay: INTRO_FLYOUT_BASE_DELAY_MS,
    activeFlyoutAnims: [],
    activeBlocksAllAnims: null,
    listeners: new Set()
};

const notifyPaletteListeners = () => {
    for (const listener of Array.from(paletteState.listeners)) {
        try {
            listener();
        } catch {
            // Ignore listener errors
        }
    }
};

const animateElement = (animations, el, keyframes, options) => {
    if (!el || typeof el.animate !== 'function') return null;
    if (!(el instanceof Element)) return null;
    try {
        const anim = el.animate(keyframes, {
            fill: 'backwards',
            ...options
        });
        animations.push(anim);
        return anim;
    } catch {
        // Ignore animation failures on detached/unsupported elements
        return null;
    }
};

const animateFlyoutBlocksCascade = (
    animations,
    rootEl,
    isRtl,
    {
        baseDelay = INTRO_FLYOUT_BASE_DELAY_MS,
        animateBg = true
    } = {}
) => {
    const flyoutAnims = [];
    const flyout = rootEl.querySelector('svg.blocklyFlyout');
    if (!flyout) return flyoutAnims;

    if (animateBg) {
        const flyoutBg = flyout.querySelector('.blocklyFlyoutBackground');
        if (flyoutBg) {
            const bgAnim = animateElement(
                animations,
                flyoutBg,
                [{opacity: 0}, {opacity: 1}],
                {duration: 280, delay: Math.max(0, baseDelay - 60), easing: PANEL_EASE}
            );
            if (bgAnim) {
                flyoutAnims.push(bgAnim);
            }
        }
    }

    const flyoutRect = flyout.getBoundingClientRect();
    if (!flyoutRect || flyoutRect.height <= 0 || flyoutRect.width <= 0) return flyoutAnims;

    const candidates = flyout.querySelectorAll(
        'g.blocklyBlockCanvas > g.blocklyDraggable, ' +
        'g.blocklyBlockCanvas > g.blocklyFlyoutCheckbox, ' +
        'g.blocklyWorkspace > g.blocklyFlyoutLabel, ' +
        'g.blocklyWorkspace > g.blocklyFlyoutButton'
    );

    const visibleItems = [];
    const seen = new Set();
    for (const node of candidates) {
        if (!(node instanceof Element) || seen.has(node)) continue;
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = node.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        // Only animate items currently inside the visible screen viewport of the flyout;
        // everything off-screen below/above stays immediately rendered at its final position.
        if (rect.bottom <= flyoutRect.top || rect.top >= flyoutRect.bottom) continue;
        seen.add(node);
        visibleItems.push({node, top: rect.top});
    }

    if (!visibleItems.length) return flyoutAnims;

    visibleItems.sort((a, b) => a.top - b.top);

    const fromX = isRtl ? 240 : -240;
    const midX = isRtl ? 204 : -204;
    const stepDelay = 100; // 0.1s per visible block row (from блоки.sb3)
    const duration = 500; // 0.5s back out (from блоки.sb3)

    const blockAnims = [];
    let rowIndex = -1;
    let lastRowTop = -Infinity;

    for (const item of visibleItems) {
        if (item.top - lastRowTop > 18) {
            rowIndex++;
            lastRowTop = item.top;
        }
        const anim = animateElement(
            animations,
            item.node,
            [
                {translate: `${fromX}px 0px`, opacity: 0},
                {translate: `${midX}px 0px`, opacity: 1, offset: 0.14},
                {translate: '0px 0px', opacity: 1}
            ],
            {
                duration,
                delay: baseDelay + rowIndex * stepDelay,
                easing: FLYOUT_BACK_OUT_EASE
            }
        );
        if (anim) {
            blockAnims.push(anim);
            flyoutAnims.push(anim);
        }
    }

    if (blockAnims.length) {
        const stopCascadeEarly = () => {
            for (const anim of blockAnims) {
                try {
                    anim.cancel();
                } catch {
                    // Ignore
                }
            }
            flyout.removeEventListener('pointerdown', stopCascadeEarly, true);
            flyout.removeEventListener('wheel', stopCascadeEarly, true);
        };
        flyout.addEventListener('pointerdown', stopCascadeEarly, {capture: true, once: true});
        flyout.addEventListener('wheel', stopCascadeEarly, {capture: true, once: true, passive: true});
    }

    return flyoutAnims;
};

const replayFlyoutCascadeIfIntroActive = () => {
    if (isReducedMotion() || typeof Element.prototype.animate !== 'function') return;
    const rootEl = paletteState.activeBlocksIntroRoot;
    if (!rootEl || !rootEl.isConnected) return;

    const elapsed = nowMs() - paletteState.activeBlocksIntroStartedAt;
    if (paletteState.activeBlocksIntroStartedAt <= 0 || elapsed > INTRO_REPLAY_WINDOW_MS) return;

    for (const anim of paletteState.activeFlyoutAnims) {
        try {
            anim.cancel();
        } catch {
            // Ignore
        }
    }
    paletteState.activeFlyoutAnims = [];

    const baseDelay = Number.isFinite(paletteState.activeBlocksFlyoutBaseDelay) ?
        paletteState.activeBlocksFlyoutBaseDelay :
        INTRO_FLYOUT_BASE_DELAY_MS;
    const nextBaseDelay = Math.max(20, baseDelay - elapsed);
    const targetList = Array.isArray(paletteState.activeBlocksAllAnims) ? paletteState.activeBlocksAllAnims : [];
    const newFlyoutAnims = animateFlyoutBlocksCascade(
        targetList,
        rootEl,
        paletteState.activeBlocksIntroIsRtl,
        {
            baseDelay: nextBaseDelay,
            animateBg: elapsed < 320
        }
    );
    paletteState.activeFlyoutAnims = newFlyoutAnims;
};

export const markPaletteMounted = mounted => {
    paletteState.blocksMounted = Boolean(mounted);
    if (!mounted) {
        paletteState.localePending = false;
        paletteState.toolboxPending = false;
    }
    paletteState.lastActivityAt = nowMs();
    notifyPaletteListeners();
};

export const markPaletteLocalePending = pending => {
    paletteState.localePending = Boolean(pending);
    paletteState.lastActivityAt = nowMs();
    notifyPaletteListeners();
};

export const markPaletteToolboxPending = pending => {
    paletteState.toolboxPending = Boolean(pending);
    paletteState.lastActivityAt = nowMs();
    notifyPaletteListeners();
};

export const markPaletteActivity = ({toolboxUpdated = false} = {}) => {
    paletteState.lastActivityAt = nowMs();
    if (toolboxUpdated) {
        replayFlyoutCascadeIfIntroActive();
    }
    notifyPaletteListeners();
};

const isPaletteDomAndVmReady = (rootEl, vm) => {
    if (!rootEl || !rootEl.isConnected) return {ready: false, quietMs: DEFAULT_QUIET_MS};
    if (!paletteState.blocksMounted) return {ready: false, quietMs: DEFAULT_QUIET_MS};
    if (paletteState.localePending || paletteState.toolboxPending) {
        return {ready: false, quietMs: DEFAULT_QUIET_MS};
    }

    const toolbox = rootEl.querySelector('div.blocklyToolboxDiv');
    const flyout = rootEl.querySelector('svg.blocklyFlyout');
    if (!toolbox || !flyout) return {ready: false, quietMs: DEFAULT_QUIET_MS};

    const flyoutRect = flyout.getBoundingClientRect();
    if (!flyoutRect || flyoutRect.width <= 0 || flyoutRect.height <= 0) {
        return {ready: false, quietMs: DEFAULT_QUIET_MS};
    }

    const hasFlyoutItems = Boolean(flyout.querySelector(
        'g.blocklyBlockCanvas > g.blocklyDraggable, ' +
        'g.blocklyBlockCanvas > g.blocklyFlyoutCheckbox, ' +
        'g.blocklyWorkspace > g.blocklyFlyoutLabel, ' +
        'g.blocklyWorkspace > g.blocklyFlyoutButton'
    ));
    if (!hasFlyoutItems) {
        return {ready: false, quietMs: DEFAULT_QUIET_MS};
    }

    let requiredQuietMs = DEFAULT_QUIET_MS;
    if (vm && vm.runtime) {
        const hasSprites = Array.isArray(vm.runtime.targets) &&
            vm.runtime.targets.some(t => t && !t.isStage);
        const editingTarget = vm.editingTarget;
        if (editingTarget && !editingTarget.isStage) {
            if (!toolbox.querySelector('.scratchCategoryId-motion')) {
                return {ready: false, quietMs: DEFAULT_QUIET_MS};
            }
        } else if (editingTarget && editingTarget.isStage && hasSprites) {
            // Give slow devices extra quiet time if editingTarget hasn't finished switching to a sprite yet
            requiredQuietMs = STAGE_FALLBACK_QUIET_MS;
        }
    }

    return {ready: true, quietMs: requiredQuietMs};
};

/**
 * Waits until the blocks palette (ScratchBlocks chunk, locale, toolbox XML, custom extensions,
 * and flyout DOM) is mounted and settled before starting the reveal / intro cascade.
 *
 * @param {HTMLElement} rootEl Root element of GUIComponent
 * @param {object} [options] Options
 * @param {object} [options.vm] Scratch VM instance
 * @param {number} [options.quietMs=200] Quiet window after last palette mutation
 * @param {number} [options.maxWaitMs=3500] Hard upper bound so the UI can never stay hidden
 * @param {Function} onReady Callback invoked once ready (always asynchronously)
 * @returns {Function} Cancel function
 */
export const whenEditorPaletteReady = (
    rootEl,
    {
        vm = null,
        quietMs = DEFAULT_QUIET_MS,
        maxWaitMs = DEFAULT_MAX_WAIT_MS
    } = {},
    onReady
) => {
    let cancelled = false;
    let quietTimer = null;
    let maxWaitTimer = null;
    let readyRaf = null;
    let readyRaf2 = null;

    const cancelReadyFrames = () => {
        if (readyRaf !== null) {
            cancelAnimationFrame(readyRaf);
            readyRaf = null;
        }
        if (readyRaf2 !== null) {
            cancelAnimationFrame(readyRaf2);
            readyRaf2 = null;
        }
    };

    const cleanup = () => {
        paletteState.listeners.delete(scheduleCheck);
        if (quietTimer !== null) {
            clearTimeout(quietTimer);
            quietTimer = null;
        }
        if (maxWaitTimer !== null) {
            clearTimeout(maxWaitTimer);
            maxWaitTimer = null;
        }
        cancelReadyFrames();
    };

    const finish = () => {
        if (cancelled) return;
        cancelled = true;
        cleanup();
        if (typeof onReady === 'function') {
            onReady();
        }
    };

    if (!rootEl || isReducedMotion()) {
        readyRaf = requestAnimationFrame(finish);
        return () => {
            cancelled = true;
            cleanup();
        };
    }

    const scheduleReadyFrames = () => {
        if (readyRaf !== null || readyRaf2 !== null) return;
        readyRaf = requestAnimationFrame(() => {
            readyRaf = null;
            if (cancelled) return;
            const status = isPaletteDomAndVmReady(rootEl, vm);
            if (!status.ready || (nowMs() - paletteState.lastActivityAt) < Math.max(quietMs, status.quietMs)) {
                evaluate();
                return;
            }
            readyRaf2 = requestAnimationFrame(() => {
                readyRaf2 = null;
                if (cancelled) return;
                const status2 = isPaletteDomAndVmReady(rootEl, vm);
                if (!status2.ready || (nowMs() - paletteState.lastActivityAt) < Math.max(quietMs, status2.quietMs)) {
                    evaluate();
                    return;
                }
                finish();
            });
        });
    };

    const evaluate = () => {
        if (cancelled) return;
        if (quietTimer !== null) {
            clearTimeout(quietTimer);
            quietTimer = null;
        }

        const status = isPaletteDomAndVmReady(rootEl, vm);
        if (!status.ready) {
            cancelReadyFrames();
            return;
        }

        const neededQuiet = Math.max(quietMs, status.quietMs);
        const elapsed = nowMs() - paletteState.lastActivityAt;
        if (elapsed >= neededQuiet) {
            scheduleReadyFrames();
        } else {
            cancelReadyFrames();
            quietTimer = setTimeout(evaluate, Math.max(16, Math.ceil(neededQuiet - elapsed + 16)));
        }
    };

    function scheduleCheck () {
        if (cancelled) return;
        evaluate();
    }

    paletteState.listeners.add(scheduleCheck);
    maxWaitTimer = setTimeout(finish, maxWaitMs);
    evaluate();

    return () => {
        cancelled = true;
        cleanup();
    };
};

const collectUniqueVisibleHtmlElements = (rootEl, selectors) => {
    const seen = new Set();
    const result = [];
    for (const selector of selectors) {
        let nodes;
        try {
            nodes = rootEl.querySelectorAll(selector);
        } catch {
            continue;
        }
        for (const node of nodes) {
            if (!(node instanceof HTMLElement)) continue;
            if (seen.has(node)) continue;
            const style = window.getComputedStyle(node);
            if (style.display === 'none' || style.visibility === 'hidden') continue;
            const rect = node.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            seen.add(node);
            result.push(node);
        }
    }
    return result;
};

/**
 * Plays the staged intro choreography for the editor chrome and stage/sprite panels
 * immediately on startup without waiting for blocks/extensions to finish mounting:
 * 1. Top menu bar slides down into place.
 * 2. Tab list (and non-block editors like Costumes/Sounds when active) slide in.
 * 3. Stage header, stage, sprites/target pane, and backpack slide in from the opposite side.
 * 4. Individual UI items across these panels drop into their spots with accelerating gravity easing.
 *
 * The blocks palette itself is animated separately by `playBlocksIntro` once blocks are ready.
 *
 * @param {HTMLElement} rootEl Root element of GUIComponent
 * @param {object} [options] Options
 * @param {boolean} [options.isRtl=false] Whether RTL layout is active
 * @returns {Animation[]} Running Web Animations API instances
 */
export const playEditorIntro = (rootEl, {isRtl = false} = {}) => {
    if (!rootEl || isReducedMotion() || typeof Element.prototype.animate !== 'function') {
        return [];
    }

    const animations = [];
    const fromSideStart = isRtl ? '56px' : '-56px';
    const fromSideEnd = isRtl ? '-60px' : '60px';

    // Stage 1 (80ms): Top Menu Bar slides in from top
    const menuBar = rootEl.querySelector('[class*="gui_menu-bar-position_"]');
    animateElement(
        animations,
        menuBar,
        [
            {opacity: 0, transform: 'translateY(-100%)'},
            {opacity: 1, transform: 'translateY(0)'}
        ],
        {duration: 360, delay: 80, easing: PANEL_EASE}
    );

    // Stage 2 (280ms): Tab list & non-block editors slide in
    const tabList = rootEl.querySelector('[class*="gui_tab-list_"]');
    animateElement(
        animations,
        tabList,
        [
            {opacity: 0, transform: `translateX(${fromSideStart})`},
            {opacity: 1, transform: 'translateX(0)'}
        ],
        {duration: 350, delay: 280, easing: PANEL_EASE}
    );

    // Fallback if user starts on Costumes or Sounds tab
    const nonBlockEditor = rootEl.querySelector(
        '[class*="sound-editor_editor-container_"], [class*="paint-editor_editor-container_"]'
    );
    animateElement(
        animations,
        nonBlockEditor,
        [
            {opacity: 0, transform: `translateX(${fromSideStart})`},
            {opacity: 1, transform: 'translateX(0)'}
        ],
        {duration: 380, delay: 340, easing: PANEL_EASE}
    );

    // Stage 3 (520ms - 940ms): Stage menu, stage canvas, and sprites pane slide in
    const stageMenu = rootEl.querySelector('[class*="stage-header_stage-menu-wrapper_"]');
    animateElement(
        animations,
        stageMenu,
        [
            {opacity: 0, transform: `translateX(${fromSideEnd})`},
            {opacity: 1, transform: 'translateX(0)'}
        ],
        {duration: 360, delay: 520, easing: PANEL_EASE}
    );

    const stageCanvas = rootEl.querySelector('[class*="stage_stage-wrapper_"]');
    animateElement(
        animations,
        stageCanvas,
        [
            {opacity: 0, transform: `translateX(${fromSideEnd})`},
            {opacity: 1, transform: 'translateX(0)'}
        ],
        {duration: 400, delay: 580, easing: PANEL_EASE}
    );

    const targetWrapper = rootEl.querySelector('[class*="gui_target-wrapper_"]');
    animateElement(
        animations,
        targetWrapper,
        [
            {opacity: 0, transform: `translateX(${fromSideEnd})`},
            {opacity: 1, transform: 'translateX(0)'}
        ],
        {duration: 400, delay: 640, easing: PANEL_EASE}
    );

    const backpack = rootEl.querySelector('[class*="backpack_backpack-container_"]');
    animateElement(
        animations,
        backpack,
        [
            {opacity: 0, transform: 'translateY(100%)'},
            {opacity: 1, transform: 'translateY(0)'}
        ],
        {duration: 340, delay: 680, easing: PANEL_EASE}
    );

    // Stage 4 (820ms+): UI elements drop into place with accelerating gravity easing
    const dropKeyframes = [
        {opacity: 0, transform: 'translateY(-34px) scale(0.96)'},
        {opacity: 1, transform: 'translateY(0) scale(1)'}
    ];

    const topBarItems = collectUniqueVisibleHtmlElements(rootEl, [
        '[class*="menu-bar_main-menu_"] > *',
        '[class*="menu-bar_account-info-group_"] > *',
        '[class*="menu-bar_menu-bar_"] > [class*="menu-bar_menu-bar-item_"]'
    ]);
    topBarItems.forEach((el, idx) => {
        animateElement(animations, el, dropKeyframes, {
            duration: 290,
            delay: 820 + Math.min(idx, 12) * 22,
            easing: GRAVITY_DROP_EASE
        });
    });

    const chromeAndTabItems = collectUniqueVisibleHtmlElements(rootEl, [
        '[class*="gui_tab-list_"] > *',
        '[class*="sound-editor_tool-button_"]',
        '[class*="sound-editor_effect-button_"]',
        '[class*="sound-editor_round-button_"]'
    ]);
    chromeAndTabItems.forEach((el, idx) => {
        animateElement(animations, el, dropKeyframes, {
            duration: 300,
            delay: 890 + Math.min(idx, 16) * 20,
            easing: GRAVITY_DROP_EASE
        });
    });

    const stageAndSpriteItems = collectUniqueVisibleHtmlElements(rootEl, [
        '[class*="controls_controls-container_"] > *',
        '[class*="stage-header_stage-size-row_"] > *',
        '[class*="sprite-info_row_"]',
        '[class*="sprite-selector_sprite-wrapper_"]',
        '[class*="stage-selector_stage-selector_"]',
        '[class*="action-menu_menu-container_"]',
        '[class*="backpack_backpack-header_"]'
    ]);
    stageAndSpriteItems.forEach((el, idx) => {
        animateElement(animations, el, dropKeyframes, {
            duration: 310,
            delay: 960 + Math.min(idx, 18) * 22,
            easing: GRAVITY_DROP_EASE
        });
    });

    paletteState.activeIntroStartedAt = nowMs();
    paletteState.activeIntroRoot = rootEl;
    paletteState.activeAllAnims = animations;

    return animations;
};

/**
 * Plays the intro choreography ONLY for the blocks palette (toolbox, flyout blocks cascade,
 * extension button, workspace injection, category items, and watermark) once blocks are ready.
 *
 * @param {HTMLElement} rootEl Root element of GUIComponent
 * @param {object} [options] Options
 * @param {boolean} [options.isRtl=false] Whether RTL layout is active
 * @returns {Animation[]} Running Web Animations API instances
 */
export const playBlocksIntro = (rootEl, {isRtl = false} = {}) => {
    if (!rootEl || isReducedMotion() || typeof Element.prototype.animate !== 'function') {
        return [];
    }

    const animations = [];
    const fromSideStart = isRtl ? '56px' : '-56px';
    const fromSideStartFull = isRtl ? '100%' : '-100%';

    const introElapsed = paletteState.activeIntroStartedAt > 0 ?
        Math.max(0, nowMs() - paletteState.activeIntroStartedAt) :
        0;
    const toolboxDelay = Math.max(0, 320 - introElapsed);
    const flyoutBaseDelay = Math.max(60, INTRO_FLYOUT_BASE_DELAY_MS - introElapsed);
    const extBtnDelay = Math.max(60, 380 - introElapsed);
    const injectionDelay = Math.max(80, 400 - introElapsed);
    const itemsBaseDelay = Math.max(440, 890 - introElapsed);

    const toolbox = rootEl.querySelector('div.blocklyToolboxDiv');
    animateElement(
        animations,
        toolbox,
        [
            {opacity: 0, transform: `translateX(${fromSideStartFull})`},
            {opacity: 1, transform: 'translateX(0)'}
        ],
        {duration: 380, delay: toolboxDelay, easing: PANEL_EASE}
    );

    const flyoutAnims = animateFlyoutBlocksCascade(animations, rootEl, isRtl, {
        baseDelay: flyoutBaseDelay,
        animateBg: true
    });

    const extButtonContainer = rootEl.querySelector('[class*="gui_extension-button-container_"]');
    animateElement(
        animations,
        extButtonContainer,
        [
            {opacity: 0, transform: `translateX(${fromSideStart})`},
            {opacity: 1, transform: 'translateX(0)'}
        ],
        {duration: 380, delay: extBtnDelay, easing: PANEL_EASE}
    );

    const blocksInjection = rootEl.querySelector('div.injectionDiv');
    animateElement(
        animations,
        blocksInjection,
        [
            {opacity: 0},
            {opacity: 1}
        ],
        {duration: 380, delay: injectionDelay, easing: PANEL_EASE}
    );

    const dropKeyframes = [
        {opacity: 0, transform: 'translateY(-34px) scale(0.96)'},
        {opacity: 1, transform: 'translateY(0) scale(1)'}
    ];
    const paletteItems = collectUniqueVisibleHtmlElements(rootEl, [
        'div.blocklyToolboxDiv .scratchCategoryMenuRow',
        '[class*="gui_extension-button_"]',
        '[class*="gui_watermark_"]'
    ]);
    paletteItems.forEach((el, idx) => {
        animateElement(animations, el, dropKeyframes, {
            duration: 300,
            delay: itemsBaseDelay + Math.min(idx, 16) * 20,
            easing: GRAVITY_DROP_EASE
        });
    });

    paletteState.activeBlocksIntroStartedAt = nowMs();
    paletteState.activeBlocksIntroRoot = rootEl;
    paletteState.activeBlocksIntroIsRtl = Boolean(isRtl);
    paletteState.activeBlocksFlyoutBaseDelay = flyoutBaseDelay;
    paletteState.activeFlyoutAnims = flyoutAnims;
    paletteState.activeBlocksAllAnims = animations;

    return animations;
};

export const cancelBlocksIntro = animations => {
    paletteState.activeBlocksIntroStartedAt = 0;
    paletteState.activeBlocksIntroRoot = null;
    paletteState.activeFlyoutAnims = [];
    paletteState.activeBlocksAllAnims = null;

    if (!Array.isArray(animations)) return;
    for (const anim of animations) {
        try {
            anim.cancel();
        } catch {
            // Ignore
        }
    }
};

export const cancelEditorIntro = animations => {
    paletteState.activeIntroStartedAt = 0;
    paletteState.activeIntroRoot = null;
    paletteState.activeAllAnims = null;

    if (!Array.isArray(animations)) return;
    for (const anim of animations) {
        try {
            anim.cancel();
        } catch {
            // Ignore
        }
    }
};
