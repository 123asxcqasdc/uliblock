# CHANGES.md — Отличия UliBlock от upstream TurboWarp

Этот документ фиксирует все изменения, внесённые в **UliBlock** относительно upstream-версий:
- **`TurboWarp/desktop`**: `v1.17.1` + синхронизация `master` до коммита `7eb36d3662`
- **`TurboWarp/scratch-gui`**: ветка `develop` (синхронизирована до коммита `3f6dae284e`, вендоринг в `packages/scratch-gui`)

История коммитов разбита строго по фазам (`Phase 0` – `Phase 7`) для упрощения аудита и редкой синхронизации багфиксов/крупных обновлений из upstream.

---

## Phase 0 — Инициализация репозитория и брендинг UliBlock

- `src-main/brand.js`: переименован продукт в `UliBlock` (`APP_NAME = 'UliBlock'`, `PACKAGER_NAME = 'UliBlock Packager'`).
- `package.json`: `name: "uliblock"`, `version: "1.0.0"`, `appId: "ru.c6t.uli.uliblock"`, `productName: "UliBlock"`, ссылки `homepage`/`repository`/`bugs` на `https://github.com/123asxcqasdc/uliblock`.
- `art/icon.svg`, `art/icon.png`, `art/rich-presence-icon.png`, `build/512x512.png`, `build/icon.ico`, `build/installerSidebar.bmp`: фирменная зелёная иконка блока UliBlock с белой буквой «U».
- `linux-files/ru.c6t.uli.uliblock.{desktop,mime.xml,metainfo.xml}`: заменены upstream-файлы `org.turbowarp.TurboWarp.*`.
- `src-main/entrypoint.js`, `src-main/menu-bar.js`, `src-renderer/about/about.html`: обновлён бренд, добавлена ссылка на исходный код на GitHub, полная атрибуция upstream-проектов и предупреждение о политике безопасности расширений.

## Phase 1 — Политика безопасности расширений (без подтверждения, `unsandboxed`)

- `src-renderer-webpack/editor/gui/desktop-hoc.jsx`:
  - В `securityManager` переопределены:
    - `canLoadExtensionFromProject: async () => true` — отключает модальное подтверждение при загрузке любых внешних расширений;
    - `getSandboxMode: () => 'unsandboxed'` — запускает все пользовательские расширения без песочницы.
  - Ссылка на исходный код редактора обновлена на `https://github.com/123asxcqasdc/uliblock`.
  - Контракт `TWSecurityManagerComponent` проверен в `packages/scratch-gui/src/containers/tw-security-manager.jsx`.

## Phase 2 — Встроенная галерея расширений сообщества с офлайн-кэшем на диск

- `src-main/extension-cache.js` *(новый файл)*:
  - Управление каталогом `https://123asxcqasdc.github.io/turbowarp-extensions/extensions.json` (482 объединённых / 923 исходных расширения из 12 галерей) и кэшем на диске в `<userData>/uliblock-extensions-cache/` (`index.json`, `cache-manifest.json`, `scripts/<sha256>.js`, `images/<sha256>.<ext>`).
  - Функции кэширования одного расширения, фонового кэширования, массового предкэширования и очистки кэша, а также сопоставление `https://...` URL → локальный кэш.
- `src-main/protocols.js`: зарегистрирован внутренний протокол `uliblock-ext-cache://` для безопасной выдачи кэшированных скриптов расширений и их превью из `<userData>/uliblock-extensions-cache/`.
- `src-main/windows/project-running-window.js`, `src-main/windows/packager.js`:
  - В `onBeforeRequest` наряду с существующим редиректом `https://extensions.turbowarp.org/*` → `tw-extensions://` добавлен прозрачный редирект кэшированных расширений сообщества → `uliblock-ext-cache://`.
  - Внутри `.sb3` всегда сохраняются исходные `https://...` URL; офлайн-работа обеспечена автоматически как в редакторе, так и в Packager.
- `src-main/windows/editor.js`, `src-preload/editor.js`: добавлен IPC-мост `community-gallery:*` (`get-catalog`, `refresh-catalog`, `cache-extension`, `get-cached-urls`, `clear-cache`, `open-external`, и др.).
- `src-renderer-webpack/editor/gui/community-gallery-modal.{jsx,css}` *(новые файлы)* и `src-renderer-webpack/editor/gui/desktop-hoc.jsx`:
  - Полнофункциональное модальное окно галереи сообщества (поиск, 14 категорий, фильтр по 12 исходным галереям, фильтр по кэшированным, сортировка, режимы «Сетка / Компактный», выбор варианта расширения из нескольких галерей, загрузка по URL / из файла / из кода, статус онлайн/офлайн и управление кэшем).
  - **Обязательное отображение автора и исходной галереи** в каждой карточке, в списке вариантов и в подробном окне расширения.
  - Точки входа: пункт в верхнем меню «Расширения» и глобальный вызов `window.__ULIBLOCK_OPEN_COMMUNITY_GALLERY__` из встроенной библиотеки расширений.

## Phase 3 — Монорепозиторий `packages/scratch-gui` и кастомный экран загрузки

- `packages/scratch-gui/`: вендоринг `TurboWarp/scratch-gui` (`04f927e15076ed8cc38e449b356342e0258c5108`) внутрь репозитория (без `.git`, тестов и неиспользуемых медиафайлов туториалов).
- `package.json`, `webpack.config.cjs`:
  - `"scratch-gui": "file:./packages/scratch-gui"`;
  - добавлен `NODE_OPTIONS=--openssl-legacy-provider` в скрипты `webpack:*` для совместимости Webpack 4 с Node 22+;
  - `webpack.config.cjs` разрешает `scratch-gui`, `scratch-gui/src`, `scratch-render-fonts` и high-contrast медиа из `packages/scratch-gui`.
- `packages/scratch-gui/src/lib/brand.js`: `APP_NAME = 'UliBlock'`.
- `packages/scratch-gui/src/components/loader/{uliblock-logo.svg,loader.jsx,loader.css}` и `src-renderer-webpack/editor/gui/gui.html`: кастомная зелёная анимация запуска приложения и загрузки проектов в стиле UliBlock.
- `packages/scratch-gui/src/lib/libraries/extensions/index.jsx`, `packages/scratch-gui/src/containers/extension-library.jsx`: добавлена карточка `🐌 Галерея сообщества UliBlock` в начало библиотеки расширений (все встроенные Scratch и официальные TurboWarp расширения сохранены без изменений).

## Phase 4 — Удаление встроенной библиотеки ассетов

- `scripts/library-files.json`: очищен до `[]` (скрипт `scripts/download-library-files.mjs` создаёт пустую папку `dist-library-files/` — экономия ~50+ МБ и отсутствие сетевых загрузок ассетов при сборке).
- `packages/scratch-gui/src/lib/libraries/{sprites,costumes,backdrops,sounds}.json`: очищены до `[]`.
- `packages/scratch-gui/src/components/sprite-selector/sprite-selector.jsx`, `packages/scratch-gui/src/components/stage-selector/stage-selector.jsx`, `packages/scratch-gui/src/containers/{stage-selector,costume-tab,sound-tab,target-pane}.jsx`:
  - Убраны пункты «Выбрать из библиотеки» и «Сюрприз» из меню добавления спрайтов, костюмов, фонов и звуков.
  - Основная кнопка действия сразу открывает рисование (спрайт/костюм/фон) или запись (звук); в всплывающем меню оставлены только локальные действия («Нарисовать», «Загрузить», «Записать»).
  - Обработчики `handleSurprise*` защищены от пустых массивов библиотек.
  - Дефолтный проект и пустые ассеты используют только встроенный `cd21514d0531fdffb22204e0ec5ed84a.svg`.

## Phase 5 — Интеграция `PenguinMod-Paint` и расширенного набора шрифтов

- `packages/scratch-gui/package.json`: зависимость `"scratch-paint"` переключена на `"github:PenguinMod/PenguinMod-Paint#develop"` (ревизия `37f65d73e7641236011dadc5def14964d5f404ae`).
- `packages/scratch-gui/src/lib/tw-scratch-render-fonts/`:
  - Добавлены 7 дополнительных шрифтов из `PenguinMod/penguinmod-render-fonts` (`MopedLike`, `Archivo`, `Archivo Black`, `Bits and Bytes`, `Comic`, `Playful`, `Technological`) вместе со всеми файлами лицензий (`Archivo-License.txt`, `BadComic-License.txt`, `PressStart2P-License.txt`, `QTKooperLicense.txt`, `freecam-v2-info.txt`, `PENGUINMOD-FONTS-LICENSE.txt`).
  - В `index.js` зарегистрированы все 14 шрифтов (7 шрифтов TurboWarp + 7 шрифтов PenguinMod).
- `webpack.config.cjs`: расширено правило `file-loader` для поддержки `.ttf` и `.otf`.
- `packages/scratch-gui/src/generated/microbit-hex-url.cjs`, `packages/scratch-gui/src/lib/microbit-update.js`, `packages/scratch-gui/.gitignore`: добавлена лёгкая заглушка `null` для необязательного 1.8 МБ образа прошивки micro:bit, чтобы офлайн- и CI-сборки не зависели от внешнего `packagerdata.turbowarp.org`.

## Phase 6 — Сборка и CI/CD (только Windows NSIS и Linux AppImage / `.deb`)

- `package.json`, `release-automation/build.mjs`: оставлены только цели Windows (`nsis`, `x64`) и Linux (`deb`, `appimage`, `x64`/`arm64`).
- Удалены файлы неподдерживаемых платформ и магазинов: `build/appx/`, `build/entitlements.*.plist`, `build/icon.icns`, `release-automation/linux.sh`, `store-listings/`, `debian/`.
- `release-automation/patch-electron-builder.cjs`: исправлен путь к `linux-files/ru.c6t.uli.uliblock.mime.xml`.
- `src-main/update-checker.js`, `release-automation/build.mjs`: отключена проверка обновлений против `desktop.turbowarp.org/version.json`.
- `src-renderer-webpack/editor/error/error-container-hoc.jsx`, `scripts/generate-changelogs.mjs`: ссылки на баг-трекер и релизы переведены на `123asxcqasdc/uliblock`.
- `.github/workflows/{build-auto.yml,build.yml,release.yml}`: переписаны под Windows NSIS + Linux AppImage/`.deb` и автоматическую публикацию в GitHub Releases репозитория.
- `scripts/linux-deb-installer/{uliblock-deb-installer.py,build-deb-installer-appimage.sh}`: добавлена сборка единого лёгкого AppImage-установщика (`UliBlock-Installer-linux-*.AppImage`, ~1 МБ) с графическим мастером (GTK3 с фолбэком на `zenity`/CLI), который скачивает актуальный `.deb` пакет UliBlock с GitHub Releases и устанавливает его в систему через `pkexec apt-get install`.

- `src-main/settings.js`, `src-main/migrate.js`: добавлен маркер `appBrand: 'uliblock'` для предотвращения ложного предупреждения «Понижение не поддерживается» при переходе с профиля TurboWarp (`1.18.0`), ссылки в окне миграции переведены на `github.com/123asxcqasdc/uliblock/releases`.
- `packages/scratch-gui/src/lib/themes/{accent/green.js,index.js}`, `packages/scratch-gui/src/components/menu-bar/tw-theme-accent.jsx`: добавлена зелёная акцентная тема в цветах иконки (`#22a630` / `#177421`) и установлена по умолчанию (`ACCENT_DEFAULT = ACCENT_GREEN`).
- `packages/scratch-gui/src/addons/addons/{debugger,vol-slider,mouse-pos,remove-sprite-confirm,variable-manager,hide-new-variables,disable-stage-drag-select}/_manifest_entry.js`: включены по умолчанию 7 аддонов (Отладчик, Слайдер громкости проекта, Mouse position display, Подтверждение удаления спрайтов, Менеджер переменных, Скрывать новые переменные, Неперетаскиваемые спрайты в редакторе) с возможностью отключения в настройках.
- `src-renderer/packager/standalone.html`, `scripts/packager.json`, `scripts/download-packager.mjs`: встроен кастомный упаковщик `Uli Packager` (`uli-packager-standalone-3.13.0.html`).

## Phase 7 — Документация, лицензии и финальная проверка

- Обновлён `README.md` (описание UliBlock, предупреждение о безопасности, инструкции по сборке, таблица лицензий и атрибуции).
- Создан `CHANGES.md` с полной картой отличий от upstream.
- Подтверждена сохранность `LICENSE` (GPL-3.0) и лицензий сторонних компонентов.

## v1.1.1 — Обновление упаковщика, дефолтная улитка и сайт GitHub Pages

- `package.json`, `package-lock.json`: версия обновлена до `1.1.1`.
- `src-renderer/packager/standalone.html`, `scripts/packager.json`: обновлён встроенный упаковщик `Uli Packager`.
- `packages/scratch-gui/src/lib/default-project/{uli-snail.svg,index.js,project-data.js}`: дефолтный костюм спрайта в новом проекте заменён на улитку UliBlock (`e917772c290cfff2d8ee776e84de7985.svg`, центр вращения `62.00 : 53.84`).
- `docs/{index.html,screenshot.png,icon.svg,favicon.ico,snail.svg,.nojekyll}`, `.github/workflows/pages.yml`: создан сайт UliBlock для GitHub Pages (`https://123asxcqasdc.github.io/uliblock/`) с интерактивным подбором сборки (Windows / Linux с выбором архитектуры и дистрибутива; для Debian/Ubuntu выдаётся только лёгкий AppImage-установщик).

## v1.2.0 — Автообновление, редактор тем, координатная сетка и исправление установщика

- `package.json`, `package-lock.json`, `docs/index.html`: версия обновлена до `1.2.0`.
- `scripts/linux-deb-installer/uliblock-deb-installer.py`:
  - Исправлен цвет текста на зелёной кнопке `.uli-primary` в KDE/Breeze (`button.uli-primary label { color: #ffffff; }` с приоритетом `STYLE_PROVIDER_PRIORITY_USER`).
  - Добавлен запасной поиск последнего тега через редирект `/releases/latest` (без лимитов GitHub API).
  - Добавлен флаг `-autoupdate` (и `--wait-pid`): при запуске из автообновления ставит пакет без лишних подтверждений (оставляя только запрос пароля администратора) и автоматически запускает обновлённый UliBlock; при ручном запуске по-прежнему ждёт нажатия кнопки.
- `src-main/{update-checker.js,auto-updater.js,windows/update.js,protocols.js}`, `src-preload/update.js`, `src-renderer/update/update.html`:
  - Включена проверка обновлений при каждом входе в редактор через `https://github.com/123asxcqasdc/uliblock/releases/latest`.
  - При согласии на обновление UliBlock скачивает установщик, закрывает все свои окна/процессы и запускает его в автоматическом режиме (`-autoupdate` на Linux, `/S` на Windows).
- `packages/scratch-gui/src/{lib/themes/uli-custom-themes.js,lib/themes/guiHelpers.js,components/menu-bar/uli-theme-editor-menu-item.jsx,components/menu-bar/settings-menu.jsx,components/uli-theme-editor/*,containers/uli-theme-editor-modal.jsx,reducers/modals.js}`:
  - Добавлена кнопка **«Редактор тем»** рядом с выбором акцентного цвета: создание/переключение/импорт/экспорт тем, свой акцентный цвет и цвет шапки, фоновые обои редактора (яркость, размытие, режим заполнения), кастомные иконки элементов управления и пользовательский CSS поверх всех стилей.
- `packages/scratch-gui/src/lib/default-project/{xy-grid.png,index.js,project-data.js}`:
  - Добавлена координатная сетка `xy-grid` вторым фоном нового проекта по умолчанию (первый белый фон остаётся активным).

## v1.2.1 — Обновление Uli Packager и исправление флага `-autoupdate`

- `package.json`, `package-lock.json`, `docs/index.html`: версия обновлена до `1.2.1`.
- `src-renderer/packager/standalone.html`, `scripts/packager.json`: обновлён встроенный упаковщик `Uli Packager`.
- `scripts/linux-deb-installer/uliblock-deb-installer.py`: добавлена поддержка флага `-autoupdate` (в дополнение к `--auto` / `--auto-update`), передаваемого автообновителем UliBlock.

## v1.2.2 — Зелёная тема редактора костюмов PenguinMod-Paint

- `scripts/patch-penguinmod-paint.cjs`, `webpack.config.cjs`, `package.json`: при сборке `PenguinMod-Paint` автоматически заменяет фирменные голубые цвета и 34 SVG-иконки инструментов на зелёную палитру UliBlock (`#22a630` / `#177421`) и подключает CSS-переменные активной темы.

## v1.3.0 — Windows MSI-установщик и SB3 Explorer

- `package.json`, `release-automation/{build.mjs,patch-electron-builder.cjs}`, `.github/workflows/release.yml`, `src-main/auto-updater.js`:
  - Добавлена сборка Windows `.msi` (`oneClick: true`, `perMachine: true` со строгим `ALLUSERS=1` через патч `MsiTarget.prototype.writeManifest`) со стандартным прогресс-баром Windows Installer и без лишних диалогов; NSIS `.exe` сохранён в релизных артефактах для совместимости автообновления с `v1.2.x`.
  - Автообновитель на Windows скачивает `.msi`, запускает `msiexec.exe /i ... /passive` и перезапускает установленный `UliBlock.exe`.
- `packages/scratch-gui/src/{lib/uli-sb3-explorer.js,containers/uli-sb3-explorer-modal.jsx,components/uli-sb3-explorer/*,components/menu-bar/menu-bar.jsx,reducers/modals.js,containers/gui.jsx,components/gui/gui.jsx}`:
  - Добавлен **SB3 Explorer** в меню «Файл» — виртуальный файловый проводник по содержимому проекта (например, `/snail/res/costumes/happy.svg`), предпросмотр картинок/звуков/JSON/кода расширений и выборочный экспорт (отмеченные элементы, только костюмы/фоны, только звуки, отдельные спрайты `.sprite3`, только расширения, всё дерево в ZIP).

## v1.3.1 — Сворачивание папок и папки TurboWarp в SB3 Explorer

- `packages/scratch-gui/src/{lib/uli-sb3-explorer.js,containers/uli-sb3-explorer-modal.jsx,components/uli-sb3-explorer/sb3-explorer-modal.{jsx,css}}`:
  - В левом дереве добавлено сворачивание/разворачивание папок (`▸`/`▾`, двойной клик, кнопки `+`/`−` для всего дерева и автоматическое раскрытие предков при переходе).
  - Добавлена поддержка папок TurboWarp (`Папка//Спрайт` и `Папка//Ресурс`) в дереве проводника, предпросмотре и экспорте `.sprite3`/ZIP.

## v1.3.2 — RPM-пакет для Fedora, автообновление на Windows без cmd и только MSI

- `package.json`, `release-automation/build.mjs`, `.github/workflows/release.yml`:
  - Добавлена сборка `.rpm` для Linux (x64 и arm64, с установкой `rpm` и `xz-utils` в CI).
  - Полностью отключена сборка и загрузка Windows `.exe` (NSIS) — для Windows выпускается только `.msi`.
- `scripts/linux-deb-installer/uliblock-deb-installer.py`:
  - Добавлено автоопределение дистрибутивов на базе `.rpm` (Fedora, RHEL, openSUSE и др.) и установка `.rpm` пакетов через `dnf` / `zypper` / `yum` / `rpm` с проверкой сигнатуры и передачей флагов `--rpm` / `--deb`.
- `src-main/auto-updater.js`:
  - На Windows путь к скачанному `.msi` записывается в `update-path.txt`, а запуск ожидания и `msiexec.exe /i ... /passive` выполняется через `wscript.exe` (`run-autoupdate.vbs`), полностью без окна командной строки `cmd.exe`.

## v1.4.0 — Отправка скриптов нескольким спрайтам и тихая очистка проекта

- `packages/scratch-gui/src/{lib/uli-send-script.js,containers/uli-send-script-modal.jsx,components/uli-send-script/*,containers/blocks.jsx}`:
  - В контекстное меню блока/скрипта (ПКМ) добавлен пункт **«Отправить»** — открывает окно выбора сразу нескольких спрайтов и/или сцены (с поиском, иконками, поддержкой папок TurboWarp, выбором «весь скрипт» / «от выбранного блока», разрешением конфликтов локальных переменных и размещением без наложения).
- `packages/scratch-gui/src/{lib/uli-project-cleanup.js,containers/uli-cleanup-modal.jsx,components/uli-cleanup/*,addons/addons/editor-devtools/DevTools.js,components/menu-bar/menu-bar.jsx}`:
  - В меню «Правка» и в контекстное меню рабочей области добавлена глобальная **«Очистка кода (все спрайты)...»**: удаляет скрипты без шапки, пустые шапки без кода, неиспользуемые локальные переменные и списки, и запускает «Очистить блоки +» во всех спрайтах и на сцене.
  - В «Очистить блоки +» (`editor-devtools`) и глобальной очистке полностью убраны всплывающие `confirm()`-вопросы про неиспользуемые сенсоры и локальные переменные/списки, а самые длинные скрипты автоматически перемещаются направо.

## v1.4.1 — Обновлённый список источников в Галерее расширений

- `src-renderer-webpack/editor/gui/community-gallery-modal.jsx`:
  - В список источников «Галереи расширений UliBlock» добавлены новые источники из `123asxcqasdc/turbowarp-extensions`: **⚡ ElectraMod** (`https://electramod-extensions-gallery.vercel.app/`) и **🐈 Gaia’s Gallery** (`https://github.com/gaiawindwave90/gaias-gallery`).
  - Добавлено безопасное отображение и сортировка любых новых/неизвестных источников, если они появятся в будущем каталоге `extensions.json`.

## v1.5.0 — Исправление ошибки `isDisposed is not a function` при очистке проекта

- `packages/scratch-gui/src/lib/uli-project-cleanup.js`:
  - Исправлена ошибка `t.isDisposed is not a function` при запуске глобальной очистки проекта (`scratch-blocks` не имеет метода `block.isDisposed()` — вместо этого удалённость блока определяется по `!block.workspace` с обратной совместимостью с `isDisposed()`).
  - Добавлена дополнительная защита при измерении комментариев к блокам, чтобы редкие нестандартные комментарии не прерывали очистку больших проектов.

## v1.5.1 — Раскладка скриптов по горизонтальной ширине (по 5 в колонке, широкие в конце)

- `packages/scratch-gui/src/lib/uli-project-cleanup.js`, `packages/scratch-gui/src/components/uli-cleanup/cleanup-modal.jsx`:
  - В `getOrderedTopBlockColumns` скрипты сортируются по **горизонтальной длине (ширине)** с учётом комментариев и раскладываются по **5 скриптов в каждой колонке**.
  - Достаточно широкие скрипты (`width >= 600`) автоматически переносятся в **последнюю правую колонку** (где их может быть больше 5), чтобы в середине не появлялись растянутые по ширине колонки.

## v1.6.0 — Живые Lottie-обои, отложенное обновление и Улитка-уборщик

- **Живые обои в формате Lottie (`lottie-web`)**:
  - В редактор тем (`packages/scratch-gui/src/lib/themes/uli-custom-themes.js`, `theme-editor-modal.jsx`) добавлена загрузка живых обоев формата `.json` и `.lottie` (распаковка `.lottie`-архивов через `@turbowarp/jszip`), настройка скорости воспроизведения (`0.25x`–`2.5x`), прозрачности, размытия и режима масштабирования, а также живой анимированный предпросмотр и SVG-рендеринг на фоне редактора.
- **Отложенное обновление «Обновить после работы»**:
  - В окно обновлений (`src-main/windows/update.js`, `src-preload/update.js`, `src-renderer/update/update.html`, `src-main/auto-updater.js`, `src-main/index.js`, `scripts/linux-deb-installer/uliblock-deb-installer.py`) добавлена кнопка «Обновить после работы»: сразу начинает скачивать установщик в фоне и запускает установку автоматически только после полного закрытия всех окон UliBlock (с флагом `--no-relaunch` для тихой установки без принудительного перезапуска).
- **Улитка-уборщик в очистке проекта**:
  - В `packages/scratch-gui/src/components/uli-cleanup/cleanup-modal.jsx` и `uli-cleanup-modal.jsx` все галочки параметров очистки скрыты в кнопку «⚙ Настройки», а по умолчанию отображается иллюстрация улитки-уборщика (`ulitka-uborchic.svg`).
- **Костюм «Улитка» в меню костюмов**:
  - В `packages/scratch-gui/src/containers/costume-tab.jsx` в меню добавления костюма добавлен пункт «Улитка», добавляющий стандартный векторный костюм улитки UliBlock (`uli-snail.svg`).

## v1.6.1 — Полная поддержка английского языка в интерфейсе UliBlock

- **Полная локализация всех собственных модулей UliBlock на английский язык (RU для `ru*`, EN для остальных локалей)**:
  - **Автообновление и окно обновления**: `src-main/auto-updater.js`, `src-main/windows/update.js`, `src-renderer/update/update.html`.
  - **Галерея расширений сообщества и библиотека расширений**: `src-renderer-webpack/editor/gui/desktop-hoc.jsx`, `src-renderer-webpack/editor/gui/community-gallery-modal.jsx`, `packages/scratch-gui/src/lib/libraries/extensions/index.jsx`, `packages/scratch-gui/src/containers/extension-library.jsx`.
  - **Редактор тем и живые Lottie-обои**: `packages/scratch-gui/src/components/menu-bar/uli-theme-editor-menu-item.jsx`, `packages/scratch-gui/src/containers/uli-theme-editor-modal.jsx`, `packages/scratch-gui/src/components/uli-theme-editor/theme-editor-modal.jsx`, `packages/scratch-gui/src/lib/themes/uli-custom-themes.js`.
  - **SB3 Explorer**: `packages/scratch-gui/src/lib/uli-sb3-explorer.js`, `packages/scratch-gui/src/containers/uli-sb3-explorer-modal.jsx`, `packages/scratch-gui/src/components/uli-sb3-explorer/sb3-explorer-modal.jsx`.
  - **Улитка-уборщик и отправка скриптов**: `packages/scratch-gui/src/lib/uli-project-cleanup.js`, `packages/scratch-gui/src/containers/uli-cleanup-modal.jsx`, `packages/scratch-gui/src/lib/uli-send-script.js`, `packages/scratch-gui/src/containers/uli-send-script-modal.jsx`.

## v1.16.0 — Редактор кастомных многоцветных градиентов (`paint-gradient-maker` из PenguinMod)

- **Портирован и адаптирован аддон `paint-gradient-maker` (`packages/scratch-gui/src/addons/addons/paint-gradient-maker/`)**:
  - Зарегистрирован в `addons.js`, `generated/addon-entries.js`, `generated/addon-manifests.js` и переведён на русский в `addons-l10n-settings/ru.json` (`enabledByDefault: true`).
  - Добавляет кнопку кастомного градиента (`+`) в панель выбора типа градиента (`color-picker_gradient-picker-row_`) векторного редактора костюмов и модальное окно **Редактор градиента** (линейный / радиальный градиент, произвольное количество цветовых точек, перетаскивание позиции, альфа-канал, настройка угла в градусах).
  - Адаптирован под ленивую загрузку `scratch-paint` через `addon.tab.traps.getPaper()`, CSP-безопасные CSS-классы с переменными темы UliBlock (`--looks-secondary`, `--ui-modal-background`, `--input-background`, `--text-primary` и др.), локализацию RU/EN и исправление багов оригинала (индексы стопов при удалении, инициализация цвета `<input type="color">`, округление угла, сброс свотчей и защита от пустого `gradRow`).

## v1.13.0 — Плавный зум в костюмах и новая двухэтапная анимация загрузки

- **Плавный зум в редакторе костюмов (`scripts/patch-penguinmod-paint.cjs` → `scratch-paint`: `helper/view.js`, `containers/paint-editor.jsx`, `containers/scrollable-canvas.jsx`, `containers/paper-canvas.jsx`)**:
  - Приближение/отдаление по кнопкам `+`, `-`, сброс `=` и `Ctrl/Cmd + колесо мыши` (или pinch на тачпаде) теперь анимируются плавно с логарифмической интерполяцией (`requestAnimationFrame`) и сохранением точки под курсором / центром выделения.
  - Прокрутка, перетаскивание полос, переключение костюма и режим сниженной анимации (`uli-no-animations` / `prefers-reduced-motion`) корректно останавливают или пропускают анимацию.
- **Новая двухэтапная анимация загрузки редактора и проекта (`src-renderer-webpack/editor/gui/gui.html`, `src-renderer-webpack/editor/gui/index.jsx`, `packages/scratch-gui/src/components/gui/gui.jsx`, `packages/scratch-gui/src/components/loader/loader.{jsx,css}`)**:
  - **Этап 1 (загрузка редактора)**: на зелёном фоне `#22a630` логотип UliBlock собирается в центре из 16 квадратных кусочков пазла; прогресс сборки синхронизируется с реальными этапами загрузки редактора (инициализация HTML/DOM, выполнение бандла `index.js`, монтирование React/Redux/VM, аддоны и шрифты), а к моменту завершения сборки редактор гарантированно загружен.
  - **Этап 2 (загрузка / создание проекта)**: логотип остаётся точно в центре экрана, фон плавно меняется на цвет установленной темы (или остаётся зелёным `#22a630`, если выбрана стандартная тема по умолчанию), под логотипом появляется надпись «Создать проект» / «Загрузка проекта», а снизу экрана во всю ширину плавно выезжает полоса прогресса с текстом статуса загрузки ресурсов.

## v1.12.10 — Синхронизация с upstream TurboWarp и PenguinMod (редактор костюмов и звуков)

- **Синхронизация `TurboWarp/desktop` (`49ea82164f` → `7eb36d3662`) и `TurboWarp/scratch-gui` (`9355adca33` → `3f6dae284e`)**:
  - **Сборка на Webpack 5 (`5.113.0`) и Babel 8 (`^8.1.9`)**: обновлены `package.json`, `webpack.config.cjs`, `.browserslistrc` (`electron >= 22`), `packages/scratch-gui/package.json`, `packages/scratch-gui/webpack.config.js`, `css-loader` (`^7.1.5`), `style-loader` (`^4.0.0`), `postcss-loader` (`^8.2.2`), `copy-webpack-plugin` (`^14.0.0`), добавлена поддержка `?raw` через `asset/source` и обновлены все inline-импорты (`!!` в компонентах и `_runtime_entry.js` аддонов, `addons/pull.js`, `global: globalThis` в `addons/api.js`), убран флаг `NODE_OPTIONS=--openssl-legacy-provider`.
  - **Обновлены зависимости ядра и расширений**: `scratch-vm` (`80d86f92d0`, фикс `fixUpVariableReferences()` для трансляций, iframe-only песочница, самодекларация расширений), `scratch-render` (`5b4834d069`, ускорение быстрого переключения пера/штампов, сырые GLSL-шейдеры), `scratch-blocks` (`906d9f2fae`, откат `will-change: transform`), `scratch-audio` (`d6cfda6401`), `@turbowarp/extensions` (`4adc46b0ee`), `@turbowarp/scratch-storage` (`^3.0.0`), `@turbowarp/scratch-svg-renderer` (`^2.0.0`), `@turbowarp/scratch-render-fonts` (`^1.0.0`), `@turbowarp/firmware` (`^1.0.0` вместо `scripts/prepublish.mjs`).
  - **Облачные переменные и очистка мёртвого кода**: `packages/scratch-gui/src/lib/cloud-provider.js` переведён на покадровую буферизацию без лишнего троттлинга (`lodash.throttle` удалён); удалены устаревшие заглушки `analytics.js` / `react-ga`, `webgl-modal`, `core-js` и `regenerator-runtime/runtime`.
  - **Сохранены все модификации UliBlock**: 14 шрифтов (включая 7 шрифтов PenguinMod через алиас `tw-scratch-render-fonts`), все кастомные окна, темы, оптимизатор ресурсов, `UliLock`, `Uli ABB` и встроенный звуковой редактор.
- **Синхронизация редактора костюмов и звуков (`PenguinMod` + фиксы `TurboWarp/scratch-paint`)**:
  - `PenguinMod-Paint` (`37f65d73e7`, актуален на ветке `develop`): в `scripts/patch-penguinmod-paint.cjs` перенесены исправления из `TurboWarp/scratch-paint`:
    - фикс пипетки при масштабировании вкладки и на HiDPI-экранах (`eye-dropper.js` — расчёт буфера по `paper.view.viewSize`);
    - фикс падения при конвертации костюмов с нестандартными `clipMask` (например, фон «Лучи» в `bitmap.js`).
  - Проверен и синхронизирован звуковой редактор относительно `PenguinMod/penguinmod.github.io`: сохранены улучшенные React-модалки «Изменить звук» / «Формат звука» с RU/EN локализацией, валидация частоты дискретизации и защита от пустого `audioBuffer`, а иконки редактора звука переведены на Webpack 5 (`!!`).

## v1.12.9 — Исправление смещения поля ввода в окне «Создать блок»

- **Исправление позиционирования `Blockly.WidgetDiv` и кнопки удаления в модалке «Создать блок» (`packages/scratch-gui/src/addons/addons/editor-animations/userscript.js`)**:
  - Устранено смещение поля ввода текста блока и иконки удаления (`< 🗑 >`) вниз за пределы блока (поверх полосы прокрутки и кнопок): при открытии окна «Создать блок» (`custom-procedures`) анимация больше не сжимает модалку через `transform: scale(0) -> scale(1)` (используется плавное появление по `opacity`), благодаря чему `getBoundingClientRect()` с первого кадра возвращает точные координаты полей внутри SVG-блока.

## v1.12.8 — Поддержка тем оформления и тёмного режима в окне «Подробнее об UliBlock»

- **Темизация окна «Подробнее об UliBlock» (`src-main/windows/about.js`, `src-preload/about.js`, `src-renderer/about/about.html`, `src-main/protocols.js`)**:
  - Подключена общая система тем UliBlock (`window-theme.js` с начальным `setBackgroundColor`, передачей темы через `AboutPreload.getInfo()` и живой подпиской на `window-theme-changed`).
  - Окно «Подробнее об UliBlock» теперь поддерживает светлый, тёмный и пользовательские режимы оформления (акцентный цвет, градиент шапки, цвета фона/текста/ссылок, скругление углов и пользовательский шрифт, включая загруженные шрифты `font-src data:` в CSP протокола `tw-about`), а также адаптированный под тёмную тему блок предупреждения безопасности.

## v1.12.7 — Исправление размытия (мыла) сцены в полноэкранном режиме

- **Исправление низкого разрешения WebGL-холста при переходе в полноэкранный режим (`packages/scratch-gui/src/containers/stage.jsx`, `packages/scratch-gui/src/addons/addons/fullscreen/userscript.js`, `packages/scratch-gui/src/lib/uli-fullscreen-transition.js`)**:
  - Устранена причина «мыла» при входе в полноэкранный режим (особенно заметного на векторной графике): во время FLIP-анимации перехода (`transform: scale(...)`) вызовы `canvas.getBoundingClientRect()` возвращали уменьшенный размер сцены редактора, из-за чего `renderer.resize()` сжимал WebGL-буфер до ~480×360 с последующим растягиванием на весь экран.
  - `Stage.resizeRendererToLayout()` и `ResizeObserver` в аддоне `fullscreen` теперь используют `clientWidth` / `clientHeight` (не искажаемые CSS/WAAPI `transform: scale`), а также отключается предыдущий `ResizeObserver` при повторной инициализации.
  - По завершении/отмене анимации перехода (`uli:fullscreen-transition-end`) сцена гарантированно пересчитывает `updateRect()`, обновляет размер WebGL-рендерера и выполняет `renderer.draw()`, а с `stageEl` убрано `will-change: transform` для предотвращения кэширования слоя в низком масштабе.

## v1.12.6 — Тёмные/пользовательские темы в настройках рабочего стола и окне политики конфиденциальности

- **Поддержка тёмной и пользовательской тем в окнах «Настройки рабочего стола» и «Политика конфиденциальности» (`src-main/window-theme.js`, `packages/scratch-gui/src/lib/themes/guiHelpers.js`, `src-main/protocols.js`)**:
  - `guiHelpers.js` и `window-theme.js` теперь передают в дочерние окна реальные вычисленные цвета активной пользовательской темы (`--ui-primary`, `--ui-modal-background` / `--ui-secondary`, `--ui-tertiary`, `--text-primary`, `--link-color`, `--ui-black-transparent`, `--input-background`, `--menu-bar-background-image`), а также учитывают `--color-scheme: dark` из `customCss`.
  - В CSP протоколов `tw-desktop-settings` и `tw-privacy` разрешены встроенные шрифты `font-src data:`.
- **Окно «Настройки рабочего стола» (`src-main/windows/desktop-settings.js`, `src-preload/desktop-settings.js`, `src-renderer/desktop-settings/desktop-settings.html`)**:
  - Переведено на единую систему тем UliBlock (поддержка светлого, тёмного и пользовательского режимов с динамическим обновлением, цветами акцента/шапки/фона, шрифтом и скруглениями) без красной рамки TurboWarp.
  - Удалён выбор режима уведомлений об обновлениях из интерфейса и IPC окна настроек рабочего стола.
- **Окно «Политика конфиденциальности» (`src-main/windows/privacy.js`, `src-preload/privacy.js`, `src-renderer/privacy/privacy.html`)**:
  - Добавлена полноценная поддержка светлого, тёмного и пользовательского режимов оформления.
  - Текст политики полностью переписан под UliBlock (локальная работа без собственных серверов, телеметрии и рекламы; локальное хранение проектов, тем и кэша расширений; проверки обновлений на GitHub; `unsandboxed`-расширения; Uli Packager; Uli ABB / Web Serial; Discord Rich Presence; контакты `ulitka431@gmail.com`) с двуязычным отображением RU / EN по локали и ручным переключателем языка.

## v1.12.5 — Исправление цветов в редакторе костюмов (Paint) и окне выбора цвета

- **Исправление цветов в окне выбора цвета `ColorPicker` и всплывающих окнах `Popover` (`packages/scratch-gui/src/lib/themes/global-styles.css`, `scripts/patch-penguinmod-paint.cjs`)**:
  - Убрано принудительное `color-scheme: light !important` у `.Popover` — теперь нативные элементы внутри всплывающих окон следуют `--color-scheme` текущей темы.
  - Поля ввода в редакторе костюмов (числа Цвет/Насыщенность/Яркость/Непрозрачность `TWColorReadout`, HEX-код цвета, название костюма, размер текста и толщина контура) больше не остаются с белым фоном и светлым нечитаемым текстом на тёмных и кастомных темах (в т.ч. `.ulitheme.json`): для `.input-form` используются переменные `--paint-input-background`, `--paint-text-primary` и `--paint-form-border`.
  - Стилизовано поле `<input type="color">` рядом с HEX-вводом (рамка, фон, скругление капсулы, сброс внутренних отступов `::-webkit-color-swatch`).
  - Заголовки слайдеров (включая 2D-выбор цвета), разделители, рамки кнопок «Без заливки»/«Пипетка» и иконка пипетки переведены на переменные темы.
- **Исправление тем и контраста во всём Paint (`scripts/patch-penguinmod-paint.cjs`, `packages/scratch-gui/src/lib/themes/guiHelpers.js`, `packages/scratch-gui/src/containers/paint-editor-wrapper.jsx`)**:
  - Исправлен сломанный селектор `[theme="dark"]` (в UliBlock на контейнере Paint используется `[data-paint-theme="dark"]`) для кнопок, стрелки выпадающего списка цвета, внутреннего выреза кнопки контура (`.outline-swatch`), иконок инструментов, кнопок масштаба/отмены/слоёв, рамки холста, подписей кнопок и диалога подтверждения.
  - `PaintEditorWrapper` и `applyGuiColors` дополнительно учитывают `darkMode` активной кастомной темы и `--color-scheme: dark` из `customCss`, гарантируя корректный `data-paint-theme="dark"`.

## v1.12.4 — Плавная анимация полноэкранного режима

- **Плавный переход в полноэкранный режим и обратно (`packages/scratch-gui/src/lib/uli-fullscreen-transition.js`, `packages/scratch-gui/src/components/stage-wrapper/stage-wrapper.jsx`)**:
  - При входе в полноэкранный режим и выходе из него сцена плавно масштабируется и перемещается между областью редактора и центром экрана по технике FLIP (Web Animations API), с мягким переходом фона и верхней панели.
  - Постоянные элементы управления (Зелёный флаг, Стоп, индикаторы турбо-режима/FPS и кнопка полноэкранного режима) плавно перемещаются на свои целевые позиции.
  - Кнопки, доступные только в редакторе (переключатели размера сцены, кнопка скрытия правой панели и кнопка отладчика Debugger), плавно сжимаются и скрываются при входе в полноэкранный режим и так же плавно проявляются на своих местах при выходе (включая асинхронную вставку кнопки Debugger аддоном).
  - Уважаются настройка UliBlock «Отключить анимации» (`uli-no-animations`) и системная настройка `prefers-reduced-motion: reduce`.

## v1.12.3 — Параметр тёмного режима в темах, перевод Uli ABB и единая тема для вспомогательных окон

- **Тёмный режим в файле кастомной темы (`packages/scratch-gui/src/lib/themes/{uli-custom-themes.js,themePersistance.js,guiHelpers.js}`, `containers/{uli-theme-editor-modal.jsx,tw-theme-manager-hoc.jsx}`, `components/uli-theme-editor/theme-editor-modal.jsx`, `components/menu-bar/{tw-theme-gui.jsx,settings-menu.css}`)**:
  - В схему `.ulitheme.json` добавлен логический параметр `darkMode` и переключатель «Тёмный режим интерфейса» в редакторе тем (с живым предпросмотром).
  - При активной кастомной теме переключение тёмного/светлого режима в меню «Настройки» блокируется (режим задаётся исключительно темой), а смена системной темы ОС не переопределяет его.
- **Полная русская локализация Uli ABB (`src-renderer/abb/abb.html`, `src-main/l10n/generated-translations.json`)**:
  - Исправлен баг, из-за которого окно Uli ABB всегда отображалось на английском языке — переведены все вкладки, режимы выбора, правила фильтра, тестер, статусы сессий и журнал событий.
- **Синхронизация светлой/тёмной и кастомной темы во вспомогательных окнах (`src-main/{settings.js,window-theme.js}`, `src-main/windows/{project-running-window,abb,abb-picker,serial-port-picker,update}.js`, `src-preload/{editor,abb,abb-picker,serial-port-picker,update}.js`, `src-renderer/{abb/abb,abb-picker/abb-picker,serial-port-picker/serial-port-picker,update/update}.html`)**:
  - Окна Uli ABB, компактного выбора Bluetooth-устройств, выбора последовательного порта (Web Serial) и автообновления теперь следуют текущей светлой/тёмной и кастомной теме редактора (акцентные цвета, цвет верхней панели, шрифт) и обновляются в реальном времени.

## v1.12.2 — Фоновое скачивание обновления и индикатор прогресса в редакторе

- **Мгновенное закрытие окна обновления и прогресс в меню-баре (`src-main/auto-updater.js`, `src-main/windows/{update,project-running-window}.js`, `src-preload/editor.js`, `packages/scratch-gui/src/components/menu-bar/{menu-bar.jsx,uli-deferred-update-status.{jsx,css}}`)**:
  - При нажатии «Обновить после работы» (`Update after work`) окно обновления сразу закрывается, а загрузка установщика продолжается в главном процессе.
  - Актуальное состояние и прогресс скачивания (процент, объём, готовность к установке или ошибка) синхронизируются по IPC и отображаются во всех открытых окнах редактора (включая вновь открытые) в верхней панели меню рядом с кнопкой «Сохранить».

## v1.12.1 — Исправление отступов кнопок в окне Ресурс-оптимизатора

- **Верстка Ресурс-оптимизатора (`packages/scratch-gui/src/components/uli-resource-optimizer/resource-optimizer-modal.{css,jsx}`)**:
  - Восстановлен вертикальный flex-контейнер `.results-container` (`gap: 14px`) между сводкой категорий, панелью вкладок/фильтров и списком рекомендаций/ресурсов, а также увеличены промежутки между кнопками режимов и пилюлями категорий.

## v1.12.0 — Исправление совета по очистке кода и анимация анализа проекта UliBlock

- **Исправлен ложный совет по очистке кода после «Улитки-уборщицы» (`packages/scratch-gui/src/lib/uli-project-cleanup.js`, `uli-resource-optimizer.js`)**:
  - Унифицирована логика проверки шапок и мёртвого кода через единую функцию `inspectTargetCodeCleanup` (включая шапки расширений в `runtime._blockInfo`, вызовы `procedures_definition` и активный Blockly `workspace`), благодаря чему Ресурс-оптимизатор и Улитка-уборщица полностью согласованы.
  - Усилена надёжность `cleanAllProjectTargets`: добавлено ожидание инициализации `Blockly` при переключении вкладок, синхронное ожидание `workspaceUpdate` при смене спрайта и контрольная верификация/доочистка оставшихся бесшапочных/пустых блоков и осиротевших `procedures_prototype` напрямую в VM.
  - В совете «Мёртвый/отключённый код» теперь выводятся имена конкретных спрайтов с оставшимися блоками.
- **Плавная анимация анализа проекта в духе UliBlock (`packages/scratch-gui/src/components/uli-resource-optimizer/resource-optimizer-modal.jsx`, `resource-optimizer-modal.css`, `containers/uli-resource-optimizer-modal.jsx`)**:
  - При анализе проекта в Ресурс-оптимизаторе добавлена фирменная сцена сканера UliBlock с маскотом улитки (`uli-snail.svg`), радарными волнами, орбитой проверяемых ресурсов, пошаговым прогрессом (`.sb3` → код → костюмы и звуки → советы), плавным скелетоном сводки и каскадным появлением результатов (с учётом настройки отключения анимаций `uli-no-animations` и `prefers-reduced-motion`).

## v1.11.3 — Независимый Uli ABB и компактное окно подключения (Web Serial style)

- **Независимость от Scratch Link (`src-main/scratch-link-bridge.js`, `src-renderer/abb/abb.html`)**:
  - Uli ABB перенесён на собственный порт `ws://127.0.0.1:20112` с маршрутами `/abb/ble` и `/abb/bt` (а также `/scratch/ble`, `/scratch/bt` на том же порту `20112` для совместимости) — больше не заменяет и не перехватывает стандартный Scratch Link на порту `20111`.
- **Компактное окно подключения при вызове из расширений (`src-main/windows/abb-picker.js`, `src-preload/abb-picker.js`, `src-renderer/abb-picker/abb-picker.html`, `src-main/protocols.js`, `src-main/index.js`)**:
  - Когда любое расширение вызывает ABB (`discover` по WebSocket или новый метод `window.UliABB.requestDevice()`), открывается только компактное окно выбора Bluetooth-устройства (в стиле Web Serial: список устройств, RSSI/адрес, «Обновить», «Отмена», «Подключить»), без логов и вкладок отладчика.
  - Полное окно отладчика и настроек Uli ABB (`ABBWindow`) осталось отдельным инструментом в меню настроек редактора и в настройках приложения.
- **Очистка UI стандартных расширений Scratch (`packages/scratch-gui`)**:
  - Удалена кнопка `Uli ABB` и привязки к ABB из модального окна подключения стандартных расширений (`scanning-step.jsx`, `auto-scanning-step.jsx`, `connection-modal.jsx`).
- **Обновление локализации и документации**:
  - Обновлены `src-main/l10n/{en.json,generated-translations.json}`, `docs/uli-abb.html`, `docs/docs.html`, `docs/index.html` и тесты `scripts/test-abb.cjs`.

## v1.11.2 — Исправление чтения WinRT `IBuffer` (`System.__ComObject`) в Uli ABB на Windows

- **Uli ABB Windows Helper (`src-main/windows-scratch-link-helper.ps1`)**:
  - Устранена ошибка `System.__ComObject` при преобразовании `IBuffer` (`BluetoothLEManufacturerData.Data`, `GattReadResult.Value`, `CharacteristicValue`) в `Read-IBufferBytes` / `DataReader.FromBuffer`: в `UliWinRtEventBridge` добавлен нативный COM-ридер `ReadBuffer` через `INativeIBuffer` + `IBufferByteAccess` (`Marshal.Copy`) без зависимости от PowerShell WinRT-проекций.
  - Явно загружены типы `Windows.Storage.Streams.IBuffer`, `Buffer`, `IInputStream`, `IOutputStream`; для Classic BT RFCOMM (`StreamSocket`) добавлен прямой вызов `[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForWrite` / `AsStreamForRead`; в `Handle-Write` основным путём возвращён нативный `DataWriter.DetachBuffer()`, а ошибка чтения отдельного `ManufacturerData` больше не блокирует обнаружение BLE-устройства.

## v1.11.1 — Исправление подписки на WinRT Bluetooth события на Windows

- **Uli ABB Windows Helper (`src-main/windows-scratch-link-helper.ps1`, `src-main/scratch-link-bridge.js`)**:
  - Исправлена ошибка PowerShell 5.1 `Windows PowerShell не удается подписаться на события Windows RT` (`Windows PowerShell cannot subscribe to Windows RT events`) при запуске `discover` / `startNotifications`: вместо `Register-ObjectEvent` добавлен встроенный C# мост `UliWinRtEventBridge` (`Expression.Lambda` + `EventInfo.AddMethod`/`RemoveMethod` + `ConcurrentQueue`), который нативно подписывается на WinRT `TypedEventHandler` события (`BluetoothLEAdvertisementWatcher.Received`, `Stopped`, `GattCharacteristic.ValueChanged`) без внешних зависимостей и `.winmd` SDK.
  - Переведена работа с `IBuffer` в `Read-IBufferBytes` и `Handle-Write` на `WindowsRuntimeBufferExtensions` (`ToArray` / `AsBuffer`) с резервным `DataReader`/`DataWriter`, добавлено логирование остановки BLE-сканера (`RadioNotAvailable` / `DisabledByPolicy`), а версия в `UliABB.getStatus()` и `getVersion` теперь берётся напрямую из `package.json`.

## v1.11.0 — Uli ABB (Advanced Bluetooth Bridge)

- **Встроенный кроссплатформенный мост Uli ABB (Linux и Windows из коробки)**:
  - `src-main/scratch-link-bridge.js`, `src-main/windows-scratch-link-helper.ps1`, `src-main/linux-scratch-link-helper.py`: расширенный встроенный Scratch Link (`ws://127.0.0.1:20111/scratch/ble` и `/scratch/bt`) работает без установки внешнего Scratch Link и на Linux (BlueZ `PyGObject` / `gdbus` + RFCOMM), и на Windows 10/11 (встроенный PowerShell 5.1 + WinRT `BluetoothLEAdvertisementWatcher`, `GattDeviceService`, `RfcommDeviceService`, `StreamSocket`). Автоматически уступает порт при обнаружении внешнего Scratch Link (`EADDRINUSE`).
- **Выбор конкретного устройства вместо автоподключения к ближайшему**:
  - `src-main/windows/abb.js`, `src-preload/abb.js`, `src-renderer/abb/abb.html`, `src-main/protocols.js` (`tw-abb://`): новое окно **Uli ABB** со списком найденных устройств (имя, MAC/ID, RSSI, Service UUIDs, статус фильтра), ручным выбором устройства (`picker`), режимом списка без автоподключения (`list`) или классическим режимом (`auto`).
  - `packages/scratch-gui/src/containers/{connection-modal,scanning-step,auto-scanning-step}.jsx`, `components/connection-modal/{scanning-step,auto-scanning-step}.jsx`, `components/menu-bar/{settings-menu,menu-bar}.jsx`: отключено слепое подключение к `peripheralArray[0]` при выборе через Uli ABB, снято ограничение 15-секундного таймаута при ручном выборе, добавлены кнопка **Uli ABB** в модалке подключения и пункт меню в настройках редактора.
- **Фильтрация устройств по правилам для разработчиков робототехники**:
  - `src-main/abb-filter.js`, `src-main/settings.js`: поддержка масок (`ROBOT_XXXX` — `X{2+}` и `#` как цифры `0-9`, `*`, `?`), списков через запятую (`ESP32_*, Arduino_*`), регулярных выражений (`/pattern/flags`, `regex:...`), подстрок и режима игнорирования фильтров расширения с интерактивным тестером правил.
- **Живое логирование и доставка логов в расширения**:
  - Кольцевой буфер до 1000 записей (события сканирования, фильтры, GATT-операции, hex/ASCII превью RX/TX пакетов, ошибки) с просмотром, поиском и экспортом `.json`/`.txt` в окне Uli ABB.
  - Программный доступ из пользовательских расширений: `window.UliABB` (`getLogs`, `onLog`, `getStatus`, `setFilterRule`, `getDevices`, `selectDevice`, `openWindow`) через `src-preload/editor.js` и `src-main/windows/project-running-window.js`, а также JSON-RPC методы `abb.getStatus`, `abb.getLogs`, `abb.clearLogs`, `abb.subscribeLogs` (`abb.didLog`), `abb.setFilterRule`, `abb.getDevices`, `abb.selectDevice` по WebSocket.
  - Автоматическое тестирование: `scripts/test-abb.cjs`.

## v1.10.3 — Сворачивание категорий блоков в расширениях

- **Сворачиваемые секции палитры блоков для расширений (`packages/scratch-gui/src/lib/uli-collapsible-extension-categories.js`, `packages/scratch-gui/src/containers/blocks.jsx`)**:
  - В расширениях, содержащих несколько разделов/категорий блоков с заголовками (`BlockType.LABEL`, например **Pen+**, **Simple 3D**, **Camera**, **Particle Engine** и др.), заголовки секций в палитре блоков стали кликабельными со стрелкой (`▾` / `▸`) и счётчиком блоков справа.
  - Клик по заголовку сворачивает или разворачивает только выбранную категорию блоков с сохранением позиции прокрутки; `Shift+клик` сворачивает или разворачивает сразу все секции текущего расширения.
  - Состояние свёрнутых категорий сохраняется в `localStorage` (`uli:collapsedExtensionSections`) и автоматически учитывается при обновлении палитры, переключении спрайтов и работе с темами/RTL.

## v1.10.2 — Поддержка Web Serial API с окном выбора порта

- **Выбор последовательного порта для расширений (`navigator.serial.requestPort`)**:
  - `src-main/windows/serial-port-picker.js`, `src-preload/serial-port-picker.js`, `src-renderer/serial-port-picker/serial-port-picker.html`, `src-main/protocols.js`: добавлено встроенное окно выбора COM / USB Serial порта (`tw-serial-port-picker://`) с отображением имени устройства, порта, `USB VID:PID` и серийного номера, живым обновлением списка при подключении/отключении USB (`serial-port-added` / `serial-port-removed`), поддержкой светлой/тёмной темы и RU/EN интерфейса.
  - `src-main/index.js`, `src-main/windows/project-running-window.js`: подключены `select-serial-port`, `setDevicePermissionHandler` для `serial` и разрешения `permission === 'serial'` для редактора и запущенных проектов, чтобы расширения (Arduino, ESP32 и др.) на базе Web Serial больше не падали с `NotFoundError: No port selected by the user`.

## v1.10.1 — Собственный Discord Rich Presence UliBlock и откат автообновления к готовому релизу

- **Discord Rich Presence (`src-main/rich-presence.js`)**:
  - Подключён собственный Discord Application ID UliBlock (`1577316811647750237`): теперь в профиле Discord отображается приложение **UliBlock** с фирменной иконкой вместо чужого TurboWarp Desktop.
- **Умный выбор релиза в автообновлении (`src-main/update-checker.js`)**:
  - Если самый свежий релиз на GitHub ещё собирается (ассеты ещё не готовы), чекер автоматически перебирает предыдущие релизы по убыванию версии (через GitHub Releases API с резервным HTML-фоллбеком `/releases`), пока они новее установленной версии, и предлагает новейший уже собранный релиз.

## v1.10.0 — Исправление Discord Rich Presence и умная проверка ассетов при обновлении

- **Discord Rich Presence (`src-main/rich-presence.js`)**:
  - Убран унаследованный от upstream TurboWarp `APPLICATION_ID` (`1243008354037665813`), из-за которого Discord отображал запущенный UliBlock как «TurboWarp Desktop» с красной иконкой TurboWarp.
  - Без заданного отдельного ID (`ULIBLOCK_DISCORD_APP_ID`) Rich Presence больше не отправляется от имени TurboWarp Desktop, а в настройках настольного приложения корректно помечается как недоступный.
- **Проверка готовности сборок при автообновлении (`src-main/update-checker.js`)**:
  - Перед показом окна обновления проверяется наличие готовых ассетов у релиза (включая установщик/AppImage для текущей ОС и архитектуры через GitHub API и резервный `HEAD`/`expanded_assets`-чекер).
  - Если новая версия только создана на GitHub и её бинарники ещё собираются на CI (ассетов ещё нет), окно обновления больше не показывается преждевременно.

## v1.9.6 — Выбор шрифта интерфейса и блоков в Редакторе тем

- **Редактор тем UliBlock (`packages/scratch-gui/src/lib/themes/uli-custom-themes.js`, `components/uli-theme-editor/theme-editor-modal.{jsx,css}`, `containers/uli-theme-editor-modal.jsx`)**:
  - Во вкладку **«Цвета и вид»** добавлен раздел **«Шрифт интерфейса»**:
    - выбор из 14 встроенных шрифтов UliBlock (`Sans Serif`, `Serif`, `Archivo`, `Archivo Black`, `Pixel`, `Arcade`, `Technological`, `Scratch`, `Handwriting`, `Marker`, `Curly`, `Bubbly`, `Playful`, `Bits and Bytes`) и 6 системных пресетов (`System UI`, `Georgia`, `Trebuchet MS`, `Verdana`, `Comic Sans MS`, `Monospace`);
    - ввод названия любого установленного в системе шрифта или загрузка собственного файла шрифта (`.ttf`, `.otf`, `.woff`, `.woff2`, до 2 МБ) с генерацией `@font-face` и сохранением в `.ulitheme.json`;
    - предпросмотр выбранного шрифта в реальном времени и настройка **«Также применять шрифт к тексту блоков»** с автоматическим пересчётом ширины блоков Blockly (`refreshBlocklyFontMetrics`).

## v1.9.5 — Отключение анимаций UliBlock и очистка рекомендаций Ресурс-оптимизатора

- **Настройка отключения всех анимаций UliBlock (`Настройки → Отключить анимации UliBlock`)**:
  - `packages/scratch-gui/src/lib/uli-animations.js`, `components/menu-bar/uli-animations-menu-item.jsx`, `components/menu-bar/settings-menu.jsx`:
    - Добавлен переключатель **«Отключить анимации UliBlock» / «Disable UliBlock animations»** в меню «Настройки» с сохранением в `localStorage` и мгновенным переключением на лету без перезапуска.
    - При включении отключает все анимации и переходы, добавленные в UliBlock: экран загрузки (`loader.css`, выход без задержки в `gui.jsx`), вступительную анимацию редактора (`uli-editor-intro.js`), пружинную физику и разлёт блоков при очистке (`uli-wobbly-blocks.js`), плавный зум (`uli-smooth-zoom.js`), распад блоков на частицы (`uli-dust-blocks.js`), морфинг выделения спрайта/сцены (`uli-target-morph.js`, `sprite-selector-item.css`, `stage-selector.css`), плавное сворачивание правой панели (`gui.{jsx,css}`), выезжающий рюкзак (`backpack.{jsx,css}`), переключатель видимости спрайта (`sprite-info.{jsx,css}`) и аддон реактивных анимаций (`editor-animations/userscript.js`).
- **Ресурс-оптимизатор (`packages/scratch-gui/src/lib/uli-resource-optimizer.js`)**:
  - Убраны автоматические рекомендации по очистке/удалению переменных и списков (`heavy-initial-var`, `heavy-initial-list`) и рекомендации по удалению расширений (`unused-extension`, `used-extension`), так как они могут использоваться косвенно и являются важной частью проекта.
  - Во вкладке **«Все ресурсы по категориям → 🔌 Расширения»** полностью сохранена кнопка **«Удалить...»** и инспектор использований для осознанного ручного удаления расширений.

## v1.9.4 — Синхронизация с upstream TurboWarp (Electron 45, scratch-blocks, scratch-vm, кэш кода)

- **Синхронизация `TurboWarp/desktop` (`ab95d0363d` → `49ea82164f`)**:
  - `package.json`, `package-lock.json`: обновлён **Electron** (`^43.8.4` → `^45.5.0`).
  - `src-main/protocols.js`: включён `codeCache: true` для схемы `tw-editor` (кэширование скомпилированного JS-бандла редактора ускоряет повторный запуск) и добавлен MIME-тип `.css`.
  - `src-main/index.js`: добавлена функция `appendFeatureSwitch`, сохраняющая пользовательские CLI-флаги `--enable-features` и `--disable-features` (например, для Wayland) вместе с внутренними флагами `DeferRendererTasksAfterInput` и `SharedArrayBuffer`.
  - `src-main/context-menu.js`: операции вырезания и копирования переведены на `await clipboard.writeText(text)` для совместимости с Electron 45 и Wayland, а пункт «Открыть ссылку» делегирован текущему окну (`window.openLink`).
  - `src-main/windows/{docs.js,abstract.js,editor.js,desktop-settings.js,extension-documentation.js,packager.js}`, `src-main/l10n/{en.json,generated-translations.json}`, `src-renderer-webpack/editor/gui/desktop-hoc.jsx`: добавлен пункт меню «Документация» и встроенное окно-браузер `DocsWindow` для `https://docs.turbowarp.org/` без офлайн-бандла `@turbowarp/docs` (сохраняя лёгкий вес сборки).
- **Синхронизация `TurboWarp/scratch-gui` (`04f927e150` → `9355adca33`) и зависимостей**:
  - `packages/scratch-gui/package.json`: `scratch-blocks` переведён на модернизированную ветку `github:TurboWarp/scratch-blocks#develop` (`82617afd7a`), включающую возврат SVG-атрибута `transform` вместо CSS `transform` (`0089ef8efa`) и исправление позиции скриптов при отмене в RTL (`a0795cad73`).
  - `package-lock.json`: обновлены `scratch-vm` (`2581df3989` с обновлённым `scratch-parser`), `scratch-render` (`655edeb5a7`) и `@turbowarp/extensions` (`2c95cd68d3`).
  - `packages/scratch-gui/src/addons/addons/custom-block-text/userscript.js`, `upstream-meta.json`, `static/privacy.html`: добавлена очистка кэша шрифтов `Field.measureFonts_` в аддоне пользовательского текста блоков, обновлён `upstream-meta.json` (`ab799f7`) и актуализирована `privacy.html`.
  - Все модификации UliBlock (`PenguinMod-Paint`, 14 шрифтов, галерея сообщества, `UliLock`, `Uli Packager`, Ресурс-оптимизатор, темы, анимации и пустые ассеты) сохранены без изменений.

## v1.9.3 — Массовое сжатие WAV-звуков в MP3 и очистка неиспользуемых звуков

- **Ресурс-оптимизатор (`Файл → 📊 Ресурс-оптимизатор...`)**:
  - `packages/scratch-gui/src/lib/uli-resource-optimizer.js`, `containers/uli-resource-optimizer-modal.jsx`, `components/uli-resource-optimizer/resource-optimizer-modal.{jsx,css}`:
    - Когда в проекте много тяжёлых `WAV`-звуков (≥ 2 тяжёлых или ≥ 3 заметных от 60 КБ суммарно), оптимизатор сразу предлагает **сжать все WAV в MP3 (128 кбит/с) в 1 клик** (`convertAllWavSoundsToMp3`).
    - Когда в проекте накопилось много неиспользуемых звуков (≥ 2 от 16 КБ или ≥ 3 в целом), появляется рекомендация **удалить все неиспользуемые звуки сразу** (`deleteAllUnusedSounds`) с автоматической защитой спрайтов, где звук выбирается динамически, и без двойного учёта экономии.
    - Во вкладке **«Все ресурсы по категориям → 🔊 Звуки»** добавлена быстрая панель массовых действий **«🎵 Сжать все WAV в MP3»** и **«🗑️ Удалить все неиспользуемые»**.

## v1.9.2 — Конвертация тяжёлых WAV-звуков в MP3 в 1 клик

- **Ресурс-оптимизатор (`Файл → 📊 Ресурс-оптимизатор...`)**:
  - `packages/scratch-gui/src/lib/uli-resource-optimizer.js`, `components/uli-resource-optimizer/resource-optimizer-modal.jsx`, `containers/uli-resource-optimizer-modal.jsx`, `package.json` (`@breezystack/lamejs`):
    - Для тяжёлых несжатых WAV-звуков (> 40 КБ) оптимизатор предлагает переконвертировать звук в **MP3 (128 кбит/с)** в 1 клик прямо из рекомендаций и из списка всех звуков (`🎵 → MP3`).
    - Сохраняет имя звука, все ссылки в блоках и привязанный аудиоплеер, показывая точную экономию веса до и после конвертации.

## v1.9.1 — Удаление расширений с инспектором использований и обходными путями

- **Инспектор удаления расширений в Ресурс-оптимизаторе (`Файл → 📊 Ресурс-оптимизатор...`)**:
  - `packages/scratch-gui/src/lib/uli-resource-optimizer.js`, `containers/uli-resource-optimizer-modal.jsx`, `components/uli-resource-optimizer/resource-optimizer-modal.{jsx,css}`:
    - Для любого подключённого (даже активно используемого) расширения доступна кнопка **«Удалить расширение...»**.
    - Перед удалением отображает **все места использования блоков расширения** во всех спрайтах и на Сцене (спрайт, роль блока, шапка/контекст скрипта, читаемый текст блока с параметрами и кнопка «Открыть код»).
    - Предлагает **подсказки по обходному пути** без расширения (для встроенных расширений вроде `pen`, `music`, `text2speech`, `translate`, `makeymakey`, а также общие рекомендации для шапок, команд и выражений).
    - Аккуратно вырезает блоки расширения из скриптов (переподшивая цепочки `parent → next` и восстанавливая shadow-поля в инпутах, чтобы не ломать остальной код пользователя) и полностью выгружает расширение из проекта.

## v1.9.0 — Ресурс-оптимизатор проекта (анализ веса и рекомендации по ценности оптимизации)

- **Ресурс-оптимизатор (`Файл → 📊 Ресурс-оптимизатор...`)**:
  - `packages/scratch-gui/src/lib/uli-resource-optimizer.js` *(новый файл)*, `containers/uli-resource-optimizer-modal.jsx`, `components/uli-resource-optimizer/resource-optimizer-modal.{jsx,css}`, `reducers/modals.js`, `containers/gui.jsx`, `components/gui/gui.jsx`, `components/menu-bar/menu-bar.jsx`:
    - Разбирает реальный `.sb3`-пакет проекта и раскладывает размер (сжатый в `.sb3` и несжатый) точно по 5 категориям: **Костюмы**, **Звуки**, **Код**, **Расширения**, **Изначальные значения переменных и списков**.
    - Вычисляет **ценность оптимизации** (`0..100`, высокая/средняя/низкая) с учётом экономии, доли от проекта и трудоёмкости:
      - Объединение копий тяжёлого звука через единственную копию на Сцене и сообщения (`event_broadcast` / `event_broadcastandwait` → `event_whenbroadcastreceived`) в 1 клик.
      - Поиск неиспользуемых звуков, тяжёлых несжатых `WAV`, тяжёлых растровых костюмов (с предложением перерисовать в вектор `SVG`), зашитого растра внутри `SVG`, раздутых начальных значений переменных и списков, неиспользуемых расширений и мёртвого кода — с быстрой очисткой в 1 клик или переходом прямо к нужному ресурсу.

## v1.8.0 — Плавное сворачивание правой панели и анимация переключателя видимости спрайта

- **Исправление плавности сворачивания/разворачивания правой панели (сцены и спрайтов)**:
  - `packages/scratch-gui/src/components/gui/gui.{jsx,css}`:
    - Переведено на Web Animations API (`element.animate`) без покадрового спама `Blockly.svgResize` во время движения; добавлены `flex-basis: auto !important` на `.stage-and-target-animating` (устранён конфликт с `flex-basis: 0`) и `min-width: 0; overflow: hidden;` на `.editor-wrapper`, благодаря чему панель сцены плавно уезжает вправо и возвращается на 60 FPS, с поддержкой прерывания анимации «на лету».
- **Плавная анимация переключателя «Показаться / Спрятаться» в свойствах спрайта**:
  - `packages/scratch-gui/src/components/sprite-info/sprite-info.{jsx,css}`:
    - Добавлены плавно скользящий индикатор выделения между кнопками «Показаться» и «Спрятаться» (`240ms`), плавная смена прозрачности и цвета иконок и упругая анимация открытия/закрытия глаза при клике. Видимость самого спрайта на сцене в проекте по-прежнему меняется мгновенно.

## v1.7.8 — Плавный зум в пространстве блоков и сворачиваемая правая панель

- **Плавная анимация увеличения и уменьшения в рабочей области Blockly**:
  - `packages/scratch-gui/src/lib/uli-smooth-zoom.js` *(новый файл)*, `packages/scratch-gui/src/lib/uli-wobbly-blocks.js`:
    - Плавная экспоненциальная интерполяция масштаба (`WorkspaceSvg.prototype.zoom`) в логарифмическом пространстве для кнопок `+`/`−`, прокрутки с `Ctrl` / жестов тачпада и быстрых последовательных кликов с сохранением опорной точки под курсором и синхронным обновлением скроллбаров.
    - Плавный возврат масштаба и центрирование при нажатии кнопки сброса (`=`) в `ZoomControls`, автоматическая отмена при внешнем `setScale` или перетаскивании, а также поддержка `prefers-reduced-motion`.
- **Сворачиваемая правая панель (сцена и спрайты) с анимацией**:
  - `packages/scratch-gui/src/reducers/stage-size.js`, `containers/stage-header.jsx`, `components/stage-header/{stage-header.jsx,stage-header.css,icon--collapse-pane.svg}`, `components/gui/{gui.jsx,gui.css,icon--expand-pane.svg}`:
    - В заголовке сцены добавлена кнопка «Свернуть правую панель», которая плавно убирает панель сцены и спрайтов, расширяя редактор блоков/костюмов/звуков на всю ширину окна с `ResizeObserver`-синхронизацией холста и рабочей области в реальном времени.
    - В свёрнутом состоянии в правом верхнем углу редактора появляется кнопка «Развернуть правую панель» для возврата панели в один клик (с поддержкой тем оформления, RTL и `prefers-reduced-motion`).

## v1.7.7 — Эффект рассыпания удаляемых блоков в пыль (как в Telegram)

- **Анимация рассыпания блоков в цветные частицы (`Thanos / Telegram Dust Snap`)**:
  - `packages/scratch-gui/src/lib/uli-dust-blocks.js` *(новый файл)*:
    - Векторно-растровый сэмплер на `<canvas>` считывает геометрию (`Path2D`, `rect`, `circle`, `ellipse`, `polygon`, `text` с учётом `getScreenCTM`) и реальные цвета удаляемого блока или целого стека.
    - При удалении блока (перетаскиванием в палитру/корзину, клавишей `Delete`/`Backspace`, через контекстное меню «Удалить блок») `ScratchBlocks.BlockAnimations.disposeUiEffect` запускает волну распада с рваной кромкой и роем цветных пылинок с турбулентным дрейфом, затуханием и поддержкой `prefers-reduced-motion` и RTL.
  - `packages/scratch-gui/src/lib/uli-wobbly-blocks.js`: автоматическая регистрация `installUliDustBlocks(ScratchBlocks)` при инициализации редактора блоков.
  - `packages/scratch-gui/src/lib/uli-project-cleanup.js`: при удалении осиротевших, бесшапочных и пустых блоков через «Очистка блоков» (`Clean up Plus`) и «Улитку-уборщика» (`cleanCurrentWorkspaceBlocks`) удаляемые блоки также каскадно рассыпаются в пыль.

## v1.7.6 — Изоляция KDE-анимации блоков от координатного парсера Blockly

- **Сохранение целостности стеков и вложенных блоков при перетаскивании и очистке**:
  - `packages/scratch-gui/src/lib/uli-wobbly-blocks.js`:
    - Причиной распада стеков и смещения вложенных блоков (`renderMoveConnections_` / `tighten_`) было изменение SVG-атрибута `transform` на `svgRoot`, из-за чего `Blockly.utils.getRelativeXY()` и `Blockly.utils.getScale_()` считывали анимационный `translate(cx, cy)` и `scale(...)` вместо реальных координат.
    - Анимация колыхания при перетаскивании, приземлении и «Очистке блоков» теперь полностью переведена на CSS `matrix(a, b, c, d, e, f)` (`transform-box: view-box`, `transform-origin: 0px 0px`) без слова `translate` в `style` и без единого изменения SVG-атрибута `transform` — `Blockly` всегда видит точные нативные координаты и масштаб всех блоков и коннекторов.

## v1.7.5 — Исправление макета при открытии/закрытии рюкзака и масштаба при перетаскивании скриптов

- **Синхронизация размеров редактора при анимации рюкзака**:
  - `packages/scratch-gui/src/components/backpack/backpack.jsx`: добавлен `ResizeObserver` на `.backpackContainer` с `requestAnimationFrame`-троттлингом, обработчик `onTransitionEnd` на `.backpackDrawer`, вызов `window.dispatchEvent(new Event('resize'))` после завершения закрытия и таймер стабилизации (`340ms`). Устранены пустая полоса под рабочей областью Blockly после закрытия рюкзака и вертикальное сжатие холста в редакторе костюмов (`PaperCanvas`) при открытии рюкзака.
- **Сохранение масштаба и позиции при перетаскивании «колышущихся» скриптов**:
  - `packages/scratch-gui/src/lib/uli-wobbly-blocks.js`: во время перетаскивания (`startDragSurfaceLoop` / `clearDragSurfaceWobble`) пружинная деформация теперь применяется через локальный SVG-атрибут `transform` на `svgRoot` (`dragSurface.getCurrentBlock()`) с учётом RTL, не затрагивая `dragGroup_`, на котором Blockly хранит `translate(a, b) scale(workspaceScale)`. Скрипты больше не смещаются и не увеличиваются в размерах при перетаскивании.

## v1.7.4 — Анимация рюкзака, переключения спрайтов (morph) и «колышущихся окон» KDE для блоков

- **Анимация открытия и закрытия рюкзака**:
  - `packages/scratch-gui/src/components/backpack/backpack.{jsx,css}`: меню рюкзака плавно выезжает снизу при открытии (`height: 0 -> 5.5rem`, `translateY(100%) -> 0`) и плавно заезжает обратно вниз перед размонтированием при закрытии (`300ms`), с корректной обработкой быстрых повторных нажатий и `prefers-reduced-motion`.
- **Плавный переход выделения спрайтов и morph при переключении между спрайтом и сценой**:
  - `packages/scratch-gui/src/lib/uli-target-morph.js` *(новый файл)*, `packages/scratch-gui/src/components/target-pane/target-pane.{jsx,css}`, `sprite-selector-item.{jsx,css}`, `stage-selector.{jsx,css}`: при выборе другого спрайта рамка выделения плавно перелетает к новой карточке; при переключении между спрайтом и сценой выполняется плавный геометрический morph (размер, положение, скругление углов, ширина рамки и свечение), адаптирующийся к цветам активной темы и поддерживающий перехват «на лету» при быстрой смене выбора.
- **Эффект «колышущихся окон» KDE (Wobbly Windows) для скриптов и очистки блоков**:
  - `packages/scratch-gui/src/lib/uli-wobbly-blocks.js` *(новый файл)*, `packages/scratch-gui/src/containers/blocks.jsx`:
    - При перетаскивании скриптов (`BlockDragger`) в рабочей области Blockly применяется двумерная пружинная деформация (`skewX`, `skewY`, `rotate`, `scaleX/scaleY`) по скорости курсора с затухающим колыханием после отпускания или пристыковки к стеку.
    - При нажатии «Очистка блоков» (`WorkspaceSvg.prototype.cleanUp`, включая режим Clean up Plus из `editor-devtools`) скрипты каскадно перелетают на новые места с упругим KDE-колыханием через безопасный SVG-атрибут `transform` и полным восстановлением координат.

## v1.7.3 — Плавный переход с экрана загрузки и каскадная анимация входа в редактор

- **Плавное скрытие экрана загрузки (`Loader`)**:
  - `packages/scratch-gui/src/components/loader/loader.{jsx,css}`, `packages/scratch-gui/src/components/gui/gui.jsx`, `packages/scratch-gui/src/components/stage-wrapper/stage-wrapper.jsx`: добавлен проп `isExiting` и CSS-переход (`opacity: 1 -> 0`, `scale(0.94) translateY(-12px)`), благодаря чему экран загрузки плавно растворяется вместо резкого исчезновения, а шкала прогресса доходит до 100%.
- **Поочерёдная хореография появления панелей и падения элементов интерфейса**:
  - `packages/scratch-gui/src/lib/uli-editor-intro.js` *(новый файл)* и `packages/scratch-gui/src/components/gui/gui.jsx`: при переходе от загрузки к редактору запускается 4-этапная WAAPI-анимация (с поддержкой `prefers-reduced-motion` и RTL):
    1. Сверху выезжает верхняя панель меню (`MenuBar`).
    2. Слева выезжает палитра блоков (`blocklyToolboxDiv`, `blocklyFlyout`), вкладки и кнопка расширений (или активная вкладка костюмов/звуков).
    3. Справа выезжает меню сцены, сцена, панель спрайтов/фонов и рюкзак снизу.
    4. Все элементы интерфейса каскадно падают на свои места с постепенным ускорением (`cubic-bezier(0.62, 0.04, 0.96, 0.34)`, `fill: 'backwards'`).

## v1.7.2 — Звуковой редактор PenguinMod и анимации интерфейса

- **Расширенный редактор звуков из PenguinMod**:
  - `packages/scratch-gui/src/lib/audio/effects/{lowpass-effect,highpass-effect}.js`, `packages/scratch-gui/src/lib/audio/audio-effects.js`: добавлены фильтры `Low Pass` (ФНЧ) и `High Pass` (ФВЧ), а также изменение высоты тона (`pitch` в центах), громкости (`volume`) и частоты дискретизации (`sampleRate`, `sampleRateEnforced`).
  - `packages/scratch-gui/src/components/sound-editor/{sound-editor.jsx,sound-editor.css,sound-modify-modal.jsx,sound-format-modal.jsx,icon--modify.svg,icon--format.svg,icon--lowpass.svg,icon--highpass.svg}` и `packages/scratch-gui/src/containers/sound-editor.jsx`:
    - Окно **«Изменить звук»** (высота тона `-360..360`, громкость `0..200%`, числовой ввод и предпрослушивание Play/Stop в реальном времени).
    - Окно **«Формат звука»** (переключение частоты дискретизации от `3000` до `384000 Hz` для выделения или всего звука).
    - Отображение частоты дискретизации и формата (`WAV`/`MP3`/`OGG`/`FLAC`), предупреждения о конвертации `MP3`/`OGG`/`FLAC` и OGG в iOS/macOS, история отмены увеличена до `250` шагов, острая отрисовка волны (`waveform.jsx`).
- **Анимации при действиях как в PenguinMod (`editor-animations`)**:
  - `packages/scratch-gui/src/addons/addons/editor-animations/{_manifest_entry.js,_runtime_entry.js,userscript.js}`, `addons.js`, `generated/{addon-entries,addon-manifests}.js`, `addons-l10n-settings/ru.json`:
    - Добавлен и включён по умолчанию (`enabledByDefault: true`) аддон `editor-animations` с плавными анимациями наведения/нажатия кнопок, панелей, элементов библиотек, категорий блоков, открывания/закрывания меню, контекстных меню, библиотек и модальных окон, а также настройкой скорости и 13 кривых анимации (`Default`, `Elastic`, `Bounce`, `Emphasis` и др.).

## v1.7.1 — Исправление целостности атомарной записи при сохранении `.ulilk`

- `src-main/windows/editor.js` (`ulilock:encrypt-and-save` и `start-write-stream`), `src-main/atomic-write-stream.js`:
  - Исправлена ошибка `Atomc write stream integrity check failed` при сохранении зашифрованного `.ulilk`-файла: данные теперь записываются через `write()` перед `end()`, а `atomic-write-stream.js` дополнительно учитывает чанки, переданные напрямую в `end(chunk)`.

## v1.7.0 — UliLock (`.ulilk`), встроенный мост Scratch Link для Linux и Chrome DevTools в отдельном окне

- **UliLock (`.ulilk`) — шифрование проектов паролем**:
  - `src-main/ulilock.js`: криптографический контейнер `ULILOCK1` (`scrypt` `N=16384, r=8, p=1` + `AES-256-GCM` с проверкой authTag и опциональной текстовой подсказкой).
  - `src-main/windows/editor.js`, `src-preload/editor.js`: IPC `ulilock:decrypt` и `ulilock:encrypt-and-save`, запоминание пароля сессии для открытого `.ulilk` с прозрачным перешифрованием при `Ctrl+S` / `Сохранить` и защитой от случайной перезаписи `.ulilk` открытым `.sb3`.
  - `packages/scratch-gui/src/lib/uli-ulilock.js`, `containers/uli-ulilock-modal.jsx`, `components/uli-ulilock/ulilock-modal.{jsx,css}`, `reducers/modals.js`, `lib/sb-file-uploader-hoc.jsx`, `containers/sb3-downloader.jsx`, `src-renderer-webpack/editor/gui/desktop-hoc.jsx`, `components/menu-bar/menu-bar.jsx`: интерфейс шифрования/расшифровки (RU/EN), выбор `.ulilk` в диалогах и при открытии файлов из ОС.
  - `package.json`, `linux-files/ru.c6t.uli.uliblock.{mime.xml,desktop}`: файловые ассоциации `.ulilk` (`application/x.uliblock.ulilk`).
- **Встроенный мост Scratch Link для Linux (`BLE` / `BT`)**:
  - `src-main/scratch-link-bridge.js`, `src-main/linux-scratch-link-helper.py`: локальный WebSocket-сервер `127.0.0.1:20111` (`/scratch/ble`, `/scratch/bt`) с JSON-RPC 2.0 протоколом Scratch Link поверх BlueZ D-Bus (`PyGObject` с резервным `gdbus`-режимом) и `AF_BLUETOOTH` RFCOMM (micro:bit, LEGO WeDo 2.0, LEGO BOOST, LEGO EV3, Go Direct). Автоматически уступает порт внешнему демону при `EADDRINUSE`.
  - `src-main/settings.js`, `src-main/windows/desktop-settings.js`, `src-preload/desktop-settings.js`, `src-renderer/desktop-settings/desktop-settings.html`, `src-main/index.js`: настройка включения/выключения моста на Linux.
- **Доступные Chrome DevTools в отдельном окне**:
  - `src-main/windows/abstract.js`, `src-main/menu-bar.js`, `src-main/index.js`, `src-main/context-menu.js`: горячие клавиши `F12`, `Ctrl+Shift+I`, `Ctrl+Shift+J` открывают откреплённое окно DevTools (`mode: 'detach'`), добавлен пункт «Просмотреть код / Inspect Element» в контекстном меню и корректная обработка `webContents` типа `devtools`.
  - `packages/scratch-gui/src/components/menu-bar/settings-menu.jsx`, `menu-bar.jsx`: пункт `Chrome DevTools (F12)` в меню «Настройки».

## v1.2.2 — Перекраска PenguinMod-Paint в цвета темы UliBlock

- `package.json`, `package-lock.json`, `docs/index.html`: версия обновлена до `1.2.2`.
- `scripts/patch-penguinmod-paint.cjs`, `webpack.config.cjs`:
  - Все фирменные голубые цвета PenguinMod (`#00c3ff`, `#007da3`, `hsla(194, 100%, 50%, ...)`) в `scratch-paint` (`src/css/colors.css`, `color-picker.css`, `confirmation.css` и 34 `.svg` иконках) автоматически переводятся на зелёный акцент UliBlock (`#22a630` / `#177421`) и CSS-переменные темы (`--paint-looks-secondary`, `--paint-looks-transparent`, `--looks-secondary-dark`).
  - Редактор костюмов теперь зелёный по умолчанию и поддерживает смену акцентного цвета в настройках и «Редакторе тем».

---

## Рекомендации по редкой синхронизации с upstream

1. **Обновление `TurboWarp/desktop`:** сравнить изменения в `src-main/`, `src-preload/`, `src-renderer/` и `package.json`, аккуратно перенести патчи, сохраняя `src-main/brand.js`, `src-main/extension-cache.js`, `src-main/update-checker.js`, редиректы `uliblock-ext-cache://` и `securityManager` в `desktop-hoc.jsx`.
2. **Обновление `TurboWarp/scratch-gui`:** обновить файлы в `packages/scratch-gui/`, сохраняя:
   - `packages/scratch-gui/package.json` (`scratch-paint` → `PenguinMod/PenguinMod-Paint`);
   - `src/lib/tw-scratch-render-fonts/` (14 шрифтов и лицензии);
   - `src/components/loader/` и `src/lib/brand.js`;
   - пустые JSON-библиотеки ассетов и правки меню в `sprite-selector`, `stage-selector`, `costume-tab`, `sound-tab`, `target-pane`;
   - карточку галереи сообщества в `src/lib/libraries/extensions/index.jsx` и `src/containers/extension-library.jsx`;
   - `src/generated/microbit-hex-url.cjs` и проверку `hexUrl` в `src/lib/microbit-update.js`.
