// Gradient Maker Addon (ported from PenguinMod)
// Original by: SharkPool
export default async function ({addon}) {
    const customID = 'custom-gradient-btn';
    const styleID = 'uliblock-paint-gradient-maker-style';
    const symbolTag = Symbol('custom-gradient-tag');
    const guiIMGS = {
        select: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20"><rect stroke="#000" fill="#fff" x=".5" y=".5" width="19" height="19" rx="4" stroke-opacity=".15"/><path fill="ACCENT_COLOR" d="M13.35 8.8h-2.4V6.4a1.2 1.2 90 0 0-2.4 0l.043 2.4H6.15a1.2 1.2 90 0 0 0 2.4l2.443-.043L8.55 13.6a1.2 1.2 90 0 0 2.4 0v-2.443l2.4.043a1.2 1.2 90 0 0 0-2.4"/></svg>`,
        add: `<svg viewBox="2 0 20 20" xmlns="http://www.w3.org/2000/svg"><path fill="ACCENT_COLOR" d="M18 10h-4V6a2 2 0 0 0-4 0l.071 4H6a2 2 0 0 0 0 4l4.071-.071L10 18a2 2 0 0 0 4 0v-4.071L18 14a2 2 0 0 0 0-4"></path></svg>`,
        delete: `<svg viewBox="2 0 20 20" xmlns="http://www.w3.org/2000/svg"><path fill="ACCENT_COLOR" d="M 18 10 h -4 H 6 a 2 2 0 0 0 0 4 L 18 14 a 2 2 0 0 0 0 -4"></path></svg>`
    };

    const paperLinkModes = new Set([
        'TEXT',
        'OVAL',
        'RECT',
        'ROUNDED_RECT',
        'TRIANGLE',
        'SUSSY',
        'ARROW'
    ]);

    let paper = typeof window !== 'undefined' && window.paper ? window.paper : null;
    let paperPromise = null;
    let selectedClassName;
    let unselectedClassName;
    let customBtn;
    let observer = null;
    let modalStorage = {};

    function getReduxState () {
        if (addon && addon.tab && addon.tab.redux && addon.tab.redux.state) {
            return addon.tab.redux.state;
        }
        if (typeof window !== 'undefined' && window.ReduxStore) {
            return window.ReduxStore.getState();
        }
        return {};
    }

    function isRuLocale () {
        const state = getReduxState();
        const locale = state && state.locales && state.locales.locale;
        return Boolean(locale && String(locale).toLowerCase().startsWith('ru'));
    }

    function getAccentHex () {
        try {
            const val = getComputedStyle(document.documentElement).getPropertyValue('--looks-secondary').trim();
            if (val) return val;
        } catch (_e) {
            // ignore
        }
        return '#22a630';
    }

    function ensureStyles () {
        if (document.getElementById(styleID)) return;
        const style = document.createElement('style');
        style.id = styleID;
        style.textContent = `
.sp-gm-overlay {
    position: fixed;
    inset: 0;
    z-index: 9999;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--ui-modal-overlay, rgba(0, 0, 0, 0.45));
    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
}
.sp-gm-modal {
    width: 460px;
    max-width: calc(100vw - 24px);
    background: var(--ui-modal-background, #ffffff);
    color: var(--ui-modal-foreground, var(--text-primary, #575e75));
    border: 4px solid var(--ui-white-transparent, rgba(255, 255, 255, 0.25));
    border-radius: 0.5rem;
    box-shadow: 0 8px 28px var(--shadow, rgba(0, 0, 0, 0.35));
    overflow: hidden;
    user-select: none;
}
.sp-gm-header {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.7rem 1rem;
    background: var(--ui-modal-header-background, var(--looks-secondary, #22a630));
    color: var(--ui-modal-header-foreground, #ffffff);
    font-weight: 700;
    font-size: 0.95rem;
}
.sp-gm-body {
    padding: 0.95rem 1rem;
    background: var(--ui-secondary, #eef3f8);
}
.sp-gm-display-wrap {
    width: 100%;
    height: 44px;
    border: 1.5px solid var(--ui-black-transparent, rgba(0, 0, 0, 0.15));
    border-bottom: none;
    border-radius: 0.4rem 0.4rem 0 0;
    overflow: hidden;
    background-image:
        linear-gradient(45deg, rgba(128, 128, 128, 0.22) 25%, transparent 25%),
        linear-gradient(-45deg, rgba(128, 128, 128, 0.22) 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, rgba(128, 128, 128, 0.22) 75%),
        linear-gradient(-45deg, transparent 75%, rgba(128, 128, 128, 0.22) 75%);
    background-size: 12px 12px;
    background-position: 0 0, 0 6px, 6px -6px, -6px 0;
}
.sp-gm-display {
    width: 100%;
    height: 100%;
}
.sp-gm-draggables {
    width: 100%;
    height: 40px;
    position: relative;
    display: flex;
    align-items: center;
    margin-bottom: 0.85rem;
    border: 1.5px solid var(--ui-black-transparent, rgba(0, 0, 0, 0.15));
    border-radius: 0 0 0.4rem 0.4rem;
    background: var(--ui-primary, #e5ebf1);
}
.sp-gm-pointer {
    cursor: grab;
    width: 24px;
    position: absolute;
    top: -6px;
    transform: translateX(-50%);
}
.sp-gm-pointer:active {
    cursor: grabbing;
}
.sp-gm-pointer-box {
    width: 24px;
    height: 24px;
    border-radius: 4px;
    background: var(--ui-white, #ffffff);
    border: 1.5px solid var(--ui-black-transparent, rgba(0, 0, 0, 0.2));
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 1px 4px var(--shadow, rgba(0, 0, 0, 0.2));
}
.sp-gm-pointer-selected .sp-gm-pointer-box {
    border-color: var(--looks-secondary, #22a630);
    box-shadow: 0 0 0 2px var(--looks-transparent, rgba(34, 166, 48, 0.35));
}
.sp-gm-pointer-swatch {
    width: 15px;
    height: 15px;
    border-radius: 3px;
    border: 1px solid rgba(0, 0, 0, 0.2);
}
.sp-gm-opacity-input {
    visibility: hidden;
    background: var(--input-background, #ffffff);
    border: 1.5px solid var(--ui-black-transparent, rgba(0, 0, 0, 0.2));
    color: var(--text-primary, #575e75);
    text-align: center;
    position: absolute;
    pointer-events: auto;
    width: 46px;
    height: 24px;
    padding: 0 2px;
    margin: 0;
    border-radius: 4px;
    left: 25px;
    top: 7px;
    font-size: 0.78rem;
    z-index: 3;
}
.sp-gm-settings {
    border-top: 1px solid var(--ui-black-transparent, rgba(0, 0, 0, 0.15));
    padding-top: 0.75rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 0.45rem;
    font-size: 0.82rem;
    color: var(--text-primary, #575e75);
}
.sp-gm-icon-btn {
    width: 32px;
    height: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
    border: 1.5px solid var(--ui-black-transparent, rgba(0, 0, 0, 0.15));
    border-radius: 0.35rem;
    background: var(--ui-white, #ffffff);
    cursor: pointer;
    transition: transform 0.12s ease, border-color 0.15s ease;
}
.sp-gm-icon-btn:hover {
    transform: scale(1.06);
    border-color: var(--looks-secondary, #22a630);
}
.sp-gm-icon-btn svg {
    width: 18px;
    height: 18px;
}
.sp-gm-select,
.sp-gm-dir-input {
    height: 32px;
    border: 1.5px solid var(--ui-black-transparent, rgba(0, 0, 0, 0.15));
    border-radius: 0.35rem;
    background: var(--input-background, #ffffff);
    color: var(--text-primary, #575e75);
    font-family: inherit;
    font-size: 0.82rem;
    padding: 0 0.45rem;
}
.sp-gm-dir-input {
    width: 56px;
    text-align: center;
}
.sp-gm-buttons {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.9rem;
}
.sp-gm-btn {
    padding: 0.5rem 1.05rem;
    border-radius: 0.35rem;
    font-family: inherit;
    font-size: 0.84rem;
    font-weight: 700;
    cursor: pointer;
    border: 1.5px solid var(--ui-black-transparent, rgba(0, 0, 0, 0.15));
    transition: transform 0.12s ease, background-color 0.15s ease;
}
.sp-gm-btn:hover {
    transform: translateY(-1px);
}
.sp-gm-btn-primary {
    background: var(--looks-secondary, #22a630);
    border-color: var(--looks-secondary, #22a630);
    color: #ffffff;
}
.sp-gm-btn-primary:hover {
    background: var(--looks-secondary-dark, #177421);
    border-color: var(--looks-secondary-dark, #177421);
}
.sp-gm-btn-secondary {
    background: var(--ui-white, #ffffff);
    color: var(--text-primary, #575e75);
}
.sp-gm-btn-secondary:hover {
    border-color: var(--looks-secondary, #22a630);
}
`;
        document.head.appendChild(style);
    }

    function ensurePaper () {
        if (paper) return Promise.resolve(paper);
        if (typeof window !== 'undefined' && window.paper) {
            paper = window.paper;
            return Promise.resolve(paper);
        }
        if (!paperPromise) {
            paperPromise = addon.tab.traps.getPaper()
                .then(p => {
                    paper = p;
                    return p;
                })
                .catch(() => null)
                .finally(() => {
                    if (!paper) paperPromise = null;
                });
        }
        return paperPromise;
    }

    function toHex6 (paperColor) {
        if (!paperColor) return '#000000';
        const css = paperColor.toCSS(true);
        if (/^#[0-9a-f]{6}$/i.test(css)) return css.toLowerCase();
        if (/^#[0-9a-f]{3}$/i.test(css)) {
            return `#${css[1]}${css[1]}${css[2]}${css[2]}${css[3]}${css[3]}`.toLowerCase();
        }
        const r = Math.round((paperColor.red || 0) * 255).toString(16).padStart(2, '0');
        const g = Math.round((paperColor.green || 0) * 255).toString(16).padStart(2, '0');
        const b = Math.round((paperColor.blue || 0) * 255).toString(16).padStart(2, '0');
        return `#${r}${g}${b}`;
    }

    /* Internal Utils */
    function position2Angle (p1, p2) {
        const dx = p1.x - p2.x;
        const dy = p1.y - p2.y;
        const angle = Math.atan2(dy, dx) * (180 / Math.PI);
        return Math.round((angle + 90) * 10) / 10;
    }

    function initGradSelectClasses (gradRow) {
        const classes = {};
        const children = Array.from(gradRow.children);
        for (const child of children) {
            const name = child.classList.toString();
            if (classes[name] === undefined) classes[name] = 1;
            else classes[name] = 0;
        }

        for (const [cls, count] of Object.entries(classes)) {
            if (count) selectedClassName = cls;
            else unselectedClassName = cls;
        }
    }

    function encodeGradHTML (settings) {
        const sortedParts = [...settings.parts].sort((a, b) => a.p - b.p);
        if (sortedParts.length === 0) return 'transparent';
        const dir = Number(settings.dir) || 0;
        let gradString = settings.type === 'Linear' ? `linear-gradient(${dir}deg, ` : 'radial-gradient(';
        for (const part of sortedParts) {
            gradString += `${part.c} ${part.p}%, `;
        }
        return `${gradString.substring(0, gradString.length - 2)})`;
    }

    function genLinearGradPoints (bounds, angleDeg) {
        const center = bounds.center;
        const dir = new paper.Point({angle: angleDeg, length: 1});
        const boundsRect = new paper.Path.Rectangle(bounds);
        const gradLine = new paper.Path.Line({
            from: center.subtract(dir.multiply(10000)),
            to: center.add(dir.multiply(10000))
        });

        const intersections = gradLine.getIntersections(boundsRect);
        gradLine.remove();
        boundsRect.remove();
        if (intersections.length < 2) {
            return {
                origin: center.subtract(dir.multiply(bounds.width / 2)),
                destination: center.add(dir.multiply(bounds.width / 2))
            };
        }
        return {
            origin: intersections[0].point,
            destination: intersections[1].point
        };
    }

    function getSwatches () {
        return document.querySelectorAll(
            'div[class*="color-button_color-button_"] div[class*="color-button_color-button-swatch_"]'
        );
    }

    function setSelected2Grad (settings) {
        if (!paper || !paper.project) return;
        const sortedParts = [...settings.parts].sort((a, b) => a.p - b.p);
        if (sortedParts.length < 2) return;
        const gradStops = sortedParts.map(part => new paper.GradientStop(part.c, part.p / 100));
        const gradient = new paper.Gradient(gradStops, settings.type === 'Radial');
        modalStorage._gradCache = {
            settings: {
                type: settings.type,
                dir: Number(settings.dir) || 0,
                parts: sortedParts.map(p => ({c: p.c, p: p.p}))
            },
            gradient
        };

        paper.project.getSelectedItems().forEach(item => {
            let origin;
            let destination;
            if (settings.type === 'Radial') {
                origin = item.bounds.center;
                destination = item.bounds.center.add([Math.max(1, item.bounds.width / 2), 0]);
            } else {
                const points = genLinearGradPoints(item.bounds, (Number(settings.dir) || 0) - 90);
                origin = points.origin;
                destination = points.destination;
            }

            item[settings.path] = {gradient, origin, destination};
        });

        if (paper.tool && paper.tool.onUpdateImage) {
            paper.tool.onUpdateImage();
        }

        const swatch = getSwatches()[settings.path === 'fillColor' ? 0 : 1];
        if (swatch) swatch.style.background = encodeGradHTML(settings);
    }

    function paperGrad2CSS (paperGrad) {
        const {gradient, origin, destination} = paperGrad;
        if (!gradient || !origin || !destination || !gradient.stops) return null;

        const stops = gradient.stops.map((s, idx) => {
            const offset = typeof s.offset === 'number'
                ? s.offset
                : idx / Math.max(1, gradient.stops.length - 1);
            const alpha = Math.round((s.color.alpha ?? 1) * 255).toString(16).padStart(2, '0');
            return `${toHex6(s.color)}${alpha} ${Math.round(offset * 100)}%`;
        });
        if (gradient.radial) return `radial-gradient(circle, ${stops.join(', ')})`;
        return `linear-gradient(${position2Angle(destination, origin)}deg, ${stops.join(', ')})`;
    }

    function extractGradient (color) {
        if (!color || !color.gradient) return {};
        return {
            gradient: color.gradient,
            origin: color.origin || '',
            destination: color.destination || color.highlight || ''
        };
    }

    function decodeSelectedGrad (item, draggableDiv, settingsDiv) {
        const {gradient, origin, destination} = extractGradient(item[modalStorage.path]);
        if (!gradient || !origin || !destination || !gradient.stops || gradient.stops.length === 0) {
            draggableDiv.append(createDraggable('#22a630ff', 0), createDraggable('#ffffff00', 100));
            return;
        }

        const newStops = gradient.stops.map((s, i) => {
            const alpha = Math.round((s.color.alpha ?? 1) * 255).toString(16).padStart(2, '0');
            const pos = typeof s.offset === 'number'
                ? s.offset * 100
                : (i / Math.max(1, gradient.stops.length - 1)) * 100;
            return createDraggable(toHex6(s.color) + alpha, pos);
        });
        draggableDiv.append(...newStops);

        const angle = position2Angle(destination, origin);
        settingsDiv.querySelector('select').value = gradient.radial ? 'Radial' : 'Linear';
        settingsDiv.querySelector('input').value = angle;
        modalStorage.type = gradient.radial ? 'Radial' : 'Linear';
        modalStorage.dir = angle;
    }

    function decodeFromCache (settings, draggableDiv, settingsDiv) {
        const newStops = settings.parts.map((s, i) => {
            const pos = Number.isNaN(Number(s.p))
                ? (i / Math.max(1, settings.parts.length - 1)) * 100
                : s.p;
            return createDraggable(s.c, pos);
        });
        draggableDiv.append(...newStops);

        settingsDiv.querySelector('select').value = settings.type;
        settingsDiv.querySelector('input').value = settings.dir;
        modalStorage.type = settings.type;
        modalStorage.dir = settings.dir;
    }

    function handleFillEvent (paint) {
        if (!modalStorage._gradCache || !paper) return;

        if (paint.fillMode) paint.fillMode.gradientType = 'HORIZONTAL';
        if (paint.color && paint.color.fillColor) paint.color.fillColor.gradientType = 'HORIZONTAL';
        if (paint.color && paint.color.strokeColor) paint.color.strokeColor.gradientType = 'HORIZONTAL';

        const tool = paper.tool;
        const swatchIdx = tool && tool.fillProperty === 'stroke' ? 1 : 0;
        const swatch = getSwatches()[swatchIdx];
        if (swatch) {
            queueMicrotask(() => {
                if (!modalStorage._gradCache) return;
                swatch.style.background = encodeGradHTML(modalStorage._gradCache.settings);
            });
        }

        if (!tool || typeof tool._getFillItem !== 'function') return;

        const item = tool._getFillItem();
        if (!item) return;

        const bounds = item.bounds;
        let origin;
        let destination;
        if (modalStorage.type === 'Radial') {
            origin = new paper.Point(tool._point.x, tool._point.y);
            destination = origin.add([Math.max(1, Math.max(bounds.width, bounds.height) / 2), 0]);
        } else {
            const points = genLinearGradPoints(bounds, (Number(modalStorage.dir) || 0) - 90);
            origin = points.origin;
            destination = points.destination;
        }

        const path = tool.fillProperty === 'fill' ? 'fillColor' : 'strokeColor';
        item[path] = {
            gradient: modalStorage._gradCache.gradient,
            origin,
            destination
        };
    }

    function handleShapeModeEvent (type) {
        if (!paper || (!modalStorage._gradCache && type !== 'TEXT')) return;

        const swatch = getSwatches()[0];
        if (swatch && modalStorage._gradCache) {
            queueMicrotask(() => {
                if (!modalStorage._gradCache) return;
                swatch.style.background = encodeGradHTML(modalStorage._gradCache.settings);
            });
        }

        const tool = paper.tool;
        if (!tool || typeof tool._onMouseDrag !== 'function') return;
        if (tool[symbolTag]) return;

        const funcName = type === 'TEXT' ? 'onKeyDown' : 'onMouseDrag';
        const ogOnFunc = tool[funcName];
        if (typeof ogOnFunc !== 'function') return;

        tool[symbolTag] = true;
        tool[funcName] = function (...args) {
            ogOnFunc.call(this, ...args);

            if (!modalStorage._gradCache) {
                if (type === 'TEXT' && tool.element) {
                    tool.element.style.background = '';
                    tool.element.style.backgroundClip = '';
                    tool.element.style.color = '';
                }
                return;
            }

            let item;
            switch (type) {
            case 'RECT':
            case 'ROUNDED_RECT':
                item = this.rect;
                break;
            case 'OVAL':
                item = this.oval;
                break;
            case 'TEXT':
                item = this.textBox;
                break;
            case 'TRIANGLE':
            case 'ARROW':
                item = this.tri;
                break;
            case 'SUSSY':
                item = this.sussy;
                break;
            default:
                return;
            }
            if (!item) return;
            const bounds = item.bounds;
            let origin;
            let destination;
            if (modalStorage.type === 'Radial') {
                origin = item.bounds.center;
                destination = item.bounds.center.add([Math.max(1, item.bounds.width / 2), 0]);
            } else {
                const points = genLinearGradPoints(bounds, (Number(modalStorage.dir) || 0) - 90);
                origin = points.origin;
                destination = points.destination;
            }

            item.fillColor = {
                gradient: modalStorage._gradCache.gradient,
                origin,
                destination
            };

            if (type === 'TEXT' && tool.element) {
                tool.element.style.background = encodeGradHTML(modalStorage._gradCache.settings);
                tool.element.style.backgroundClip = 'text';
                tool.element.style.color = 'transparent';
            }
        };
    }

    /* GUI Utils */
    function getButtonURI (name, dontCompile) {
        const themeHex = getAccentHex();
        const guiSVG = guiIMGS[name].replace(/ACCENT_COLOR/g, themeHex);
        if (dontCompile) return guiSVG;
        return `data:image/svg+xml;base64,${btoa(guiSVG)}`;
    }

    function showSelectedGrad (item) {
        const [fillSwatch, outlineSwatch] = getSwatches();
        const outCSSGrad = paperGrad2CSS(extractGradient(item.strokeColor));
        if (outlineSwatch) {
            if (outCSSGrad) {
                outlineSwatch.style.background = outCSSGrad;
            } else if (item.strokeColor && item.strokeWidth !== 0) {
                outlineSwatch.style.background = item.strokeColor.toCSS(false);
            } else {
                outlineSwatch.style.background = '';
            }
        }

        const fillGrad = extractGradient(item.fillColor);
        const fillCSSGrad = paperGrad2CSS(fillGrad);
        modalStorage._gradCache = undefined;
        if (fillSwatch) {
            if (fillCSSGrad) {
                fillSwatch.style.background = fillCSSGrad;

                const {gradient, destination, origin} = fillGrad;
                modalStorage._gradCache = {
                    gradient,
                    settings: {
                        type: gradient.radial ? 'Radial' : 'Linear',
                        dir: position2Angle(destination, origin),
                        parts: gradient.stops.map((s, idx) => {
                            const alpha = Math.round((s.color.alpha ?? 1) * 255).toString(16).padStart(2, '0');
                            const pos = typeof s.offset === 'number'
                                ? s.offset * 100
                                : (idx / Math.max(1, gradient.stops.length - 1)) * 100;
                            return {c: toHex6(s.color) + alpha, p: pos};
                        })
                    }
                };
            } else if (item.fillColor) {
                fillSwatch.style.background = item.fillColor.toCSS(false);
            } else {
                fillSwatch.style.background = '';
            }
        }
    }

    function selectPointerEl (draggable, part) {
        if (modalStorage.selectedPointer && modalStorage.selectedPointer.el) {
            modalStorage.selectedPointer.el.classList.remove('sp-gm-pointer-selected');
        }
        draggable.classList.add('sp-gm-pointer-selected');
        modalStorage.selectedPointer = {el: draggable, part};
    }

    function createDraggable (optC, optP) {
        const rngPos = optP ?? Math.floor(Math.random() * 100);
        const rawHex = optC ?? `#${Math.floor(Math.random() * Math.pow(2, 24)).toString(16).padStart(6, '0')}`;
        const rngHex = rawHex.length === 7 ? `${rawHex}ff` : rawHex;
        const opacity = rngHex.length === 9 ? parseInt(rngHex.slice(7, 9), 16) / 255 : 1;

        const part = {c: rngHex, p: rngPos};
        modalStorage.parts.push(part);

        const draggable = document.createElement('div');
        draggable.className = 'sp-gm-pointer';
        draggable.style.left = `${rngPos}%`;

        const nub = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        nub.setAttribute('width', '14');
        nub.setAttribute('height', '7');
        nub.style.display = 'block';
        nub.style.margin = '0 auto';

        const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        polygon.setAttribute('points', '0,7 7,0 14,7');
        polygon.setAttribute('fill', 'var(--ui-white, #ffffff)');
        polygon.setAttribute('stroke', 'var(--ui-black-transparent, rgba(0,0,0,0.2))');
        nub.appendChild(polygon);

        const colorBox = document.createElement('div');
        colorBox.className = 'sp-gm-pointer-box';

        const colorContainer = document.createElement('div');
        colorContainer.className = 'sp-gm-pointer-swatch';
        colorContainer.style.background = rngHex.slice(0, 7);
        colorContainer.style.opacity = String(opacity);

        const colorInput = document.createElement('input');
        colorInput.setAttribute('type', 'color');
        colorInput.value = /^#[0-9a-f]{6}/i.test(rngHex) ? rngHex.slice(0, 7) : '#000000';
        colorInput.style.opacity = '0';
        colorInput.style.position = 'absolute';
        colorInput.style.pointerEvents = 'none';

        const opacityInput = document.createElement('input');
        opacityInput.setAttribute('type', 'number');
        opacityInput.setAttribute('min', '0');
        opacityInput.setAttribute('max', '100');
        opacityInput.className = 'sp-gm-opacity-input';
        opacityInput.value = String(Math.round(opacity * 100));
        opacityInput.title = isRuLocale() ? 'Непрозрачность (%)' : 'Opacity (%)';

        colorContainer.addEventListener('click', e => {
            selectPointerEl(draggable, part);
            opacityInput.style.visibility = 'visible';
            colorInput.click();
            e.stopPropagation();
        });
        draggable.addEventListener('mouseleave', e => {
            opacityInput.style.visibility = 'hidden';
            e.stopPropagation();
        });

        colorInput.addEventListener('input', e => {
            const alpha = part.c.length === 9 ? part.c.slice(7, 9) : 'ff';
            part.c = `${e.target.value}${alpha}`;
            colorContainer.style.background = e.target.value;
            updateDisplay();
        });

        opacityInput.addEventListener('click', e => {
            opacityInput.focus();
            e.stopPropagation();
        });
        opacityInput.addEventListener('input', e => {
            const newOpacity = Math.min(100, Math.max(0, Number(e.target.value) || 0));
            e.target.value = String(newOpacity);
            colorContainer.style.opacity = String(newOpacity / 100);

            const alpha = Math.round(newOpacity * 2.55).toString(16).padStart(2, '0');
            part.c = part.c.substring(0, 7) + alpha;
            updateDisplay();
        });

        draggable.addEventListener('mousedown', e => {
            if (e.target === opacityInput) return;
            e.preventDefault();
            selectPointerEl(draggable, part);

            const container = draggable.parentElement;
            const containerRect = container.getBoundingClientRect();

            const onMouseMove = moveEvent => {
                const x = moveEvent.clientX - containerRect.left;
                const percent = Math.min(100, Math.max(0, (x / Math.max(1, container.offsetWidth)) * 100));
                draggable.style.left = `${percent}%`;
                part.p = percent;
                updateDisplay();
            };

            const onMouseUp = () => {
                document.removeEventListener('mousemove', onMouseMove);
                document.removeEventListener('mouseup', onMouseUp);
            };

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        });

        colorBox.append(colorContainer, colorInput, opacityInput);
        draggable.append(nub, colorBox);
        selectPointerEl(draggable, part);
        return draggable;
    }

    function genSettingsTable (div) {
        const isRu = isRuLocale();

        const createBtn = document.createElement('button');
        createBtn.type = 'button';
        createBtn.className = 'sp-gm-icon-btn';
        createBtn.title = isRu ? 'Добавить цвет' : 'Add color stop';
        createBtn.innerHTML = getButtonURI('add', true);
        createBtn.addEventListener('click', e => {
            const draggableSpace = modalStorage.modal.querySelector('.sp-gm-draggables');
            draggableSpace.appendChild(createDraggable());
            updateDisplay();
            e.stopPropagation();
        });

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'sp-gm-icon-btn';
        deleteBtn.title = isRu ? 'Удалить выбранный цвет' : 'Remove selected stop';
        deleteBtn.innerHTML = getButtonURI('delete', true);
        deleteBtn.addEventListener('click', e => {
            const selected = modalStorage.selectedPointer;
            if (selected && modalStorage.parts.length > 2) {
                const idx = modalStorage.parts.indexOf(selected.part);
                if (idx !== -1) {
                    modalStorage.parts.splice(idx, 1);
                }
                selected.el.remove();
                delete modalStorage.selectedPointer;
                updateDisplay();
            }
            e.stopPropagation();
        });

        const title1 = document.createElement('span');
        title1.textContent = isRu ? 'Тип:' : 'Gradient Type:';

        const select = document.createElement('select');
        select.className = 'sp-gm-select';

        const option1 = document.createElement('option');
        const option2 = document.createElement('option');
        option1.text = isRu ? 'Линейный' : 'Linear';
        option1.value = 'Linear';
        option2.text = isRu ? 'Радиальный' : 'Radial';
        option2.value = 'Radial';
        select.append(option1, option2);
        select.addEventListener('change', e => {
            modalStorage.type = e.target.value;
            updateDisplay();
            e.stopPropagation();
        });

        const title2 = document.createElement('span');
        title2.textContent = isRu ? 'Угол:' : 'Direction:';

        const dirBtn = document.createElement('input');
        dirBtn.className = 'sp-gm-dir-input';
        dirBtn.setAttribute('type', 'number');
        dirBtn.setAttribute('max', '360');
        dirBtn.setAttribute('min', '0');
        dirBtn.setAttribute('value', '90');
        dirBtn.addEventListener('input', e => {
            modalStorage.dir = Number(e.target.value) || 0;
            updateDisplay();
            e.stopPropagation();
        });

        div.append(createBtn, deleteBtn, title1, select, title2, dirBtn);
    }

    function genButtonTable (div) {
        const isRu = isRuLocale();

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.id = 'cancel';
        cancelBtn.className = 'sp-gm-btn sp-gm-btn-secondary';
        cancelBtn.textContent = isRu ? 'Отмена' : 'Cancel';

        const enterBtn = document.createElement('button');
        enterBtn.type = 'button';
        enterBtn.id = 'enter';
        enterBtn.className = 'sp-gm-btn sp-gm-btn-primary';
        enterBtn.textContent = isRu ? 'Применить' : 'Okay';

        div.append(cancelBtn, enterBtn);
    }

    function updateDisplay () {
        const display = modalStorage.modal && modalStorage.modal.querySelector('.sp-gm-display');
        if (display) {
            display.style.background = encodeGradHTML(modalStorage);
        }
    }

    /* Main GUI */
    async function openGradientMaker () {
        await ensurePaper();
        if (!paper) return;

        ensureStyles();
        const existingOverlay = document.querySelector('.sp-gm-overlay');
        if (existingOverlay) existingOverlay.remove();

        const isRu = isRuLocale();
        const paint = getReduxState().scratchPaint || {};
        const oldCache = modalStorage._gradCache;
        modalStorage = {
            parts: [],
            type: 'Linear',
            dir: 90,
            selectedPointer: undefined,
            modal: undefined,
            path: paint.modals && paint.modals.fillColor ? 'fillColor' : 'strokeColor'
        };

        const container = document.createElement('div');
        container.className = 'sp-gm-overlay';

        const modal = document.createElement('div');
        modal.className = 'sp-gm-modal';
        modalStorage.modal = modal;

        const header = document.createElement('div');
        header.className = 'sp-gm-header';
        header.textContent = isRu ? 'Редактор градиента' : 'Gradient Maker';

        const body = document.createElement('div');
        body.className = 'sp-gm-body';

        const displayWrap = document.createElement('div');
        displayWrap.className = 'sp-gm-display-wrap';
        const display = document.createElement('div');
        display.className = 'sp-gm-display';
        displayWrap.appendChild(display);

        const draggables = document.createElement('div');
        draggables.className = 'sp-gm-draggables';

        const settings = document.createElement('div');
        settings.className = 'sp-gm-settings';
        genSettingsTable(settings);

        const buttons = document.createElement('div');
        buttons.className = 'sp-gm-buttons';
        genButtonTable(buttons);

        const closeOverlay = () => {
            window.removeEventListener('keydown', onEsc, true);
            container.remove();
        };

        const onEsc = e => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                closeOverlay();
            }
        };
        window.addEventListener('keydown', onEsc, true);

        buttons.addEventListener('click', e => {
            if (e.target.id === 'enter') {
                setSelected2Grad(modalStorage);
                closeOverlay();
            } else if (e.target.id === 'cancel') {
                closeOverlay();
            }
            e.stopPropagation();
        });

        body.append(displayWrap, draggables, settings, buttons);
        modal.append(header, body);
        container.appendChild(modal);
        document.body.appendChild(container);

        if (paint.selectedItems && paint.selectedItems.length) {
            decodeSelectedGrad(paint.selectedItems[0], draggables, settings);
        } else if (oldCache) {
            decodeFromCache(oldCache.settings, draggables, settings);
        } else {
            draggables.append(createDraggable('#22a630ff', 0), createDraggable('#0fbd8cff', 100));
        }
        updateDisplay();

        container.addEventListener('click', e => {
            if (e.target === container) {
                closeOverlay();
            }
            e.stopPropagation();
        });
    }

    function attachCustomGradientButton () {
        const gradRow = document.querySelector('div[class*="color-picker_gradient-picker-row_"]');
        if (!gradRow) return false;
        if (gradRow.lastElementChild && gradRow.lastElementChild.id === customID) return true;

        const children = Array.from(gradRow.children);
        if (!children.length) return false;
        if (!selectedClassName || !unselectedClassName) initGradSelectClasses(gradRow);

        customBtn = children[0].cloneNode(true);
        customBtn.src = getButtonURI('select');
        customBtn.id = customID;
        customBtn.title = isRuLocale() ? 'Кастомный градиент' : 'Custom Gradient';
        if (unselectedClassName) {
            customBtn.setAttribute('class', unselectedClassName);
        }
        gradRow.appendChild(customBtn);

        if (!gradRow.dataset.spGradientListener) {
            gradRow.dataset.spGradientListener = '1';
            gradRow.addEventListener('click', e => {
                if (e.target === customBtn) {
                    for (const child of Array.from(gradRow.children)) {
                        if (unselectedClassName) child.setAttribute('class', unselectedClassName);
                    }
                    if (selectedClassName) customBtn.setAttribute('class', selectedClassName);
                    openGradientMaker();
                } else if (e.target.nodeName === 'IMG' && customBtn) {
                    modalStorage._gradCache = undefined;
                    if (unselectedClassName) customBtn.setAttribute('class', unselectedClassName);
                }
            });
        }
        return true;
    }

    function startListenerWorker () {
        let lastMode;
        let lastSelected;
        let lastModals;

        const handleStateUpdate = () => {
            const paint = getReduxState().scratchPaint;
            if (!paint || paint.format === undefined || paint.format === null) return;

            if (!paper) ensurePaper();

            const {mode, selectedItems, modals} = paint;

            if (paint.format.startsWith('BITMAP')) {
                if (customBtn) {
                    customBtn.remove();
                    customBtn = undefined;
                }
                return;
            }

            if (mode === 'FILL') handleFillEvent(paint);
            else if (paperLinkModes.has(mode)) handleShapeModeEvent(mode);

            const idChain = (selectedItems || []).map(e => e.id).join('.');
            const modalChain = `${Boolean(modals && modals.fillColor)}${Boolean(modals && modals.strokeColor)}`;
            if (mode === lastMode && idChain === lastSelected && modalChain === lastModals) return;
            lastMode = mode;
            lastSelected = idChain;
            lastModals = modalChain;

            if (selectedItems && selectedItems.length) {
                showSelectedGrad(selectedItems[0]);
            } else if (mode === 'SELECT' || mode === 'RESHAPE') {
                modalStorage._gradCache = undefined;
            }

            if (!modals || (!modals.strokeColor && !modals.fillColor)) {
                if (observer) {
                    observer.disconnect();
                    observer = null;
                }
                return;
            }

            if (attachCustomGradientButton()) return;
            if (observer) return;

            observer = new MutationObserver(() => {
                if (attachCustomGradientButton() && observer) {
                    observer.disconnect();
                    observer = null;
                }
            });
            observer.observe(document.body, {childList: true, subtree: true});
        };

        if (typeof window !== 'undefined' && window.ReduxStore && typeof window.ReduxStore.subscribe === 'function') {
            window.ReduxStore.subscribe(handleStateUpdate);
        } else if (addon && addon.tab && addon.tab.redux) {
            addon.tab.redux.initialize();
            addon.tab.redux.addEventListener('statechanged', handleStateUpdate);
        }
    }

    if (typeof scaffolding === 'undefined') {
        startListenerWorker();
    }
}
