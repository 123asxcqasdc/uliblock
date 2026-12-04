import PropTypes from 'prop-types';
import React from 'react';
import classNames from 'classnames';
import JSZip from '@turbowarp/jszip';
import lottie from 'lottie-web';
import Modal from '../../containers/modal.jsx';
import {
    THEME_FONT_PRESETS,
    resolveThemeFont,
    isValidLottieData
} from '../../lib/themes/uli-custom-themes';
import styles from './theme-editor-modal.css';

const ALL_PRESET_FONT_VALUES = new Set([
    ...THEME_FONT_PRESETS.bundled.map(f => f.value),
    ...THEME_FONT_PRESETS.system.map(f => f.value)
]);

const getIconSlots = isRu => [
    {key: 'greenFlag', label: isRu ? 'Зелёный флаг' : 'Green Flag'},
    {key: 'stopAll', label: isRu ? 'Кнопка «Стоп»' : 'Stop Button'},
    {key: 'fullscreen', label: isRu ? 'Полный экран' : 'Fullscreen'},
    {key: 'settings', label: isRu ? 'Иконка настроек' : 'Settings Icon'},
    {key: 'logo', label: isRu ? 'Логотип в шапке' : 'Header Logo'}
];

const readFileAsDataUrl = (file, isRu) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(isRu ? 'Не удалось прочитать файл' : 'Failed to read file'));
    reader.readAsDataURL(file);
});

const readFileAsText = (file, isRu) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(isRu ? 'Не удалось прочитать файл' : 'Failed to read file'));
    reader.readAsText(file);
});

const compressWallpaperIfNeeded = dataUrl => new Promise(resolve => {
    if (!dataUrl || dataUrl.startsWith('data:image/svg') || dataUrl.startsWith('data:image/gif') || dataUrl.length < 900000) {
        resolve(dataUrl);
        return;
    }
    const img = new Image();
    img.onload = () => {
        const maxDim = 1920;
        let {width, height} = img;
        if (width > maxDim || height > maxDim) {
            const scale = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        try {
            resolve(canvas.toDataURL('image/jpeg', 0.85));
        } catch (_e) {
            resolve(dataUrl);
        }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
});

const readFileAsArrayBuffer = (file, isRu) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(isRu ? 'Не удалось прочитать файл' : 'Failed to read file'));
    reader.readAsArrayBuffer(file);
});

const parseLottieFile = async (file, isRu) => {
    const lower = (file.name || '').toLowerCase();
    if (lower.endsWith('.lottie')) {
        const buffer = await readFileAsArrayBuffer(file, isRu);
        const zip = await JSZip.loadAsync(buffer);
        let animPath = null;
        const manifestFile = zip.file('manifest.json');
        if (manifestFile) {
            try {
                const manifest = JSON.parse(await manifestFile.async('string'));
                if (manifest && Array.isArray(manifest.animations) && manifest.animations[0]) {
                    const first = manifest.animations[0];
                    const id = typeof first === 'string' ? first : first.id;
                    if (id) {
                        const candidates = [`animations/${id}.json`, `a/${id}.json`, `${id}.json`];
                        animPath = candidates.find(p => zip.file(p)) || null;
                    }
                }
            } catch (_e) {
                // fallback below
            }
        }
        if (!animPath) {
            const jsonNames = Object.keys(zip.files).filter(name => (
                !zip.files[name].dir &&
                name.toLowerCase().endsWith('.json') &&
                name.toLowerCase() !== 'manifest.json'
            ));
            animPath = jsonNames.find(n => n.startsWith('animations/')) || jsonNames[0] || null;
        }
        if (!animPath || !zip.file(animPath)) {
            throw new Error(isRu ?
                'В архиве .lottie не найден JSON-файл анимации' :
                'No animation JSON file found inside .lottie archive');
        }
        const parsed = JSON.parse(await zip.file(animPath).async('string'));
        if (!isValidLottieData(parsed)) {
            throw new Error(isRu ?
                'Файл внутри .lottie не является корректной анимацией Lottie' :
                'File inside .lottie is not a valid Lottie animation');
        }
        return parsed;
    }

    const text = await readFileAsText(file, isRu);
    const parsed = JSON.parse(text);
    if (!isValidLottieData(parsed)) {
        throw new Error(isRu ?
            'Выбранный JSON не является корректной анимацией Lottie' :
            'Selected JSON is not a valid Lottie animation');
    }
    return parsed;
};

class ThemeEditorModalComponent extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            tab: 'general',
            wallpaperError: '',
            fontError: '',
            customFontInputMode: false
        };
        this.wallpaperInputRef = React.createRef();
        this.fontInputRef = React.createRef();
        this.lottiePreviewRef = React.createRef();
        this.lottiePreviewInstance = null;
        this.lottiePreviewKey = '';
        this.cssInputRef = React.createRef();
        this.importJsonRef = React.createRef();
        this.iconInputRefs = {};
        getIconSlots(false).forEach(slot => {
            this.iconInputRefs[slot.key] = React.createRef();
        });
    }

    componentDidMount () {
        this.syncLottiePreview();
    }

    componentDidUpdate (prevProps) {
        const prevId = prevProps.draft ? prevProps.draft.id : null;
        const nextId = this.props.draft ? this.props.draft.id : null;
        if (prevId !== nextId) {
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                customFontInputMode: false,
                fontError: '',
                wallpaperError: ''
            });
        }
        this.syncLottiePreview();
    }

    componentWillUnmount () {
        this.destroyLottiePreview();
    }

    destroyLottiePreview = () => {
        if (this.lottiePreviewInstance) {
            try {
                this.lottiePreviewInstance.destroy();
            } catch (_e) {
                // ignore
            }
            this.lottiePreviewInstance = null;
        }
        this.lottiePreviewKey = '';
    };

    syncLottiePreview = () => {
        const {draft} = this.props;
        const {tab} = this.state;
        const container = this.lottiePreviewRef.current;
        const lottieData = draft && isValidLottieData(draft.wallpaperLottieData) ? draft.wallpaperLottieData : null;

        if (tab !== 'wallpaper' || !container || !lottieData) {
            this.destroyLottiePreview();
            return;
        }

        const size = draft.wallpaperSize || 'cover';
        const preserveAspectRatio = size === 'contain' ?
            'xMidYMid meet' :
            (size === 'repeat' ? 'none' : 'xMidYMid slice');
        const nextKey = `${draft.id}:${draft.wallpaperLottieName}:${size}:${lottieData.layers.length}:${lottieData.op || ''}`;

        if (this.lottiePreviewKey !== nextKey || !this.lottiePreviewInstance) {
            this.destroyLottiePreview();
            container.innerHTML = '';
            try {
                this.lottiePreviewInstance = lottie.loadAnimation({
                    container,
                    renderer: 'svg',
                    loop: true,
                    autoplay: true,
                    animationData: JSON.parse(JSON.stringify(lottieData)),
                    rendererSettings: {preserveAspectRatio}
                });
                this.lottiePreviewKey = nextKey;
            } catch (_e) {
                this.lottiePreviewInstance = null;
            }
        }

        if (this.lottiePreviewInstance && typeof this.lottiePreviewInstance.setSpeed === 'function') {
            try {
                this.lottiePreviewInstance.setSpeed(draft.wallpaperLottieSpeed || 1);
            } catch (_e) {
                // ignore
            }
        }
    };

    handleWallpaperFile = async e => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        const {isRu} = this.props;
        const lower = (file.name || '').toLowerCase();
        const isLottieFile = lower.endsWith('.json') || lower.endsWith('.lottie') || file.type === 'application/json';

        if (isLottieFile) {
            try {
                const animationData = await parseLottieFile(file, isRu);
                this.setState({wallpaperError: ''});
                this.props.onUpdateDraft({
                    wallpaperDataUrl: '',
                    wallpaperLottieData: animationData,
                    wallpaperLottieName: file.name || 'animation.json'
                });
            } catch (err) {
                this.setState({
                    wallpaperError: err && err.message ? err.message : (isRu ? 'Не удалось загрузить Lottie-анимацию' : 'Failed to load Lottie animation')
                });
            }
            return;
        }

        this.setState({wallpaperError: ''});
        const raw = await readFileAsDataUrl(file, isRu);
        const compressed = await compressWallpaperIfNeeded(raw);
        this.props.onUpdateDraft({
            wallpaperDataUrl: compressed,
            wallpaperLottieData: null,
            wallpaperLottieName: ''
        });
    };

    handleIconFile = slotKey => async e => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        const dataUrl = await readFileAsDataUrl(file, this.props.isRu);
        const nextIcons = Object.assign({}, this.props.draft.icons, {[slotKey]: dataUrl});
        this.props.onUpdateDraft({icons: nextIcons});
    };

    handleCssFile = async e => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        const text = await readFileAsText(file, this.props.isRu);
        this.props.onUpdateDraft({customCss: text});
    };

    handleImportJson = async e => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        const text = await readFileAsText(file, this.props.isRu);
        this.props.onImportThemeJson(text);
    };

    handleFontSelectChange = e => {
        const value = e.target.value;
        this.setState({fontError: ''});
        if (value === '__custom__') {
            this.setState({customFontInputMode: true});
            this.props.onUpdateDraft({
                customFontDataUrl: '',
                customFontName: ''
            });
            return;
        }
        this.setState({customFontInputMode: false});
        this.props.onUpdateDraft({
            fontFamily: value,
            customFontDataUrl: '',
            customFontName: ''
        });
    };

    handleFontFile = async e => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        const {isRu} = this.props;
        if (file.size > 2 * 1024 * 1024) {
            this.setState({
                fontError: isRu ?
                    'Файл шрифта больше 2 МБ — выберите более лёгкий (.woff2 / .ttf)' :
                    'Font file exceeds 2 MB — please choose a smaller .woff2 / .ttf file'
            });
            return;
        }
        try {
            const dataUrl = await readFileAsDataUrl(file, isRu);
            this.setState({fontError: '', customFontInputMode: true});
            this.props.onUpdateDraft({
                fontFamily: '',
                customFontDataUrl: dataUrl,
                customFontName: file.name || 'custom-font'
            });
        } catch (err) {
            this.setState({
                fontError: err && err.message ?
                    err.message :
                    (isRu ? 'Не удалось прочитать файл шрифта' : 'Failed to read font file')
            });
        }
    };

    render () {
        const {
            isRu,
            themes,
            activeThemeId,
            selectedThemeId,
            draft,
            statusMessage,
            errorMessage,
            onClose,
            onSelectTheme,
            onCreateTheme,
            onDuplicateTheme,
            onDeleteTheme,
            onUpdateDraft,
            onApplyTheme,
            onResetDefaultTheme,
            onExportTheme
        } = this.props;
        const {tab} = this.state;
        const iconSlots = getIconSlots(isRu);
        const hasUploadedFont = Boolean(draft && draft.customFontDataUrl);
        const hasPresetFont = Boolean(draft && !hasUploadedFont && ALL_PRESET_FONT_VALUES.has(draft.fontFamily || ''));
        const isCustomFontSelected = Boolean(
            draft && (
                hasUploadedFont ||
                this.state.customFontInputMode ||
                ((draft.fontFamily || '') !== '' && !hasPresetFont)
            )
        );
        const fontSelectValue = isCustomFontSelected ? '__custom__' : (draft ? (draft.fontFamily || '') : '');
        const resolvedDraftFont = draft ? resolveThemeFont(draft) : {cssFontFamily: ''};

        return (
            <Modal
                className={styles.modalContent}
                contentLabel={isRu ? 'Редактор тем UliBlock' : 'UliBlock Theme Editor'}
                id="uliThemeEditorModal"
                onRequestClose={onClose}
            >
                <div className={styles.body}>
                    <div className={styles.layout}>
                        <div className={styles.sidebar}>
                            <div className={styles.sidebarTitle}>
                                {isRu ? `Ваши темы (${themes.length})` : `Your themes (${themes.length})`}
                            </div>

                            <div className={styles.themeList}>
                                <button
                                    type="button"
                                    className={classNames(styles.themeItem, {
                                        [styles.themeItemSelected]: !activeThemeId && !selectedThemeId
                                    })}
                                    onClick={onResetDefaultTheme}
                                >
                                    <span
                                        className={styles.themeDot}
                                        style={{backgroundColor: '#22a630'}}
                                    />
                                    <span className={styles.themeItemName}>
                                        {isRu ? 'Стандартная UliBlock' : 'Default UliBlock'}
                                    </span>
                                    {!activeThemeId && (
                                        <span className={styles.activeBadge}>{isRu ? 'Активна' : 'Active'}</span>
                                    )}
                                </button>

                                {themes.map(item => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        className={classNames(styles.themeItem, {
                                            [styles.themeItemSelected]: selectedThemeId === item.id
                                        })}
                                        onClick={() => onSelectTheme(item.id)}
                                    >
                                        <span
                                            className={styles.themeDot}
                                            style={{backgroundColor: item.accentColor || '#22a630'}}
                                        />
                                        <span className={styles.themeItemName}>{item.name}</span>
                                        {activeThemeId === item.id && (
                                            <span className={styles.activeBadge}>{isRu ? 'Активна' : 'Active'}</span>
                                        )}
                                    </button>
                                ))}
                            </div>

                            <div className={styles.sidebarActions}>
                                <button
                                    type="button"
                                    className={classNames(styles.btn, styles.btnPrimary)}
                                    onClick={onCreateTheme}
                                >
                                    {isRu ? '+ Создать тему' : '+ New theme'}
                                </button>
                                <button
                                    type="button"
                                    className={styles.btn}
                                    onClick={() => this.importJsonRef.current && this.importJsonRef.current.click()}
                                >
                                    {isRu ? 'Импорт .json' : 'Import .json'}
                                </button>
                                <input
                                    ref={this.importJsonRef}
                                    type="file"
                                    accept=".json,.ulitheme.json"
                                    style={{display: 'none'}}
                                    onChange={this.handleImportJson}
                                />
                            </div>
                        </div>

                        <div className={styles.editorPane}>
                            {!draft ? (
                                <div className={styles.emptyState}>
                                    <div>
                                        {isRu ?
                                            'Сейчас используется стандартная тема UliBlock.' :
                                            'Using the default UliBlock theme.'}
                                        <br />
                                        {isRu ?
                                            'Создайте свою тему, чтобы настроить цвет акцента, обои редактора, иконки и собственный CSS!' :
                                            'Create a custom theme to customize accent colors, workspace wallpapers, control icons, and custom CSS!'}
                                    </div>
                                    <button
                                        type="button"
                                        className={classNames(styles.btn, styles.btnPrimary)}
                                        onClick={onCreateTheme}
                                    >
                                        {isRu ? '+ Создать первую тему' : '+ Create first theme'}
                                    </button>
                                </div>
                            ) : (
                                <React.Fragment>
                                    <div className={styles.fieldRow}>
                                        <span className={styles.fieldLabel}>
                                            {isRu ? 'Название темы:' : 'Theme name:'}
                                        </span>
                                        <input
                                            type="text"
                                            className={styles.textInput}
                                            value={draft.name}
                                            onChange={e => onUpdateDraft({name: e.target.value})}
                                            placeholder={isRu ? 'Например: Неоновая улитка' : 'e.g. Neon Snail'}
                                        />
                                    </div>

                                    <div className={styles.tabs}>
                                        <button
                                            type="button"
                                            className={classNames(styles.tabBtn, {[styles.tabBtnActive]: tab === 'general'})}
                                            onClick={() => this.setState({tab: 'general'})}
                                        >
                                            {isRu ? 'Цвета и вид' : 'Colors & look'}
                                        </button>
                                        <button
                                            type="button"
                                            className={classNames(styles.tabBtn, {[styles.tabBtnActive]: tab === 'wallpaper'})}
                                            onClick={() => this.setState({tab: 'wallpaper'})}
                                        >
                                            {isRu ? 'Обои редактора' : 'Wallpaper'}
                                        </button>
                                        <button
                                            type="button"
                                            className={classNames(styles.tabBtn, {[styles.tabBtnActive]: tab === 'icons'})}
                                            onClick={() => this.setState({tab: 'icons'})}
                                        >
                                            {isRu ? 'Иконки управления' : 'Control icons'}
                                        </button>
                                        <button
                                            type="button"
                                            className={classNames(styles.tabBtn, {[styles.tabBtnActive]: tab === 'css'})}
                                            onClick={() => this.setState({tab: 'css'})}
                                        >
                                            {isRu ? 'Свой CSS' : 'Custom CSS'}
                                        </button>
                                    </div>

                                    {tab === 'general' && (
                                        <div className={styles.section}>
                                            <label className={styles.fieldRow}>
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(draft.darkMode)}
                                                    onChange={e => onUpdateDraft({darkMode: e.target.checked})}
                                                />
                                                <span style={{fontSize: '13px', fontWeight: 600}}>
                                                    {isRu ? 'Тёмный режим интерфейса' : 'Dark interface mode'}
                                                </span>
                                                <span style={{fontSize: '11.5px', opacity: 0.7}}>
                                                    {isRu ?
                                                        '(фиксируется при выборе этой темы)' :
                                                        '(locked while this theme is active)'}
                                                </span>
                                            </label>

                                            <label className={styles.fieldRow}>
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(draft.useCustomAccent)}
                                                    onChange={e => onUpdateDraft({useCustomAccent: e.target.checked})}
                                                />
                                                <span style={{fontSize: '13px', fontWeight: 600}}>
                                                    {isRu ? 'Использовать свой акцентный цвет' : 'Use custom accent color'}
                                                </span>
                                            </label>

                                            {draft.useCustomAccent && (
                                                <React.Fragment>
                                                    <div className={styles.fieldRow}>
                                                        <span className={styles.fieldLabel}>
                                                            {isRu ? 'Акцентный цвет:' : 'Accent color:'}
                                                        </span>
                                                        <input
                                                            type="color"
                                                            className={styles.colorInput}
                                                            value={draft.accentColor || '#22a630'}
                                                            onChange={e => onUpdateDraft({accentColor: e.target.value})}
                                                        />
                                                        <input
                                                            type="text"
                                                            className={styles.textInput}
                                                            value={draft.accentColor || '#22a630'}
                                                            onChange={e => onUpdateDraft({accentColor: e.target.value})}
                                                            style={{maxWidth: '120px'}}
                                                        />
                                                    </div>

                                                    <div className={styles.fieldRow}>
                                                        <span className={styles.fieldLabel}>
                                                            {isRu ? 'Цвет верхней панели:' : 'Menu bar color:'}
                                                        </span>
                                                        <input
                                                            type="color"
                                                            className={styles.colorInput}
                                                            value={draft.menuBarColor || draft.accentColor || '#22a630'}
                                                            onChange={e => onUpdateDraft({menuBarColor: e.target.value})}
                                                        />
                                                        <button
                                                            type="button"
                                                            className={classNames(styles.btn, styles.btnSmall)}
                                                            onClick={() => onUpdateDraft({menuBarColor: ''})}
                                                        >
                                                            {isRu ? 'Как акцент' : 'Match accent'}
                                                        </button>
                                                    </div>
                                                </React.Fragment>
                                            )}

                                            <div className={styles.fieldRow}>
                                                <span className={styles.fieldLabel}>
                                                    {isRu ?
                                                        `Скругление элементов: ${draft.uiRoundness === '' ? 'по умолчанию' : `${draft.uiRoundness}px`}` :
                                                        `Corner roundness: ${draft.uiRoundness === '' ? 'default' : `${draft.uiRoundness}px`}`}
                                                </span>
                                                <input
                                                    type="range"
                                                    min="0"
                                                    max="18"
                                                    step="1"
                                                    value={draft.uiRoundness === '' ? 6 : draft.uiRoundness}
                                                    onChange={e => onUpdateDraft({uiRoundness: Number(e.target.value)})}
                                                />
                                                <button
                                                    type="button"
                                                    className={classNames(styles.btn, styles.btnSmall)}
                                                    onClick={() => onUpdateDraft({uiRoundness: ''})}
                                                >
                                                    {isRu ? 'Сбросить' : 'Reset'}
                                                </button>
                                            </div>

                                            <div className={styles.fontCard}>
                                                <div className={styles.fieldRow}>
                                                    <span className={styles.fieldLabel}>
                                                        {isRu ? 'Шрифт интерфейса:' : 'UI Font:'}
                                                    </span>
                                                    <select
                                                        className={styles.selectInput}
                                                        value={fontSelectValue}
                                                        onChange={this.handleFontSelectChange}
                                                        style={{flex: 1, minWidth: '180px'}}
                                                    >
                                                        <option value="">
                                                            {isRu ? 'По умолчанию (стандартный)' : 'Default'}
                                                        </option>
                                                        <optgroup label={isRu ? 'Встроенные шрифты UliBlock' : 'Built-in UliBlock fonts'}>
                                                            {THEME_FONT_PRESETS.bundled.map(font => (
                                                                <option key={font.value} value={font.value}>
                                                                    {isRu ? font.labelRu : font.labelEn}
                                                                </option>
                                                            ))}
                                                        </optgroup>
                                                        <optgroup label={isRu ? 'Системные шрифты' : 'System fonts'}>
                                                            {THEME_FONT_PRESETS.system.map(font => (
                                                                <option key={font.value} value={font.value}>
                                                                    {isRu ? font.labelRu : font.labelEn}
                                                                </option>
                                                            ))}
                                                        </optgroup>
                                                        <option value="__custom__">
                                                            {isRu ? 'Свой шрифт (название или файл)...' : 'Custom font (name or file)...'}
                                                        </option>
                                                    </select>
                                                    {(draft.fontFamily || draft.customFontDataUrl || this.state.customFontInputMode) && (
                                                        <button
                                                            type="button"
                                                            className={classNames(styles.btn, styles.btnSmall)}
                                                            onClick={() => {
                                                                this.setState({fontError: '', customFontInputMode: false});
                                                                onUpdateDraft({
                                                                    fontFamily: '',
                                                                    customFontDataUrl: '',
                                                                    customFontName: ''
                                                                });
                                                            }}
                                                        >
                                                            {isRu ? 'Сбросить' : 'Reset'}
                                                        </button>
                                                    )}
                                                </div>

                                                {isCustomFontSelected && (
                                                    <div className={styles.fieldRow}>
                                                        {!hasUploadedFont ? (
                                                            <input
                                                                type="text"
                                                                className={styles.textInput}
                                                                value={draft.fontFamily || ''}
                                                                onChange={e => onUpdateDraft({
                                                                    fontFamily: e.target.value,
                                                                    customFontDataUrl: '',
                                                                    customFontName: ''
                                                                })}
                                                                placeholder={isRu ?
                                                                    'Введите название шрифта (например: JetBrains Mono, Roboto)' :
                                                                    'Enter font name (e.g. JetBrains Mono, Roboto)'}
                                                            />
                                                        ) : (
                                                            <span className={styles.fontFileBadge}>
                                                                {isRu ? 'Файл шрифта:' : 'Font file:'} {draft.customFontName || 'custom'}
                                                            </span>
                                                        )}

                                                        <button
                                                            type="button"
                                                            className={classNames(styles.btn, styles.btnSmall)}
                                                            onClick={() => this.fontInputRef.current && this.fontInputRef.current.click()}
                                                        >
                                                            {isRu ? 'Загрузить файл (.ttf/.otf/.woff2)...' : 'Upload font (.ttf/.otf/.woff2)...'}
                                                        </button>
                                                        {hasUploadedFont && (
                                                            <button
                                                                type="button"
                                                                className={classNames(styles.btn, styles.btnSmall, styles.btnDanger)}
                                                                onClick={() => onUpdateDraft({
                                                                    customFontDataUrl: '',
                                                                    customFontName: ''
                                                                })}
                                                            >
                                                                {isRu ? 'Убрать файл' : 'Remove file'}
                                                            </button>
                                                        )}
                                                        <input
                                                            ref={this.fontInputRef}
                                                            type="file"
                                                            accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                                                            style={{display: 'none'}}
                                                            onChange={this.handleFontFile}
                                                        />
                                                    </div>
                                                )}

                                                {this.state.fontError && (
                                                    <div className={styles.errorNote}>{this.state.fontError}</div>
                                                )}

                                                <div
                                                    className={styles.fontPreview}
                                                    style={resolvedDraftFont.cssFontFamily ? {
                                                        fontFamily: resolvedDraftFont.cssFontFamily
                                                    } : undefined}
                                                >
                                                    {isRu ?
                                                        'Пример шрифта: Привет, UliBlock! · ABC abc 0123' :
                                                        'Font preview: Hello, UliBlock! · ABC abc 0123'}
                                                </div>

                                                <label className={styles.fieldRow}>
                                                    <input
                                                        type="checkbox"
                                                        checked={draft.applyFontToBlocks !== false}
                                                        onChange={e => onUpdateDraft({applyFontToBlocks: e.target.checked})}
                                                    />
                                                    <span style={{fontSize: '12.5px', fontWeight: 600}}>
                                                        {isRu ? 'Также применять шрифт к тексту блоков' : 'Also apply font to block text'}
                                                    </span>
                                                </label>
                                            </div>
                                        </div>
                                    )}

                                    {tab === 'wallpaper' && (
                                        <div className={styles.section}>
                                            <p className={styles.hint}>
                                                {isRu ?
                                                    'Фоновое изображение или живая анимация Lottie (.json / .lottie) отображается на рабочей области блоков, как обои в Telegram.' :
                                                    'Background image or live Lottie animation (.json / .lottie) rendered behind the block workspace.'}
                                            </p>

                                            <div
                                                className={styles.wallpaperPreview}
                                                style={!draft.wallpaperLottieData && draft.wallpaperDataUrl ? {
                                                    backgroundImage: `url("${draft.wallpaperDataUrl}")`,
                                                    backgroundSize: draft.wallpaperSize === 'repeat' ? 'auto' : draft.wallpaperSize,
                                                    backgroundRepeat: draft.wallpaperSize === 'repeat' ? 'repeat' : 'no-repeat'
                                                } : undefined}
                                            >
                                                {draft.wallpaperLottieData ? (
                                                    <React.Fragment>
                                                        <div
                                                            ref={this.lottiePreviewRef}
                                                            className={styles.lottiePreviewCanvas}
                                                            style={{
                                                                opacity: draft.wallpaperOpacity || 0.35,
                                                                filter: draft.wallpaperBlur ? `blur(${draft.wallpaperBlur}px)` : undefined
                                                            }}
                                                        />
                                                        <span className={styles.wallpaperBadge}>
                                                            {isRu ? '🎬 Живые обои Lottie' : '🎬 Live Lottie wallpaper'}
                                                            {draft.wallpaperLottieName ? ` · ${draft.wallpaperLottieName}` : ''}
                                                        </span>
                                                    </React.Fragment>
                                                ) : (
                                                    !draft.wallpaperDataUrl && (isRu ? 'Обои не выбраны' : 'No wallpaper selected')
                                                )}
                                            </div>

                                            {this.state.wallpaperError && (
                                                <div className={styles.errorNote}>{this.state.wallpaperError}</div>
                                            )}

                                            <div className={styles.fieldRow}>
                                                <button
                                                    type="button"
                                                    className={classNames(styles.btn, styles.btnPrimary)}
                                                    onClick={() => this.wallpaperInputRef.current && this.wallpaperInputRef.current.click()}
                                                >
                                                    {isRu ? 'Выбрать картинку или Lottie...' : 'Choose image or Lottie...'}
                                                </button>
                                                {(draft.wallpaperDataUrl || draft.wallpaperLottieData) && (
                                                    <button
                                                        type="button"
                                                        className={classNames(styles.btn, styles.btnDanger)}
                                                        onClick={() => {
                                                            this.setState({wallpaperError: ''});
                                                            onUpdateDraft({
                                                                wallpaperDataUrl: '',
                                                                wallpaperLottieData: null,
                                                                wallpaperLottieName: ''
                                                            });
                                                        }}
                                                    >
                                                        {isRu ? 'Убрать обои' : 'Remove wallpaper'}
                                                    </button>
                                                )}
                                                <input
                                                    ref={this.wallpaperInputRef}
                                                    type="file"
                                                    accept="image/*,.json,.lottie,application/json"
                                                    style={{display: 'none'}}
                                                    onChange={this.handleWallpaperFile}
                                                />
                                            </div>

                                            <div className={styles.fieldRow}>
                                                <span className={styles.fieldLabel}>
                                                    {isRu ? 'Яркость обоев:' : 'Wallpaper opacity:'} {Math.round((draft.wallpaperOpacity || 0.35) * 100)}%
                                                </span>
                                                <input
                                                    type="range"
                                                    min="0.05"
                                                    max="0.95"
                                                    step="0.05"
                                                    value={draft.wallpaperOpacity || 0.35}
                                                    onChange={e => onUpdateDraft({wallpaperOpacity: Number(e.target.value)})}
                                                />
                                            </div>

                                            <div className={styles.fieldRow}>
                                                <span className={styles.fieldLabel}>
                                                    {isRu ? 'Размытие:' : 'Blur:'} {draft.wallpaperBlur || 0}px
                                                </span>
                                                <input
                                                    type="range"
                                                    min="0"
                                                    max="20"
                                                    step="1"
                                                    value={draft.wallpaperBlur || 0}
                                                    onChange={e => onUpdateDraft({wallpaperBlur: Number(e.target.value)})}
                                                />
                                            </div>

                                            {draft.wallpaperLottieData && (
                                                <div className={styles.fieldRow}>
                                                    <span className={styles.fieldLabel}>
                                                        {isRu ? 'Скорость Lottie:' : 'Lottie speed:'} {(draft.wallpaperLottieSpeed || 1).toFixed(2)}x
                                                    </span>
                                                    <input
                                                        type="range"
                                                        min="0.25"
                                                        max="2.5"
                                                        step="0.25"
                                                        value={draft.wallpaperLottieSpeed || 1}
                                                        onChange={e => onUpdateDraft({wallpaperLottieSpeed: Number(e.target.value)})}
                                                    />
                                                </div>
                                            )}

                                            <div className={styles.fieldRow}>
                                                <span className={styles.fieldLabel}>
                                                    {isRu ? 'Режим заполнения:' : 'Sizing mode:'}
                                                </span>
                                                <select
                                                    className={styles.selectInput}
                                                    value={draft.wallpaperSize || 'cover'}
                                                    onChange={e => onUpdateDraft({wallpaperSize: e.target.value})}
                                                >
                                                    <option value="cover">{isRu ? 'Заполнить экран (cover)' : 'Fill screen (cover)'}</option>
                                                    <option value="contain">{isRu ? 'Вписать целиком (contain)' : 'Fit inside (contain)'}</option>
                                                    <option value="repeat">{isRu ? 'Плитка / паттерн (repeat)' : 'Tile / pattern (repeat)'}</option>
                                                </select>
                                            </div>
                                        </div>
                                    )}

                                    {tab === 'icons' && (
                                        <div className={styles.section}>
                                            <p className={styles.hint}>
                                                {isRu ?
                                                    'Задайте собственные PNG / SVG / GIF иконки для кнопок управления редактора.' :
                                                    'Set custom PNG / SVG / GIF icons for the editor control buttons.'}
                                            </p>
                                            <div className={styles.iconGrid}>
                                                {iconSlots.map(slot => {
                                                    const currentSrc = draft.icons && draft.icons[slot.key];
                                                    return (
                                                        <div key={slot.key} className={styles.iconCard}>
                                                            <div className={styles.iconThumb}>
                                                                {currentSrc ? (
                                                                    <img src={currentSrc} alt={slot.label} />
                                                                ) : (
                                                                    <span style={{fontSize: '11px', opacity: 0.6}}>
                                                                        {isRu ? 'Авто' : 'Auto'}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className={styles.iconInfo}>
                                                                <span className={styles.iconName}>{slot.label}</span>
                                                                <div className={styles.iconBtns}>
                                                                    <button
                                                                        type="button"
                                                                        className={classNames(styles.btn, styles.btnSmall)}
                                                                        onClick={() => this.iconInputRefs[slot.key].current && this.iconInputRefs[slot.key].current.click()}
                                                                    >
                                                                        {isRu ? 'Выбрать' : 'Choose'}
                                                                    </button>
                                                                    {currentSrc && (
                                                                        <button
                                                                            type="button"
                                                                            className={classNames(styles.btn, styles.btnSmall, styles.btnDanger)}
                                                                            onClick={() => {
                                                                                const next = Object.assign({}, draft.icons, {[slot.key]: ''});
                                                                                onUpdateDraft({icons: next});
                                                                            }}
                                                                        >
                                                                            {isRu ? 'Сброс' : 'Reset'}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                                <input
                                                                    ref={this.iconInputRefs[slot.key]}
                                                                    type="file"
                                                                    accept="image/*"
                                                                    style={{display: 'none'}}
                                                                    onChange={this.handleIconFile(slot.key)}
                                                                />
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {tab === 'css' && (
                                        <div className={styles.section}>
                                            <p className={styles.hint}>
                                                {isRu ?
                                                    'Этот CSS подключается в самом конце <head> и применяется поверх всех стилей редактора.' :
                                                    'This CSS is injected at the end of <head> and overrides editor styles.'}
                                            </p>
                                            <div className={styles.fieldRow}>
                                                <button
                                                    type="button"
                                                    className={classNames(styles.btn, styles.btnPrimary)}
                                                    onClick={() => this.cssInputRef.current && this.cssInputRef.current.click()}
                                                >
                                                    {isRu ? 'Загрузить .css файл...' : 'Load .css file...'}
                                                </button>
                                                {draft.customCss && (
                                                    <button
                                                        type="button"
                                                        className={classNames(styles.btn, styles.btnDanger)}
                                                        onClick={() => onUpdateDraft({customCss: ''})}
                                                    >
                                                        {isRu ? 'Очистить CSS' : 'Clear CSS'}
                                                    </button>
                                                )}
                                                <input
                                                    ref={this.cssInputRef}
                                                    type="file"
                                                    accept=".css,text/css"
                                                    style={{display: 'none'}}
                                                    onChange={this.handleCssFile}
                                                />
                                            </div>
                                            <textarea
                                                className={styles.cssTextarea}
                                                value={draft.customCss || ''}
                                                onChange={e => onUpdateDraft({customCss: e.target.value})}
                                                placeholder={isRu ?
                                                    '/* Например:\n[class*="menu-bar_menu-bar_"] {\n  background: linear-gradient(90deg, #1b8c27, #0b5a8a) !important;\n}\n*/' :
                                                    '/* Example:\n[class*="menu-bar_menu-bar_"] {\n  background: linear-gradient(90deg, #1b8c27, #0b5a8a) !important;\n}\n*/'}
                                                spellCheck={false}
                                            />
                                        </div>
                                    )}

                                    <div className={styles.footerBar}>
                                        <div className={styles.footerGroup}>
                                            <button
                                                type="button"
                                                className={styles.btn}
                                                onClick={onDuplicateTheme}
                                            >
                                                {isRu ? 'Дублировать' : 'Duplicate'}
                                            </button>
                                            <button
                                                type="button"
                                                className={styles.btn}
                                                onClick={onExportTheme}
                                            >
                                                {isRu ? 'Экспорт .json' : 'Export .json'}
                                            </button>
                                            <button
                                                type="button"
                                                className={classNames(styles.btn, styles.btnDanger)}
                                                onClick={onDeleteTheme}
                                            >
                                                {isRu ? 'Удалить' : 'Delete'}
                                            </button>
                                        </div>

                                        <div className={styles.footerGroup}>
                                            <button
                                                type="button"
                                                className={classNames(styles.btn, styles.btnPrimary)}
                                                onClick={onApplyTheme}
                                            >
                                                {isRu ? 'Сохранить и применить' : 'Save & Apply'}
                                            </button>
                                        </div>
                                    </div>
                                </React.Fragment>
                            )}

                            {statusMessage && <div className={styles.statusNote}>{statusMessage}</div>}
                            {errorMessage && <div className={styles.errorNote}>{errorMessage}</div>}
                        </div>
                    </div>
                </div>
            </Modal>
        );
    }
}

ThemeEditorModalComponent.propTypes = {
    isRu: PropTypes.bool,
    themes: PropTypes.arrayOf(PropTypes.object).isRequired,
    activeThemeId: PropTypes.string,
    selectedThemeId: PropTypes.string,
    draft: PropTypes.object,
    statusMessage: PropTypes.string,
    errorMessage: PropTypes.string,
    onClose: PropTypes.func.isRequired,
    onSelectTheme: PropTypes.func.isRequired,
    onCreateTheme: PropTypes.func.isRequired,
    onDuplicateTheme: PropTypes.func.isRequired,
    onDeleteTheme: PropTypes.func.isRequired,
    onUpdateDraft: PropTypes.func.isRequired,
    onApplyTheme: PropTypes.func.isRequired,
    onResetDefaultTheme: PropTypes.func.isRequired,
    onExportTheme: PropTypes.func.isRequired,
    onImportThemeJson: PropTypes.func.isRequired
};

export default ThemeEditorModalComponent;
