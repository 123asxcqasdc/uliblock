const fs = require('fs');
const path = require('path');

const ULIBLOCK_GREEN = '#22a630';
const ULIBLOCK_GREEN_DARK = '#177421';

const walkFiles = (dir, out = []) => {
    if (!fs.existsSync(dir)) return out;
    const entries = fs.readdirSync(dir, {withFileTypes: true});
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            walkFiles(fullPath, out);
        } else {
            out.push(fullPath);
        }
    }
    return out;
};

const replaceAndWrite = (filePath, replacer) => {
    if (!fs.existsSync(filePath)) return false;
    const before = fs.readFileSync(filePath, 'utf8');
    const after = replacer(before);
    if (after !== before) {
        fs.writeFileSync(filePath, after, 'utf8');
        return true;
    }
    return false;
};

const findScratchPaintDirs = (rootDir) => {
    const candidates = new Set();
    const directPaths = [
        path.join(rootDir, 'node_modules', 'scratch-paint'),
        path.join(rootDir, 'packages', 'scratch-gui', 'node_modules', 'scratch-paint')
    ];
    for (const p of directPaths) {
        if (fs.existsSync(path.join(p, 'src'))) {
            candidates.add(fs.realpathSync(p));
        }
    }
    try {
        const resolved = require.resolve('scratch-paint/package.json', {
            paths: [rootDir, path.join(rootDir, 'packages', 'scratch-gui')]
        });
        const pkgDir = path.dirname(resolved);
        if (fs.existsSync(path.join(pkgDir, 'src'))) {
            candidates.add(fs.realpathSync(pkgDir));
        }
    } catch (_e) {
        // scratch-paint might not be installed yet
    }
    return Array.from(candidates);
};

const patchScratchPaintDir = (paintDir) => {
    const srcDir = path.join(paintDir, 'src');
    if (!fs.existsSync(srcDir)) return 0;

    let changedCount = 0;

    // 1. Patch src/css/colors.css to follow UliBlock theme CSS variables (defaulting to UliBlock green)
    if (replaceAndWrite(path.join(srcDir, 'css', 'colors.css'), css => {
        let next = css
            .replace(
                /\$motion-primary:\s*hsla\(\s*194\s*,\s*100%\s*,\s*50%\s*\)\s*;/gi,
                `$motion-primary: var(--paint-looks-secondary, ${ULIBLOCK_GREEN});`
            )
            .replace(
                /\$motion-tertiary:\s*#007da3\s*;/gi,
                `$motion-tertiary: var(--looks-secondary-dark, ${ULIBLOCK_GREEN_DARK});`
            )
            .replace(
                /\$motion-transparent:\s*hsla\(\s*194\s*,\s*100%\s*,\s*50%\s*,\s*0\.35\s*\)\s*;/gi,
                '$motion-transparent: var(--paint-looks-transparent, rgba(34, 166, 48, 0.35));'
            );
        if (!next.includes('$input-background:')) {
            next += '\n$input-background: var(--paint-input-background, #ffffff);';
        }
        if (!next.includes('$popover-background:')) {
            next += '\n$popover-background: var(--paint-popover-background, #ffffff);';
        }
        return next;
    })) {
        changedCount++;
    }

    // 2. Patch color-picker CSS: use theme variables instead of hardcoded white/#ddd/#575E75/[theme="dark"]
    if (replaceAndWrite(path.join(srcDir, 'components', 'color-picker', 'color-picker.css'), css => {
        let next = css
            .replace(/#00c3ff/gi, `var(--paint-looks-secondary, ${ULIBLOCK_GREEN})`)
            .replace(/hsla\(\s*194\s*,\s*100%\s*,\s*50%\s*,\s*0\.2\s*\)/gi, 'var(--looks-light-transparent, rgba(34, 166, 48, 0.2))')
            .replace(/background:\s*white;/g, 'background: $popover-background;')
            .replace(/fill:\s*white;/g, 'fill: $popover-background;')
            .replace(/border:\s*1px solid #ddd;/g, 'border: 1px solid $form-border;')
            .replace(/stroke:\s*#ddd;/g, 'stroke: $form-border;')
            .replace(/color:\s*#575E75;/gi, 'color: $text-primary;')
            .replace(/\[theme="dark"\] \.row-header\s*\{[^}]*\}/g, '[data-paint-theme="dark"] .row-header {\n    color: $text-primary;\n}')
            .replace(/border-top:\s*1px solid #ddd;/g, 'border-top: 1px solid $form-border;')
            .replace(/\[theme="dark"\] \.divider\s*\{[^}]*\}/g, '[data-paint-theme="dark"] .divider {\n    border-color: $form-border;\n}')
            .replace(/\[theme="dark"\] \.swatch\s*\{[^}]*\}/g, '[data-paint-theme="dark"] .swatch {\n    border-color: $form-border;\n}');

        if (!next.includes('/* uliblock-color-picker-theme */')) {
            next += `
/* uliblock-color-picker-theme */
.swatch {
    background-color: $input-background;
}
.picker-row + .swatch-row > .swatches:last-child .swatch-icon {
    filter: var(--paint-filter-icon-gray, none);
}
.picker-row .picker-color {
    height: 2rem;
    padding: 2px;
    border: 1px solid $form-border;
    background-color: $input-background;
}
[dir="ltr"] .picker-row .picker-color {
    border-top-left-radius: 1rem;
    border-bottom-left-radius: 1rem;
    border-right: none;
}
[dir="rtl"] .picker-row .picker-color {
    border-top-right-radius: 1rem;
    border-bottom-right-radius: 1rem;
    border-left: none;
}
.picker-row .picker-color::-webkit-color-swatch-wrapper {
    padding: 0;
}
.picker-row .picker-color::-webkit-color-swatch {
    border: none;
    border-radius: inherit;
}
`;
        }
        return next;
    })) {
        changedCount++;
    }

    // 2b. Patch color-button CSS (arrow color, border, outline-swatch cutout background)
    if (replaceAndWrite(path.join(srcDir, 'components', 'color-button', 'color-button.css'), css => css
        .replace(/\[theme="dark"\]/g, '[data-paint-theme="dark"]')
        .replace(/border:\s*1px solid rgba\(0,\s*0,\s*0,\s*0\.25\);/g, 'border: 1px solid var(--paint-form-border, rgba(0, 0, 0, 0.25));')
        .replace(/color:\s*#575e75;/gi, 'color: $text-primary;')
        .replace(/background:\s*white;/g, 'background: var(--assets-background, var(--ui-white, white));')
    )) {
        changedCount++;
    }

    // 2c. Patch forms/input.css so paint inputs (HEX, HSB/opacity readouts, costume name, etc.) use theme input background
    if (replaceAndWrite(path.join(srcDir, 'components', 'forms', 'input.css'), css => {
        let next = css;
        if (!next.includes('/* uliblock-input-theme */')) {
            next = next.replace(
                /(\.input-form\s*\{[\s\S]*?color:\s*\$text-primary;)/,
                '$1\n    /* uliblock-input-theme */\n    background-color: $input-background;'
            );
        }
        return next
            .replace(/\[theme="dark"\]/g, '[data-paint-theme="dark"]')
            .replace(/background:\s*rgb\(30,\s*30,\s*30\);/g, 'background-color: $input-background;')
            .replace(/border-color:\s*rgba\(255,\s*255,\s*255,\s*0\.15\);/g, 'border-color: $form-border;')
            .replace(/\[data-paint-theme="dark"\] \.input-form:hover\s*\{[^}]*\}/g, '[data-paint-theme="dark"] .input-form:hover {\n    border-color: $motion-primary;\n}')
            .replace(/\[data-paint-theme="dark"\] \.input-form:focus\s*\{[^}]*\}/g, '[data-paint-theme="dark"] .input-form:focus {\n    border-color: $motion-primary;\n}');
    })) {
        changedCount++;
    }

    // 2d. Patch button/button.css so paint buttons and labels inherit theme text color
    if (replaceAndWrite(path.join(srcDir, 'components', 'button', 'button.css'), css => {
        if (!css.includes('color: $text-primary;')) {
            return css.replace(/background:\s*none;/, 'background: none;\n    color: $text-primary;');
        }
        return css;
    })) {
        changedCount++;
    }

    // 2e. Patch paint-editor.css, tool-select-base.css, and mode-tools.css ([theme="dark"] -> [data-paint-theme="dark"] & CSS vars)
    if (replaceAndWrite(path.join(srcDir, 'components', 'paint-editor', 'paint-editor.css'), css => css
        .replace(/\[theme="dark"\]/g, '[data-paint-theme="dark"]')
        .replace(/border:\s*1px solid #e8edf1;/gi, 'border: 1px solid $ui-pane-border;')
        .replace(/filter:\s*brightness\(1\.7\);/g, 'filter: var(--paint-filter-icon-gray, brightness(1.7));')
    )) {
        changedCount++;
    }

    if (replaceAndWrite(path.join(srcDir, 'components', 'tool-select-base', 'tool-select-base.css'), css => css
        .replace(/\[theme="dark"\]/g, '[data-paint-theme="dark"]')
        .replace(/filter:\s*brightness\(1\.7\);/g, 'filter: var(--paint-filter-icon-gray, brightness(1.7));')
    )) {
        changedCount++;
    }

    if (replaceAndWrite(path.join(srcDir, 'components', 'mode-tools', 'mode-tools.css'), css => {
        let next = css
            .replace(/\[theme="dark"\]/g, '[data-paint-theme="dark"]')
            .replace(/filter:\s*brightness\(1\.7\);/g, 'filter: var(--paint-filter-icon-gray, brightness(1.7));');
        if (!next.includes('/* uliblock-mode-tools-theme */')) {
            next += '\n/* uliblock-mode-tools-theme */\n.drop-item-shape-tool-label {\n    color: $text-primary;\n}\n';
        }
        return next;
    })) {
        changedCount++;
    }

    // 3. Patch confirmation modal colors
    if (replaceAndWrite(path.join(srcDir, 'containers', 'confirmation.css'), css => css
        .replace(/hsla\(\s*194\s*,\s*100%\s*,\s*50%\s*,\s*0\.5\s*\)/gi, 'var(--motion-primary-transparent, rgba(34, 166, 48, 0.5))')
        .replace(/hsla\(\s*194\s*,\s*100%\s*,\s*50%\s*,\s*1\s*\)/gi, `var(--paint-looks-secondary, ${ULIBLOCK_GREEN})`)
        .replace(/hsla\(\s*194\s*,\s*100%\s*,\s*50%\s*,\s*0\.35\s*\)/gi, 'var(--paint-looks-transparent, rgba(34, 166, 48, 0.35))')
        .replace(/background-color:\s*white;/g, 'background-color: var(--ui-modal-background, white);')
        .replace(/\.promptBox\s*\{([^}]*?)color:\s*black;/g, '.promptBox {$1color: var(--ui-modal-foreground, black);')
        .replace(/\.deny\s*\{([^}]*?)color:\s*black;/g, '.deny {$1color: var(--text-primary, black);')
        .replace(/outline-color:\s*rgba\(0,\s*0,\s*0,\s*0\.15\);/g, 'outline-color: var(--ui-black-transparent, rgba(0, 0, 0, 0.15));')
    )) {
        changedCount++;
    }

    // 4. Patch all SVG (and test HTML) icon files replacing PenguinMod cyan with UliBlock green
    for (const filePath of walkFiles(srcDir)) {
        if (filePath.endsWith('.svg') || filePath.endsWith('.html')) {
            if (replaceAndWrite(filePath, content => content
                .replace(/#00c3ff/gi, ULIBLOCK_GREEN)
                .replace(/#007da3/gi, ULIBLOCK_GREEN_DARK)
            )) {
                changedCount++;
            }
        }
    }

    // 5. Upstream TurboWarp/scratch-paint fix (d83cd9aa8b):
    // Fix eyedropper breaking when tab is zoomed out and oversized buffer canvas on HiDPI screens
    if (replaceAndWrite(path.join(srcDir, 'helper', 'tools', 'eye-dropper.js'), js => {
        if (js.includes('paper.view.viewSize.width * ZOOM_SCALE')) {
            return js;
        }
        return js.replace(
            /\n(\s*)\/\/ Canvas from which loupe is cut, shows art and grid\r?\n\s*this\.bufferCanvas = createCanvas\(canvas\.width \* ZOOM_SCALE, canvas\.height \* ZOOM_SCALE\);\r?\n(\s*const bufferCanvasContext = this\.bufferCanvas\.getContext\('2d'\);\r?\n\s*\/\/ Canvas to sample colors from; just the art\r?\n)\s*this\.colorCanvas = createCanvas\(canvas\.width \* ZOOM_SCALE, canvas\.height \* ZOOM_SCALE\);/,
            '\n$1const bufferWidth = Math.ceil(paper.view.viewSize.width * ZOOM_SCALE);\n$1const bufferHeight = Math.ceil(paper.view.viewSize.height * ZOOM_SCALE);\n$1// Canvas from which loupe is cut, shows art and grid\n$1this.bufferCanvas = createCanvas(bufferWidth, bufferHeight);\n$2$1this.colorCanvas = createCanvas(bufferWidth, bufferHeight);'
        );
    })) {
        changedCount++;
    }

    // 6. Upstream TurboWarp/scratch-paint fix (5951da5b7f):
    // Fix crash when converting costumes with unexpected clip masks (e.g. "Rays" backdrop)
    if (replaceAndWrite(path.join(srcDir, 'helper', 'bitmap.js'), js => js
        .replace(
            'if (item.clipMask === false) {',
            'if (item.clipMask === false || !item.guide) {'
        )
        .replace(
            'if (item.clipMask === true) {',
            'if (item.clipMask === true && item.guide) {'
        )
    )) {
        changedCount++;
    }

    // 7. UliBlock: Smooth zoom in costume paint editor (buttons & Ctrl/Cmd + wheel/pinch)
    if (replaceAndWrite(path.join(srcDir, 'helper', 'view.js'), js => {
        if (js.includes('/* uliblock-smooth-zoom */')) {
            return js;
        }
        let next = js
            .replace(
                'const resetZoom = () => {',
                'const resetZoom = () => {\n    stopSmoothZoom();'
            )
            .replace(
                'const pan = (dx, dy) => {',
                'const pan = (dx, dy) => {\n    stopSmoothZoom();'
            )
            .replace(
                'export {\n    ART_BOARD_BOUNDS,',
                `/* uliblock-smooth-zoom */
const isReducedMotion = () => {
    if (typeof document !== 'undefined' &&
        document.documentElement &&
        document.documentElement.classList &&
        document.documentElement.classList.contains('uli-no-animations')) {
        return true;
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        try {
            return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        } catch (_e) {
            return false;
        }
    }
    return false;
};

const smoothZoomState = {
    active: false,
    rafId: 0,
    lastTime: 0,
    targetZoom: 0.5,
    fixedPoint: null,
    resetting: false,
    listeners: new Set()
};

const subscribeSmoothZoom = listener => {
    if (typeof listener !== 'function') return () => {};
    smoothZoomState.listeners.add(listener);
    return () => {
        smoothZoomState.listeners.delete(listener);
    };
};

const notifySmoothZoom = isDone => {
    for (const listener of smoothZoomState.listeners) {
        try {
            listener(isDone);
        } catch (_e) {
            // ignore listener errors
        }
    }
};

const stopSmoothZoom = () => {
    if (smoothZoomState.rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(smoothZoomState.rafId);
    }
    smoothZoomState.rafId = 0;
    smoothZoomState.active = false;
    smoothZoomState.resetting = false;
    smoothZoomState.fixedPoint = null;
};

const getSmoothTargetZoom = () => {
    if (smoothZoomState.active && !smoothZoomState.resetting) {
        return smoothZoomState.targetZoom;
    }
    return paper.view ? paper.view.zoom : 0.5;
};

const getSelectionAnchorPoint = () => {
    const items = getSelectedRootItems();
    if (items.length > 0) {
        let rect = null;
        for (const item of items) {
            if (rect) {
                rect = rect.unite(item.bounds);
            } else {
                rect = item.bounds;
            }
        }
        return rect.center;
    }
    return paper.project.view.center;
};

const stepSmoothZoom = now => {
    if (!smoothZoomState.active || !paper.project || !paper.view || !paper.view.element) {
        stopSmoothZoom();
        return;
    }

    const dt = Math.min(0.032, Math.max(0.001, (now - smoothZoomState.lastTime) / 1000));
    smoothZoomState.lastTime = now;
    const lerp = 1 - Math.exp(-dt * 18);

    const curZoom = Math.max(OUTERMOST_ZOOM_LEVEL, paper.view.zoom);
    const curLog = Math.log(curZoom);
    const tgtLog = Math.log(Math.max(OUTERMOST_ZOOM_LEVEL, smoothZoomState.targetZoom));
    const settled = Math.abs(tgtLog - curLog) < 0.0012;
    const nextZoom = settled ?
        smoothZoomState.targetZoom :
        Math.exp(curLog + ((tgtLog - curLog) * lerp));

    const anchor = smoothZoomState.fixedPoint || paper.project.view.center;
    zoomOnFixedPoint(nextZoom - paper.view.zoom, anchor);

    if (settled) {
        const wasResetting = smoothZoomState.resetting;
        stopSmoothZoom();
        if (wasResetting) {
            paper.project.view.zoom = 0.5;
            setWorkspaceBounds(true /* clipEmpty */);
            resizeCrosshair();
            clampViewBounds();
        }
        notifySmoothZoom(true);
        return;
    }

    notifySmoothZoom(false);
    smoothZoomState.rafId = requestAnimationFrame(stepSmoothZoom);
};

const startSmoothZoomLoop = () => {
    if (smoothZoomState.rafId) return;
    smoothZoomState.active = true;
    smoothZoomState.lastTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    smoothZoomState.rafId = requestAnimationFrame(stepSmoothZoom);
};

const smoothZoomOnFixedPoint = (deltaZoom, fixedPoint) => {
    if (isReducedMotion() || typeof requestAnimationFrame !== 'function') {
        stopSmoothZoom();
        zoomOnFixedPoint(deltaZoom, fixedPoint);
        notifySmoothZoom(true);
        return;
    }

    const baseZoom = smoothZoomState.active && !smoothZoomState.resetting ?
        smoothZoomState.targetZoom :
        paper.view.zoom;
    const nextTarget = Math.max(OUTERMOST_ZOOM_LEVEL, baseZoom + deltaZoom);

    if (Math.abs(nextTarget - paper.view.zoom) < 1e-4 && !smoothZoomState.active) {
        return;
    }

    smoothZoomState.targetZoom = nextTarget;
    smoothZoomState.fixedPoint = fixedPoint;
    smoothZoomState.resetting = false;
    startSmoothZoomLoop();
};

const smoothZoomOnSelection = deltaZoom => {
    smoothZoomOnFixedPoint(deltaZoom, getSelectionAnchorPoint());
};

const smoothResetZoom = () => {
    if (isReducedMotion() || typeof requestAnimationFrame !== 'function') {
        stopSmoothZoom();
        resetZoom();
        notifySmoothZoom(true);
        return;
    }

    if (Math.abs(paper.view.zoom - 0.5) < 1e-4 && !smoothZoomState.active) {
        resetZoom();
        notifySmoothZoom(true);
        return;
    }

    smoothZoomState.targetZoom = 0.5;
    smoothZoomState.fixedPoint = paper.project.view.center;
    smoothZoomState.resetting = true;
    startSmoothZoomLoop();
};

export {
    ART_BOARD_BOUNDS,`
            )
            .replace(
                '    zoomToFit\n};',
                '    zoomToFit,\n    smoothZoomOnSelection,\n    smoothZoomOnFixedPoint,\n    smoothResetZoom,\n    stopSmoothZoom,\n    subscribeSmoothZoom,\n    getSmoothTargetZoom\n};'
            );
        return next;
    })) {
        changedCount++;
    }

    if (replaceAndWrite(path.join(srcDir, 'containers', 'paint-editor.jsx'), js => {
        if (js.includes('/* uliblock-smooth-zoom */')) {
            return js;
        }
        return js
            .replace(
                "import {resizeView, resetZoom, zoomOnSelection, OUTERMOST_ZOOM_LEVEL} from '../helper/view';",
                "/* uliblock-smooth-zoom */\nimport {resizeView, smoothResetZoom, smoothZoomOnSelection, stopSmoothZoom, subscribeSmoothZoom, getSmoothTargetZoom, OUTERMOST_ZOOM_LEVEL} from '../helper/view';"
            )
            .replace(
                "document.addEventListener('touchend', this.onMouseUp);\n    }",
                "document.addEventListener('touchend', this.onMouseUp);\n        this.unsubscribeSmoothZoom = subscribeSmoothZoom(() => {\n            if (paper.view) {\n                this.props.updateViewBounds(paper.view.matrix);\n            }\n            this.handleSetSelectedItems();\n        });\n    }"
            )
            .replace(
                "document.removeEventListener('touchend', this.onMouseUp);\n    }",
                "document.removeEventListener('touchend', this.onMouseUp);\n        if (this.unsubscribeSmoothZoom) {\n            this.unsubscribeSmoothZoom();\n            this.unsubscribeSmoothZoom = null;\n        }\n        stopSmoothZoom();\n    }"
            )
            .replace(
                `    handleZoomIn () {
        // Make the "next step" after the outermost zoom level be the default
        // zoom level (0.5)
        let zoomIncrement = PaintEditor.ZOOM_INCREMENT;
        if (paper.view.zoom === OUTERMOST_ZOOM_LEVEL) {
            zoomIncrement = 0.5 - OUTERMOST_ZOOM_LEVEL;
        }
        zoomOnSelection(zoomIncrement);
        this.props.updateViewBounds(paper.view.matrix);
        this.handleSetSelectedItems();
    }
    handleZoomOut () {
        zoomOnSelection(-PaintEditor.ZOOM_INCREMENT);
        this.props.updateViewBounds(paper.view.matrix);
        this.handleSetSelectedItems();
    }
    handleZoomReset () {
        resetZoom();
        this.props.updateViewBounds(paper.view.matrix);
        this.handleSetSelectedItems();
    }`,
                `    handleZoomIn () {
        // Make the "next step" after the outermost zoom level be the default
        // zoom level (0.5)
        const currentTarget = getSmoothTargetZoom();
        let zoomIncrement = PaintEditor.ZOOM_INCREMENT;
        if (Math.abs(currentTarget - OUTERMOST_ZOOM_LEVEL) < 1e-4) {
            zoomIncrement = 0.5 - OUTERMOST_ZOOM_LEVEL;
        }
        smoothZoomOnSelection(zoomIncrement);
    }
    handleZoomOut () {
        smoothZoomOnSelection(-PaintEditor.ZOOM_INCREMENT);
    }
    handleZoomReset () {
        smoothResetZoom();
    }`
            );
    })) {
        changedCount++;
    }

    if (replaceAndWrite(path.join(srcDir, 'containers', 'scrollable-canvas.jsx'), js => {
        if (js.includes('/* uliblock-smooth-zoom */')) {
            return js;
        }
        return js
            .replace(
                "import {clampViewBounds, pan, zoomOnFixedPoint, getWorkspaceBounds} from '../helper/view';",
                "/* uliblock-smooth-zoom */\nimport {clampViewBounds, pan, smoothZoomOnFixedPoint, stopSmoothZoom, subscribeSmoothZoom, getWorkspaceBounds} from '../helper/view';"
            )
            .replace(
                `        if (this.props.canvas) {
            this.props.canvas.addEventListener('wheel', this.handleWheel);
            this.props.canvas.addEventListener('mousedown', this.handleMouseDown);
        }
    }`,
                `        if (this.props.canvas) {
            this.props.canvas.addEventListener('wheel', this.handleWheel);
            this.props.canvas.addEventListener('mousedown', this.handleMouseDown);
        }
        this.unsubscribeSmoothZoom = subscribeSmoothZoom(() => {
            this.props.redrawSelectionBox();
        });
    }
    componentWillUnmount () {
        if (this.unsubscribeSmoothZoom) {
            this.unsubscribeSmoothZoom();
            this.unsubscribeSmoothZoom = null;
        }
        if (this.props.canvas) {
            this.props.canvas.removeEventListener('wheel', this.handleWheel);
            this.props.canvas.removeEventListener('mousedown', this.handleMouseDown);
        }
    }`
            )
            .replace(
                `    handleMouseDown (event) {
        if (event.button === 1) {
            event.preventDefault();`,
                `    handleMouseDown (event) {
        if (event.button === 1) {
            stopSmoothZoom();
            event.preventDefault();`
            )
            .replace(
                `    handleHorizontalScrollbarMouseDown (event) {
        this.initialMouseX = getEventXY(event).x;`,
                `    handleHorizontalScrollbarMouseDown (event) {
        stopSmoothZoom();
        this.initialMouseX = getEventXY(event).x;`
            )
            .replace(
                `    handleVerticalScrollbarMouseDown (event) {
        this.initialMouseY = getEventXY(event).y;`,
                `    handleVerticalScrollbarMouseDown (event) {
        stopSmoothZoom();
        this.initialMouseY = getEventXY(event).y;`
            )
            .replace(
                `        if (event.metaKey || event.ctrlKey) {
            // Zoom keeping mouse location fixed
            zoomOnFixedPoint(-deltaY / 500, fixedPoint);
            this.props.updateViewBounds(paper.view.matrix);
            this.props.redrawSelectionBox(); // Selection handles need to be resized after zoom`,
                `        if (event.metaKey || event.ctrlKey) {
            // Zoom keeping mouse location fixed
            smoothZoomOnFixedPoint(-deltaY / 500, fixedPoint);`
            );
    })) {
        changedCount++;
    }

    if (replaceAndWrite(path.join(srcDir, 'containers', 'paper-canvas.jsx'), js => {
        if (js.includes('/* uliblock-smooth-zoom */')) {
            return js;
        }
        return js
            .replace(
                'clampViewBounds, resetZoom, setWorkspaceBounds, zoomToFit, resizeCrosshair',
                'clampViewBounds, resetZoom, setWorkspaceBounds, zoomToFit, resizeCrosshair, stopSmoothZoom /* uliblock-smooth-zoom */'
            )
            .replace(
                `    componentWillUnmount () {
        this.clearQueuedImport();`,
                `    componentWillUnmount () {
        stopSmoothZoom();
        this.clearQueuedImport();`
            )
            .replace(
                `    switchCostume (format, image, rotationCenterX, rotationCenterY, oldZoomLevelId, newZoomLevelId) {`,
                `    switchCostume (format, image, rotationCenterX, rotationCenterY, oldZoomLevelId, newZoomLevelId) {
        stopSmoothZoom();`
            );
    })) {
        changedCount++;
    }

    return changedCount;
};

const patchPenguinModPaint = (rootDir = path.resolve(__dirname, '..')) => {
    const dirs = findScratchPaintDirs(rootDir);
    let totalChanged = 0;
    for (const dir of dirs) {
        totalChanged += patchScratchPaintDir(dir);
    }
    if (dirs.length > 0) {
        console.log(`[UliBlock] PenguinMod-Paint theme check (${dirs.length} package(s), ${totalChanged} file(s) updated).`);
    }
    return totalChanged;
};

if (require.main === module) {
    patchPenguinModPaint();
}

module.exports = {
    patchPenguinModPaint,
    patchScratchPaintDir
};
