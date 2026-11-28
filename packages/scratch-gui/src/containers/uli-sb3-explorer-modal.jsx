import React from 'react';
import PropTypes from 'prop-types';
import {connect} from 'react-redux';
import VM from 'scratch-vm';
import {closeSb3ExplorerModal} from '../reducers/modals';
import {
    sanitizeName,
    fetchExtensionBytes,
    buildSb3ExplorerSnapshot,
    collectFilesUnderPath,
    exportSingleNode,
    exportNodesAsZip,
    exportSpritesAsSprite3
} from '../lib/uli-sb3-explorer';
import Sb3ExplorerModalComponent from '../components/uli-sb3-explorer/sb3-explorer-modal.jsx';

const textDecoder = new TextDecoder('utf-8', {fatal: false});

class UliSb3ExplorerModal extends React.Component {
    constructor (props) {
        super(props);
        const isRu = Boolean(props.locale && props.locale.toLowerCase().startsWith('ru'));
        const snapshot = buildSb3ExplorerSnapshot(props.vm, props.projectTitle, isRu);
        const defaultSpriteIds = snapshot.spriteEntries
            .filter(s => !s.isStage)
            .map(s => s.id);

        this.state = {
            snapshot,
            currentPath: '/',
            selectedItemPath: '/project.json',
            checkedPaths: [],
            collapsedPaths: [],
            searchQuery: '',
            exportMode: 'costumes',
            spriteExportAsZip: false,
            selectedSpriteIds: defaultSpriteIds,
            previewUrl: null,
            previewText: null,
            busy: false,
            statusMessage: '',
            errorMessage: ''
        };
    }

    isRu () {
        return Boolean(this.props.locale && this.props.locale.toLowerCase().startsWith('ru'));
    }

    componentDidMount () {
        this.loadPreviewForPath(this.state.selectedItemPath, this.state.snapshot);
    }

    componentWillUnmount () {
        this.revokePreviewUrl();
    }

    revokePreviewUrl () {
        if (this.state.previewUrl) {
            try {
                URL.revokeObjectURL(this.state.previewUrl);
            } catch (_e) {
                // ignore
            }
        }
    }

    async loadPreviewForPath (itemPath, snapshot = this.state.snapshot) {
        this.revokePreviewUrl();
        const isRu = this.isRu();
        const node = itemPath ? snapshot.nodesByPath[itemPath] : null;
        if (!node || node.type !== 'file') {
            this.setState({previewUrl: null, previewText: null});
            return;
        }

        if (node.kind === 'costume' || node.kind === 'sound') {
            const bytes = node.bytes || new Uint8Array(0);
            const url = URL.createObjectURL(new Blob([bytes], {type: node.mime || 'application/octet-stream'}));
            let svgText = null;
            if (node.ext === 'svg' && bytes.length < 40000) {
                svgText = textDecoder.decode(bytes);
            }
            this.setState({previewUrl: url, previewText: svgText});
            return;
        }

        if (node.kind === 'json' || node.kind === 'extension-builtin') {
            const fullText = node.text || '';
            const previewText = fullText.length > 20000 ?
                `${fullText.slice(0, 20000)}\n\n... (${isRu ? 'обрезано для предпросмотра; при скачивании файл полный' : 'truncated for preview; full file when downloaded'})` :
                fullText;
            this.setState({previewUrl: null, previewText});
            return;
        }

        if (node.kind === 'extension-js') {
            this.setState({
                previewUrl: null,
                previewText: isRu ? 'Загрузка исходного кода расширения...' : 'Loading extension source code...'
            });
            const {bytes} = await fetchExtensionBytes(node);
            if (this.state.selectedItemPath !== node.path) return;
            const decoded = textDecoder.decode(bytes);
            const previewText = decoded.length > 20000 ?
                `${decoded.slice(0, 20000)}\n\n... (${isRu ? 'обрезано для предпросмотра' : 'truncated for preview'})` :
                decoded;
            this.setState({previewUrl: null, previewText});
            return;
        }

        this.setState({previewUrl: null, previewText: null});
    }

    handleRefresh = () => {
        const isRu = this.isRu();
        const snapshot = buildSb3ExplorerSnapshot(this.props.vm, this.props.projectTitle, isRu);
        const currentPath = snapshot.nodesByPath[this.state.currentPath] ? this.state.currentPath : '/';
        const selectedItemPath = snapshot.nodesByPath[this.state.selectedItemPath] ?
            this.state.selectedItemPath :
            '/project.json';
        const defaultSpriteIds = snapshot.spriteEntries
            .filter(s => !s.isStage)
            .map(s => s.id);
        this.setState({
            snapshot,
            currentPath,
            selectedItemPath,
            checkedPaths: [],
            selectedSpriteIds: defaultSpriteIds,
            statusMessage: isRu ? 'Содержимое проекта обновлено' : 'Project snapshot refreshed',
            errorMessage: ''
        });
        this.loadPreviewForPath(selectedItemPath, snapshot);
    };

    handleNavigate = dirPath => {
        const {snapshot} = this.state;
        const target = snapshot.nodesByPath[dirPath];
        if (!target || target.type !== 'dir') return;

        // Ensure all ancestor folders of dirPath are expanded in the left tree
        const ancestors = [];
        let cursor = target.parentPath;
        while (cursor) {
            ancestors.push(cursor);
            const parentNode = snapshot.nodesByPath[cursor];
            cursor = parentNode ? parentNode.parentPath : null;
        }

        this.setState(prev => ({
            currentPath: dirPath,
            selectedItemPath: dirPath,
            collapsedPaths: prev.collapsedPaths.filter(p => ancestors.indexOf(p) === -1),
            searchQuery: '',
            statusMessage: '',
            errorMessage: ''
        }));
        this.loadPreviewForPath(dirPath, snapshot);
    };

    handleToggleCollapse = dirPath => {
        this.setState(prev => {
            const exists = prev.collapsedPaths.indexOf(dirPath) !== -1;
            const next = exists ?
                prev.collapsedPaths.filter(p => p !== dirPath) :
                [...prev.collapsedPaths, dirPath];
            return {collapsedPaths: next};
        });
    };

    handleExpandAll = () => {
        this.setState({collapsedPaths: []});
    };

    handleCollapseAll = () => {
        const {snapshot} = this.state;
        const allNestedDirs = Object.values(snapshot.nodesByPath)
            .filter(n => n.type === 'dir' && n.path !== '/')
            .map(n => n.path);
        this.setState({collapsedPaths: allNestedDirs});
    };

    handleSelectItem = item => {
        this.setState({
            selectedItemPath: item.path,
            statusMessage: '',
            errorMessage: ''
        });
        this.loadPreviewForPath(item.path);
    };

    handleToggleCheck = itemPath => {
        this.setState(prev => {
            const exists = prev.checkedPaths.indexOf(itemPath) !== -1;
            const next = exists ?
                prev.checkedPaths.filter(p => p !== itemPath) :
                [...prev.checkedPaths, itemPath];
            return {checkedPaths: next};
        });
    };

    handleCheckAllInFolder = items => {
        this.setState(prev => {
            const set = new Set(prev.checkedPaths);
            items.forEach(item => set.add(item.path));
            return {checkedPaths: Array.from(set)};
        });
    };

    handleClearChecks = () => {
        this.setState({checkedPaths: []});
    };

    handleToggleSpriteId = id => {
        this.setState(prev => {
            const exists = prev.selectedSpriteIds.indexOf(id) !== -1;
            const next = exists ?
                prev.selectedSpriteIds.filter(x => x !== id) :
                [...prev.selectedSpriteIds, id];
            return {selectedSpriteIds: next};
        });
    };

    handleDownloadSelectedNode = async node => {
        const isRu = this.isRu();
        this.setState({
            busy: true,
            statusMessage: isRu ? `Экспорт ${node.name}...` : `Exporting ${node.name}...`,
            errorMessage: ''
        });
        try {
            await exportSingleNode(this.props.vm, node);
            this.setState({
                busy: false,
                statusMessage: isRu ? `Скачан файл ${node.name}` : `Downloaded ${node.name}`
            });
        } catch (err) {
            this.setState({busy: false, errorMessage: err.message || String(err)});
        }
    };

    handleRunExport = async () => {
        const isRu = this.isRu();
        const {snapshot, checkedPaths, exportMode, spriteExportAsZip, selectedSpriteIds} = this.state;
        const projectBase = sanitizeName(this.props.projectTitle || 'uliblock-project', 'uliblock-project');

        this.setState({
            busy: true,
            statusMessage: isRu ? 'Подготовка экспорта...' : 'Preparing export...',
            errorMessage: ''
        });
        try {
            if (exportMode === 'checked') {
                const uniqueMap = new Map();
                checkedPaths.forEach(p => {
                    collectFilesUnderPath(snapshot.nodesByPath, p).forEach(fileNode => {
                        uniqueMap.set(fileNode.path, fileNode);
                    });
                });
                const files = Array.from(uniqueMap.values());
                if (files.length === 0) {
                    throw new Error(isRu ?
                        'Отметьте хотя бы один файл или непустую папку.' :
                        'Select at least one file or non-empty folder.');
                }
                if (files.length === 1) {
                    await exportSingleNode(this.props.vm, files[0]);
                    this.setState({
                        busy: false,
                        statusMessage: isRu ? `Экспортирован файл ${files[0].name}` : `Exported ${files[0].name}`
                    });
                    return;
                }
                await exportNodesAsZip(
                    this.props.vm,
                    files,
                    `${projectBase}-selected.zip`,
                    (done, total, name) => {
                        this.setState({
                            statusMessage: isRu ? `Упаковка ${done}/${total}: ${name}` : `Packing ${done}/${total}: ${name}`
                        });
                    }
                );
                this.setState({
                    busy: false,
                    statusMessage: isRu ?
                        `Сохранено ${files.length} файлов в ${projectBase}-selected.zip` :
                        `Saved ${files.length} files to ${projectBase}-selected.zip`
                });
                return;
            }

            if (exportMode === 'costumes') {
                if (snapshot.costumeNodes.length === 0) {
                    throw new Error(isRu ? 'В проекте нет костюмов и фонов.' : 'No costumes or backdrops in this project.');
                }
                await exportNodesAsZip(
                    this.props.vm,
                    snapshot.costumeNodes,
                    `${projectBase}-costumes.zip`,
                    (done, total, name) => {
                        this.setState({
                            statusMessage: isRu ? `Костюмы ${done}/${total}: ${name}` : `Costumes ${done}/${total}: ${name}`
                        });
                    }
                );
                this.setState({
                    busy: false,
                    statusMessage: isRu ?
                        `Экспортировано костюмов и фонов: ${snapshot.costumeNodes.length}` :
                        `Exported costumes & backdrops: ${snapshot.costumeNodes.length}`
                });
                return;
            }

            if (exportMode === 'sounds') {
                if (snapshot.soundNodes.length === 0) {
                    throw new Error(isRu ? 'В проекте нет звуков.' : 'No sounds in this project.');
                }
                await exportNodesAsZip(
                    this.props.vm,
                    snapshot.soundNodes,
                    `${projectBase}-sounds.zip`,
                    (done, total, name) => {
                        this.setState({
                            statusMessage: isRu ? `Звуки ${done}/${total}: ${name}` : `Sounds ${done}/${total}: ${name}`
                        });
                    }
                );
                this.setState({
                    busy: false,
                    statusMessage: isRu ?
                        `Экспортировано звуков: ${snapshot.soundNodes.length}` :
                        `Exported sounds: ${snapshot.soundNodes.length}`
                });
                return;
            }

            if (exportMode === 'sprites') {
                const chosen = snapshot.spriteEntries.filter(
                    s => !s.isStage && selectedSpriteIds.indexOf(s.id) !== -1
                );
                if (chosen.length === 0) {
                    throw new Error(isRu ?
                        'Выберите хотя бы один спрайт для экспорта в .sprite3.' :
                        'Select at least one sprite to export as .sprite3.');
                }
                await exportSpritesAsSprite3(
                    this.props.vm,
                    chosen,
                    spriteExportAsZip,
                    `${projectBase}-sprites.zip`,
                    (done, total, name) => {
                        this.setState({
                            statusMessage: isRu ?
                                `Экспорт .sprite3 (${done}/${total}): ${name}` :
                                `Exporting .sprite3 (${done}/${total}): ${name}`
                        });
                    },
                    isRu
                );
                this.setState({
                    busy: false,
                    statusMessage: spriteExportAsZip && chosen.length > 1 ?
                        (isRu ?
                            `Сохранено ${chosen.length} спрайтов в ${projectBase}-sprites.zip` :
                            `Saved ${chosen.length} sprites to ${projectBase}-sprites.zip`) :
                        (isRu ?
                            `Экспортировано спрайтов .sprite3: ${chosen.length}` :
                            `Exported .sprite3 sprites: ${chosen.length}`)
                });
                return;
            }

            if (exportMode === 'extensions') {
                const extFolderFiles = collectFilesUnderPath(snapshot.nodesByPath, '/extensions');
                if (extFolderFiles.length === 0) {
                    throw new Error(isRu ? 'В проекте нет расширений.' : 'No extensions in this project.');
                }
                await exportNodesAsZip(
                    this.props.vm,
                    extFolderFiles,
                    `${projectBase}-extensions.zip`,
                    (done, total, name) => {
                        this.setState({
                            statusMessage: isRu ? `Расширения ${done}/${total}: ${name}` : `Extensions ${done}/${total}: ${name}`
                        });
                    }
                );
                this.setState({
                    busy: false,
                    statusMessage: isRu ?
                        `Экспортированы расширения (${snapshot.stats.extensionCount})` :
                        `Exported extensions (${snapshot.stats.extensionCount})`
                });
                return;
            }

            if (exportMode === 'all') {
                await exportNodesAsZip(
                    this.props.vm,
                    snapshot.allFileNodes,
                    `${projectBase}-explorer.zip`,
                    (done, total, name) => {
                        this.setState({
                            statusMessage: isRu ? `Упаковка ${done}/${total}: ${name}` : `Packing ${done}/${total}: ${name}`
                        });
                    }
                );
                this.setState({
                    busy: false,
                    statusMessage: isRu ?
                        `Экспортировано всё дерево проекта (${snapshot.allFileNodes.length} файлов)` :
                        `Exported full project tree (${snapshot.allFileNodes.length} files)`
                });
            }
        } catch (err) {
            this.setState({
                busy: false,
                errorMessage: err.message || String(err)
            });
        }
    };

    render () {
        return (
            <Sb3ExplorerModalComponent
                isRu={this.isRu()}
                snapshot={this.state.snapshot}
                currentPath={this.state.currentPath}
                selectedItemPath={this.state.selectedItemPath}
                checkedPaths={this.state.checkedPaths}
                collapsedPaths={this.state.collapsedPaths}
                searchQuery={this.state.searchQuery}
                exportMode={this.state.exportMode}
                spriteExportAsZip={this.state.spriteExportAsZip}
                selectedSpriteIds={this.state.selectedSpriteIds}
                previewUrl={this.state.previewUrl}
                previewText={this.state.previewText}
                busy={this.state.busy}
                statusMessage={this.state.statusMessage}
                errorMessage={this.state.errorMessage}
                onClose={this.props.onClose}
                onRefresh={this.handleRefresh}
                onNavigate={this.handleNavigate}
                onToggleCollapse={this.handleToggleCollapse}
                onExpandAll={this.handleExpandAll}
                onCollapseAll={this.handleCollapseAll}
                onSelectItem={this.handleSelectItem}
                onToggleCheck={this.handleToggleCheck}
                onCheckAllInFolder={this.handleCheckAllInFolder}
                onClearChecks={this.handleClearChecks}
                onSearchChange={searchQuery => this.setState({searchQuery})}
                onExportModeChange={exportMode => this.setState({exportMode, errorMessage: '', statusMessage: ''})}
                onToggleSpriteExportAsZip={() => this.setState(prev => ({spriteExportAsZip: !prev.spriteExportAsZip}))}
                onToggleSpriteId={this.handleToggleSpriteId}
                onDownloadSelectedNode={this.handleDownloadSelectedNode}
                onRunExport={this.handleRunExport}
            />
        );
    }
}

UliSb3ExplorerModal.propTypes = {
    locale: PropTypes.string,
    vm: PropTypes.instanceOf(VM).isRequired,
    projectTitle: PropTypes.string,
    onClose: PropTypes.func.isRequired
};

const mapStateToProps = state => ({
    locale: state.locales.locale,
    vm: state.scratchGui.vm,
    projectTitle: state.scratchGui.projectTitle
});

const mapDispatchToProps = dispatch => ({
    onClose: () => dispatch(closeSb3ExplorerModal())
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(UliSb3ExplorerModal);
