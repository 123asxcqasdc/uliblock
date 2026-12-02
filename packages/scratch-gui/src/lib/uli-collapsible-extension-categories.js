const STORAGE_KEY = 'uli:collapsedExtensionSections';
const STYLE_EL_ID = 'uli-collapsible-extension-categories-style';
const SECTION_HEIGHT = 36;
const DEFAULT_MARGIN = 12;

export const CORE_CATEGORY_IDS = new Set([
    'motion',
    'looks',
    'sound',
    'event',
    'control',
    'sensing',
    'operators',
    'data',
    'procedures'
]);

const sectionMetaByXml = new WeakMap();
let collapsedSectionKeys = null;

const loadCollapsedKeys = () => {
    if (collapsedSectionKeys) return collapsedSectionKeys;
    collapsedSectionKeys = new Set();
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            const raw = window.localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    for (const key of parsed) {
                        if (typeof key === 'string' && key) {
                            collapsedSectionKeys.add(key);
                        }
                    }
                }
            }
        }
    } catch {
        // Ignore storage errors
    }
    return collapsedSectionKeys;
};

const saveCollapsedKeys = () => {
    try {
        if (typeof window !== 'undefined' && window.localStorage && collapsedSectionKeys) {
            const list = Array.from(collapsedSectionKeys).slice(-500);
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        }
    } catch {
        // Ignore storage errors
    }
};

const isRuLocale = () => {
    try {
        const lang = (
            (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) ||
            (typeof navigator !== 'undefined' && navigator.language) ||
            ''
        ).toLowerCase();
        return lang.startsWith('ru');
    } catch {
        return false;
    }
};

const ensureStylesInjected = () => {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(STYLE_EL_ID)) return;

    const style = document.createElement('style');
    style.id = STYLE_EL_ID;
    style.textContent = `
.uli-collapsible-section-label {
  cursor: pointer;
}
.uli-collapsible-section-bg {
  fill: rgba(128, 128, 128, 0.11);
  stroke: rgba(128, 128, 128, 0.24);
  stroke-width: 1px;
  opacity: 1 !important;
  transition: fill 0.14s ease, stroke 0.14s ease;
}
.uli-collapsible-section-label:hover .uli-collapsible-section-bg {
  fill: rgba(128, 128, 128, 0.20);
  stroke: rgba(128, 128, 128, 0.38);
}
.uli-collapsible-section-label.uli-section-collapsed .uli-collapsible-section-bg {
  fill: rgba(128, 128, 128, 0.08);
  stroke: rgba(128, 128, 128, 0.28);
}
.uli-collapsible-section-label.uli-section-collapsed:hover .uli-collapsible-section-bg {
  fill: rgba(128, 128, 128, 0.18);
  stroke: rgba(128, 128, 128, 0.42);
}
.uli-collapsible-section-text {
  font-size: 11.5pt;
  font-weight: 700;
  pointer-events: none;
}
.uli-collapsible-chevron {
  opacity: 0.85;
  pointer-events: none;
}
.uli-collapsible-section-badge-bg {
  fill: rgba(128, 128, 128, 0.16);
  pointer-events: none;
}
.uli-collapsible-section-badge-text {
  font-size: 11px;
  font-weight: 700;
  opacity: 0.82;
  pointer-events: none;
}
`;
    document.head.appendChild(style);
};

const getTagName = node => (node && node.tagName ? node.tagName.toUpperCase() : '');

const getAttr = (node, name) => (node && typeof node.getAttribute === 'function' ? node.getAttribute(name) : null);

/**
 * Expand dynamic toolbox category callbacks (e.g. 'VARIABLE', 'PROCEDURE') and filter
 * collapsed extension subsections while annotating collapsible section labels.
 *
 * @param {Array.<Element|string>} xmlList - Raw toolbox XML list.
 * @param {?object} targetWorkspace - Target Blockly workspace for dynamic category callbacks.
 * @param {Set.<string>} collapsedSet - Set of collapsed section keys.
 * @returns {{fullXmlList: Array.<Element>, filteredXmlList: Array.<Element>, metaEntries: Array.<{xml: Element, meta: object}>}}
 */
export const processFlyoutXmlList = (xmlList, targetWorkspace, collapsedSet) => {
    const fullXmlList = [];
    if (Array.isArray(xmlList)) {
        for (let i = 0; i < xmlList.length; i++) {
            const item = xmlList[i];
            if (typeof item === 'string') {
                if (targetWorkspace && typeof targetWorkspace.getToolboxCategoryCallback === 'function') {
                    const fnToApply = targetWorkspace.getToolboxCategoryCallback(item);
                    if (typeof fnToApply === 'function') {
                        const dynamicList = fnToApply(targetWorkspace);
                        if (Array.isArray(dynamicList)) {
                            for (const dynItem of dynamicList) {
                                if (dynItem && dynItem.tagName) {
                                    fullXmlList.push(dynItem);
                                }
                            }
                        }
                    }
                }
            } else if (item && item.tagName) {
                fullXmlList.push(item);
            }
        }
    }

    const filteredXmlList = [];
    const metaEntries = [];
    const labelCountsByCategory = new Map();
    const categorySectionKeys = new Map();

    let currentCategoryId = '__default__';
    let skipUntilIndex = -1;

    for (let i = 0; i < fullXmlList.length; i++) {
        if (i <= skipUntilIndex) {
            continue;
        }

        const xml = fullXmlList[i];
        const tagName = getTagName(xml);

        if (tagName === 'LABEL') {
            const isCategoryLabel = getAttr(xml, 'category-label') === 'true';
            const showStatusButton = getAttr(xml, 'showStatusButton') === 'true';

            if (isCategoryLabel) {
                currentCategoryId = getAttr(xml, 'id') || '__default__';
                filteredXmlList.push(xml);
                continue;
            }

            if (!showStatusButton && !CORE_CATEGORY_IDS.has(currentCategoryId)) {
                let itemCount = 0;
                let sectionEnd = fullXmlList.length;
                for (let j = i + 1; j < fullXmlList.length; j++) {
                    const nextTag = getTagName(fullXmlList[j]);
                    if (nextTag === 'LABEL') {
                        sectionEnd = j;
                        break;
                    }
                    if (nextTag === 'BLOCK' || nextTag === 'BUTTON') {
                        itemCount++;
                    }
                }

                if (itemCount > 0) {
                    const rawText = getAttr(xml, 'text') || '';
                    let counts = labelCountsByCategory.get(currentCategoryId);
                    if (!counts) {
                        counts = new Map();
                        labelCountsByCategory.set(currentCategoryId, counts);
                    }
                    const occurrence = counts.get(rawText) || 0;
                    counts.set(rawText, occurrence + 1);

                    const key = `${currentCategoryId}::${occurrence}::${rawText}`;
                    let keysInCategory = categorySectionKeys.get(currentCategoryId);
                    if (!keysInCategory) {
                        keysInCategory = [];
                        categorySectionKeys.set(currentCategoryId, keysInCategory);
                    }
                    keysInCategory.push(key);

                    const collapsed = Boolean(collapsedSet && collapsedSet.has(key));
                    const meta = {
                        key,
                        categoryId: currentCategoryId,
                        text: rawText,
                        itemCount,
                        collapsed,
                        categoryKeys: keysInCategory
                    };
                    metaEntries.push({xml, meta});
                    filteredXmlList.push(xml);

                    if (collapsed) {
                        skipUntilIndex = sectionEnd - 1;
                    }
                    continue;
                }
            }
        }

        filteredXmlList.push(xml);
    }

    return {fullXmlList, filteredXmlList, metaEntries};
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const toggleSection = (flyout, button, meta, shiftKey) => {
    if (!flyout || !flyout._uliFullXmlList) return;

    const collapsedSet = loadCollapsedKeys();
    const shouldCollapse = !meta.collapsed;

    if (shiftKey && Array.isArray(meta.categoryKeys) && meta.categoryKeys.length > 0) {
        for (const key of meta.categoryKeys) {
            if (shouldCollapse) {
                collapsedSet.add(key);
            } else {
                collapsedSet.delete(key);
            }
        }
    } else if (shouldCollapse) {
        collapsedSet.add(meta.key);
    } else {
        collapsedSet.delete(meta.key);
    }
    saveCollapsedKeys();

    const prevScrollPos = typeof flyout.getScrollPos === 'function' ? flyout.getScrollPos() : 0;
    const prevButtonPos = button && typeof button.getPosition === 'function' ? button.getPosition() : null;
    const screenOffsetY = prevButtonPos ? (prevButtonPos.y - prevScrollPos) : 0;

    flyout.scrollTarget = null;
    flyout.show(flyout._uliFullXmlList.slice());

    if (typeof flyout.setScrollPos === 'function') {
        const updatedButton = Array.isArray(flyout.buttons_) ?
            flyout.buttons_.find(b => b && b._uliSectionMeta && b._uliSectionMeta.key === meta.key) :
            null;

        let nextScrollPos = prevScrollPos;
        if (updatedButton && typeof updatedButton.getPosition === 'function' && prevButtonPos) {
            nextScrollPos = updatedButton.getPosition().y - screenOffsetY;
        }

        const metrics = typeof flyout.getMetrics_ === 'function' ? flyout.getMetrics_() : null;
        const scale = (flyout.workspace_ && flyout.workspace_.scale) || 1;
        if (metrics && Number.isFinite(metrics.contentHeight) && Number.isFinite(metrics.viewHeight)) {
            const maxScroll = Math.max(0, (metrics.contentHeight - metrics.viewHeight) / scale);
            nextScrollPos = clamp(nextScrollPos, 0, maxScroll);
        } else {
            nextScrollPos = Math.max(0, nextScrollPos);
        }
        flyout.setScrollPos(nextScrollPos);
    }
};

export const installUliCollapsibleExtensionCategories = ScratchBlocks => {
    if (!ScratchBlocks || ScratchBlocks._uliCollapsibleExtensionCategoriesInstalled) return;
    ScratchBlocks._uliCollapsibleExtensionCategoriesInstalled = true;

    ensureStylesInjected();
    loadCollapsedKeys();

    const FlyoutProto = ScratchBlocks.Flyout && ScratchBlocks.Flyout.prototype;
    const FlyoutButtonProto = ScratchBlocks.FlyoutButton && ScratchBlocks.FlyoutButton.prototype;
    if (!FlyoutProto || !FlyoutButtonProto) return;

    const origShow = FlyoutProto.show;
    FlyoutProto.show = function (xmlList) {
        const collapsedSet = loadCollapsedKeys();
        const {
            fullXmlList,
            filteredXmlList,
            metaEntries
        } = processFlyoutXmlList(xmlList, this.workspace_ && this.workspace_.targetWorkspace, collapsedSet);

        this._uliFullXmlList = fullXmlList;
        for (const entry of metaEntries) {
            sectionMetaByXml.set(entry.xml, entry.meta);
        }

        return origShow.call(this, filteredXmlList);
    };

    const origInit = FlyoutButtonProto.init;
    FlyoutButtonProto.init = function (workspace, targetWorkspace, xml, isLabel) {
        origInit.call(this, workspace, targetWorkspace, xml, isLabel);
        this._uliXml = xml || null;
        this._uliSectionMeta = xml ? (sectionMetaByXml.get(xml) || null) : null;
    };

    const origCreateDom = FlyoutButtonProto.createDom;
    FlyoutButtonProto.createDom = function () {
        const meta = this._uliSectionMeta;
        if (!meta || !this.isLabel_) {
            return origCreateDom.call(this);
        }

        const utils = ScratchBlocks.utils;
        const isRtl = Boolean(this.workspace_ && this.workspace_.RTL);
        const flyout = this.targetWorkspace_ && typeof this.targetWorkspace_.getFlyout === 'function' ?
            this.targetWorkspace_.getFlyout() :
            null;
        const scale = (this.workspace_ && this.workspace_.scale) || 1;
        const margin = flyout && Number.isFinite(flyout.MARGIN) ? flyout.MARGIN : DEFAULT_MARGIN;
        const flyoutInnerWidth = flyout && typeof flyout.getWidth === 'function' ?
            Math.max(180, (flyout.getWidth() / scale) - (2 * margin)) :
            226;

        this.height = SECTION_HEIGHT;

        const stateClass = meta.collapsed ? 'uli-section-collapsed' : 'uli-section-expanded';
        let cssClass = `blocklyFlyoutLabel uli-collapsible-section-label ${stateClass}`;
        if (this.cssClass_) {
            cssClass += ` ${this.cssClass_}`;
        }

        this.svgGroup_ = utils.createSvgElement('g', {
            class: cssClass
        }, this.workspace_.getCanvas());

        const tooltipEl = utils.createSvgElement('title', {}, this.svgGroup_);
        const ru = isRuLocale();
        if (ru) {
            tooltipEl.textContent = meta.collapsed ?
                'Нажмите, чтобы развернуть категорию (Shift+клик — все категории)' :
                'Нажмите, чтобы свернуть категорию (Shift+клик — все категории)';
        } else {
            tooltipEl.textContent = meta.collapsed ?
                'Click to expand section (Shift+click for all)' :
                'Click to collapse section (Shift+click for all)';
        }

        const bgRect = utils.createSvgElement('rect', {
            class: 'blocklyFlyoutLabelBackground uli-collapsible-section-bg',
            rx: 8,
            ry: 8
        }, this.svgGroup_);

        const svgText = utils.createSvgElement('text', {
            class: 'blocklyFlyoutLabelText uli-collapsible-section-text',
            x: 0,
            y: 0
        }, this.svgGroup_);
        svgText.textContent = utils.replaceMessageReferences(this.text_);

        let textWidth = 0;
        try {
            if (ScratchBlocks.Field && typeof ScratchBlocks.Field.getCachedWidth === 'function') {
                textWidth = ScratchBlocks.Field.getCachedWidth(svgText);
            }
        } catch {
            textWidth = 0;
        }
        if (!Number.isFinite(textWidth) || textWidth <= 0) {
            textWidth = svgText.getComputedTextLength ?
                svgText.getComputedTextLength() :
                (String(svgText.textContent || '').length * 8);
        }

        const countText = String(meta.itemCount);
        const badgeWidth = Math.max(22, (countText.length * 7) + 12);
        const minRequiredWidth = textWidth + badgeWidth + 44;
        this.width = Math.max(flyoutInnerWidth, minRequiredWidth);

        bgRect.setAttribute('width', this.width);
        bgRect.setAttribute('height', this.height);

        const midY = this.height / 2;
        const chevronX = isRtl ? (this.width - 15) : 15;
        let chevronAngle = 0;
        if (meta.collapsed) {
            chevronAngle = isRtl ? 90 : -90;
        }
        utils.createSvgElement('path', {
            class: 'blocklyFlyoutLabelText uli-collapsible-chevron',
            d: 'M -4,-2.5 L 0,2.5 L 4,-2.5 Z',
            transform: `translate(${chevronX},${midY}) rotate(${chevronAngle})`
        }, this.svgGroup_);

        svgText.setAttribute('text-anchor', isRtl ? 'end' : 'start');
        svgText.setAttribute('dominant-baseline', 'central');
        svgText.setAttribute('x', isRtl ? (this.width - 27) : 27);
        svgText.setAttribute('y', midY);

        const badgeHeight = 20;
        const badgeX = isRtl ? 8 : (this.width - badgeWidth - 8);
        const badgeY = (this.height - badgeHeight) / 2;
        utils.createSvgElement('rect', {
            class: 'uli-collapsible-section-badge-bg',
            x: badgeX,
            y: badgeY,
            width: badgeWidth,
            height: badgeHeight,
            rx: 10,
            ry: 10
        }, this.svgGroup_);

        const badgeText = utils.createSvgElement('text', {
            class: 'blocklyFlyoutLabelText uli-collapsible-section-badge-text',
            x: badgeX + (badgeWidth / 2),
            y: midY,
            'text-anchor': 'middle',
            'dominant-baseline': 'central'
        }, this.svgGroup_);
        badgeText.textContent = countText;

        this.callback_ = () => {
            const targetFlyout = this.targetWorkspace_ && typeof this.targetWorkspace_.getFlyout === 'function' ?
                this.targetWorkspace_.getFlyout() :
                null;
            toggleSection(targetFlyout, this, meta, Boolean(this._uliLastShiftKey));
        };

        this.onMouseUpWrapper_ = ScratchBlocks.bindEventWithChecks_(
            this.svgGroup_,
            'mouseup',
            this,
            this.onMouseUp_
        );
        return this.svgGroup_;
    };

    const origOnMouseUp = FlyoutButtonProto.onMouseUp_;
    FlyoutButtonProto.onMouseUp_ = function (e) {
        if (this._uliSectionMeta) {
            if (e && typeof e.button === 'number' && e.button !== 0) {
                return;
            }
            this._uliLastShiftKey = Boolean(e && e.shiftKey);
        }
        return origOnMouseUp.call(this, e);
    };
};
