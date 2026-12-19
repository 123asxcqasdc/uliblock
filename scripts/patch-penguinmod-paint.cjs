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
