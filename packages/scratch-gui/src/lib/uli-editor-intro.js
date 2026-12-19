import {isUliReducedMotion} from './uli-animations';

const PANEL_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const FLYOUT_BACK_OUT_EASE = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const GRAVITY_DROP_EASE = 'cubic-bezier(0.62, 0.04, 0.96, 0.34)';

const isReducedMotion = isUliReducedMotion;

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

const animateFlyoutBlocksCascade = (animations, rootEl, isRtl) => {
    const flyout = rootEl.querySelector('svg.blocklyFlyout');
    if (!flyout) return;

    const flyoutBg = flyout.querySelector('.blocklyFlyoutBackground');
    if (flyoutBg) {
        animateElement(
            animations,
            flyoutBg,
            [{opacity: 0}, {opacity: 1}],
            {duration: 280, delay: 320, easing: PANEL_EASE}
        );
    }

    const flyoutRect = flyout.getBoundingClientRect();
    if (!flyoutRect || flyoutRect.height <= 0 || flyoutRect.width <= 0) return;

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

    if (!visibleItems.length) return;

    visibleItems.sort((a, b) => a.top - b.top);

    const fromX = isRtl ? 240 : -240;
    const midX = isRtl ? 204 : -204;
    const baseDelay = 380;
    const stepDelay = 100; // 0.1s per visible block row (from блоки.sb3)
    const duration = 500; // 0.5s back out (from блоки.sb3)

    const flyoutAnims = [];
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
            flyoutAnims.push(anim);
        }
    }

    if (flyoutAnims.length) {
        const stopCascadeEarly = () => {
            for (const anim of flyoutAnims) {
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
 * Plays the staged intro choreography when transitioning from the loader to the editor:
 * 1. Top menu bar slides down into place.
 * 2. Blocks palette (toolbox, flyout, tabs, extension button) slides in from the side.
 * 3. Stage header, stage, and sprites/target pane slide in from the opposite side.
 * 4. Individual UI items across all panels drop into their spots with accelerating gravity easing.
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
    const fromSideStartFull = isRtl ? '100%' : '-100%';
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

    // Stage 2 (280ms - 680ms): Blocks palette & left editor chrome slide in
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

    const toolbox = rootEl.querySelector('div.blocklyToolboxDiv');
    animateElement(
        animations,
        toolbox,
        [
            {opacity: 0, transform: `translateX(${fromSideStartFull})`},
            {opacity: 1, transform: 'translateX(0)'}
        ],
        {duration: 380, delay: 320, easing: PANEL_EASE}
    );

    animateFlyoutBlocksCascade(animations, rootEl, isRtl);

    const extButtonContainer = rootEl.querySelector('[class*="gui_extension-button-container_"]');
    animateElement(
        animations,
        extButtonContainer,
        [
            {opacity: 0, transform: `translateX(${fromSideStart})`},
            {opacity: 1, transform: 'translateX(0)'}
        ],
        {duration: 380, delay: 380, easing: PANEL_EASE}
    );

    const blocksInjection = rootEl.querySelector('div.injectionDiv');
    animateElement(
        animations,
        blocksInjection,
        [
            {opacity: 0},
            {opacity: 1}
        ],
        {duration: 380, delay: 400, easing: PANEL_EASE}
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

    const paletteItems = collectUniqueVisibleHtmlElements(rootEl, [
        '[class*="gui_tab-list_"] > *',
        'div.blocklyToolboxDiv .scratchCategoryMenuRow',
        '[class*="gui_extension-button_"]',
        '[class*="gui_watermark_"]',
        '[class*="sound-editor_tool-button_"]',
        '[class*="sound-editor_effect-button_"]',
        '[class*="sound-editor_round-button_"]'
    ]);
    paletteItems.forEach((el, idx) => {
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

    return animations;
};

export const cancelEditorIntro = animations => {
    if (!Array.isArray(animations)) return;
    for (const anim of animations) {
        try {
            anim.cancel();
        } catch {
            // Ignore
        }
    }
};
