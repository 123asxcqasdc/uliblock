import React from 'react';
import PropTypes from 'prop-types';
import {connect} from 'react-redux';
import VM from 'scratch-vm';
import {
    closeResourceOptimizerModal,
    openCleanupProjectModal
} from '../reducers/modals';
import {activateTab} from '../reducers/editor-tab';
import {
    analyzeProjectResources,
    applyRecommendationAction,
    convertAllWavSoundsToMp3,
    convertSoundToMp3,
    deleteAllUnusedSounds,
    formatBytes,
    inspectExtensionUsage,
    removeExtensionFromProject
} from '../lib/uli-resource-optimizer';
import {isUliReducedMotion} from '../lib/uli-animations';
import ResourceOptimizerModalComponent from '../components/uli-resource-optimizer/resource-optimizer-modal.jsx';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

class UliResourceOptimizerModal extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            loading: true,
            busyActionId: '',
            analysis: null,
            analysisStage: {
                phase: 'snapshot',
                progress: 10,
                detail: ''
            },
            revealKey: 0,
            activeTab: 'recommendations',
            selectedCategory: 'all',
            statusMessage: '',
            errorMessage: '',
            extensionInspector: null,
            preserveRestOfScripts: true
        };
        this.mounted = false;
        this.handleRefresh = this.handleRefresh.bind(this);
        this.handleSelectTab = this.handleSelectTab.bind(this);
        this.handleSelectCategory = this.handleSelectCategory.bind(this);
        this.handleApplyRecommendation = this.handleApplyRecommendation.bind(this);
        this.handleInspectExtension = this.handleInspectExtension.bind(this);
        this.handleCloseExtensionInspector = this.handleCloseExtensionInspector.bind(this);
        this.handleRefreshExtensionInspector = this.handleRefreshExtensionInspector.bind(this);
        this.handleTogglePreserveScripts = this.handleTogglePreserveScripts.bind(this);
        this.handleConfirmRemoveExtension = this.handleConfirmRemoveExtension.bind(this);
        this.handleConvertSoundToMp3 = this.handleConvertSoundToMp3.bind(this);
        this.handleConvertAllWavToMp3 = this.handleConvertAllWavToMp3.bind(this);
        this.handleDeleteAllUnusedSounds = this.handleDeleteAllUnusedSounds.bind(this);
        this.handleNavigateToTargetCode = this.handleNavigateToTargetCode.bind(this);
        this.handleNavigateItem = this.handleNavigateItem.bind(this);
    }

    componentDidMount () {
        this.mounted = true;
        this.runAnalysis();
    }

    componentWillUnmount () {
        this.mounted = false;
    }

    isRu () {
        return Boolean(this.props.locale && this.props.locale.toLowerCase().startsWith('ru'));
    }

    async runAnalysis () {
        if (!this.mounted) return;
        const isRu = this.isRu();
        const startedAt = Date.now();
        this.setState({
            loading: true,
            errorMessage: '',
            analysisStage: {
                phase: 'snapshot',
                progress: 10,
                detail: isRu ? 'Подготовка анализа проекта...' : 'Preparing project scan...'
            }
        });
        try {
            const analysis = await analyzeProjectResources(this.props.vm, isRu, {
                onProgress: stage => {
                    if (!this.mounted) return;
                    this.setState({analysisStage: stage});
                }
            });
            if (!this.mounted) return;
            if (!isUliReducedMotion()) {
                const elapsed = Date.now() - startedAt;
                if (elapsed < 650) {
                    this.setState({
                        analysisStage: {
                            phase: 'done',
                            progress: 100,
                            detail: isRu ? 'Готово! Формируем отчёт...' : 'Ready! Preparing report...'
                        }
                    });
                    await sleep(Math.min(320, 650 - elapsed));
                    if (!this.mounted) return;
                }
            }
            this.setState(prev => ({
                loading: false,
                analysis,
                revealKey: prev.revealKey + 1,
                extensionInspector: prev.extensionInspector ?
                    inspectExtensionUsage(this.props.vm, prev.extensionInspector.extId, isRu) :
                    null
            }));
        } catch (err) {
            if (!this.mounted) return;
            this.setState({
                loading: false,
                errorMessage: err && err.message ? err.message : String(err)
            });
        }
    }

    handleRefresh () {
        this.setState({statusMessage: '', errorMessage: ''});
        this.runAnalysis();
    }

    handleSelectTab (tab) {
        this.setState(prev => ({
            activeTab: tab,
            selectedCategory: tab === 'resources' && prev.selectedCategory === 'all' ?
                'costumes' :
                prev.selectedCategory
        }));
    }

    handleSelectCategory (cat) {
        this.setState({selectedCategory: cat});
    }

    handleInspectExtension (extId) {
        if (!extId) return;
        const inspection = inspectExtensionUsage(this.props.vm, extId, this.isRu());
        this.setState({
            extensionInspector: inspection,
            statusMessage: '',
            errorMessage: ''
        });
    }

    handleCloseExtensionInspector () {
        this.setState({
            extensionInspector: null,
            errorMessage: ''
        });
    }

    handleRefreshExtensionInspector () {
        this.setState(prev => {
            if (!prev.extensionInspector) return null;
            return {
                extensionInspector: inspectExtensionUsage(
                    this.props.vm,
                    prev.extensionInspector.extId,
                    this.isRu()
                )
            };
        });
    }

    handleTogglePreserveScripts (preserve) {
        this.setState({preserveRestOfScripts: Boolean(preserve)});
    }

    async handleConfirmRemoveExtension (extId) {
        if (!extId) return;
        const isRu = this.isRu();
        this.setState({
            busyActionId: `remove-ext:${extId}`,
            statusMessage: '',
            errorMessage: ''
        });
        try {
            const res = removeExtensionFromProject(this.props.vm, extId, {
                preserveRestOfScripts: this.state.preserveRestOfScripts
            });
            const analysis = await analyzeProjectResources(this.props.vm, isRu);
            if (!this.mounted) return;
            this.setState({
                busyActionId: '',
                extensionInspector: null,
                analysis,
                statusMessage: isRu ?
                    `Расширение «${extId}» удалено из проекта (убрано блоков: ${res.removedBlocks}).` :
                    `Extension "${extId}" removed from project (blocks removed: ${res.removedBlocks}).`
            });
        } catch (err) {
            if (!this.mounted) return;
            this.setState({
                busyActionId: '',
                errorMessage: err && err.message ? err.message : String(err)
            });
        }
    }

    async handleConvertSoundToMp3 (item) {
        if (!item) return;
        const isRu = this.isRu();
        this.setState({
            busyActionId: `mp3:${item.id}`,
            statusMessage: '',
            errorMessage: ''
        });
        try {
            const res = await convertSoundToMp3(this.props.vm, item.targetId, item.soundIndex);
            const analysis = await analyzeProjectResources(this.props.vm, isRu);
            if (!this.mounted) return;
            this.setState({
                busyActionId: '',
                analysis,
                statusMessage: isRu ?
                    `Звук «${item.name}» переконвертирован в MP3: ${formatBytes(res.beforeBytes, true)} → ${formatBytes(res.afterBytes, true)} (сэкономлено ${formatBytes(res.savedBytes, true)}).` :
                    `Converted "${item.name}" to MP3: ${formatBytes(res.beforeBytes, false)} → ${formatBytes(res.afterBytes, false)} (saved ${formatBytes(res.savedBytes, false)}).`
            });
        } catch (err) {
            if (!this.mounted) return;
            this.setState({
                busyActionId: '',
                errorMessage: err && err.message ? err.message : String(err)
            });
        }
    }

    formatBulkMp3Status (res, isRu) {
        const failNote = res.failedCount > 0 ?
            (isRu ? ` (ошибок: ${res.failedCount})` : ` (${res.failedCount} failed)`) :
            '';
        return isRu ?
            `Сжато звуков в MP3: ${res.convertedCount} (${formatBytes(res.beforeBytes, true)} → ${formatBytes(res.afterBytes, true)}, сэкономлено ${formatBytes(res.savedBytes, true)})${failNote}.` :
            `Compressed ${res.convertedCount} sound(s) to MP3 (${formatBytes(res.beforeBytes, false)} → ${formatBytes(res.afterBytes, false)}, saved ${formatBytes(res.savedBytes, false)})${failNote}.`;
    }

    formatBulkUnusedSoundsStatus (res, isRu) {
        return isRu ?
            `Удалено неиспользуемых звуков: ${res.deletedCount} (в ${res.targetCount} спрайтах).` :
            `Deleted ${res.deletedCount} unused sound(s) across ${res.targetCount} sprite(s).`;
    }

    async handleConvertAllWavToMp3 (items) {
        if (!Array.isArray(items) || items.length === 0) return;
        const isRu = this.isRu();
        this.setState({
            busyActionId: 'bulk-mp3',
            statusMessage: '',
            errorMessage: ''
        });
        try {
            const res = await convertAllWavSoundsToMp3(this.props.vm, items);
            const analysis = await analyzeProjectResources(this.props.vm, isRu);
            if (!this.mounted) return;
            this.setState({
                busyActionId: '',
                analysis,
                statusMessage: this.formatBulkMp3Status(res, isRu)
            });
        } catch (err) {
            if (!this.mounted) return;
            this.setState({
                busyActionId: '',
                errorMessage: err && err.message ? err.message : String(err)
            });
        }
    }

    async handleDeleteAllUnusedSounds (items) {
        if (!Array.isArray(items) || items.length === 0) return;
        const isRu = this.isRu();
        this.setState({
            busyActionId: 'bulk-delete-unused-sounds',
            statusMessage: '',
            errorMessage: ''
        });
        try {
            const res = deleteAllUnusedSounds(this.props.vm, items);
            const analysis = await analyzeProjectResources(this.props.vm, isRu);
            if (!this.mounted) return;
            this.setState({
                busyActionId: '',
                analysis,
                statusMessage: this.formatBulkUnusedSoundsStatus(res, isRu)
            });
        } catch (err) {
            if (!this.mounted) return;
            this.setState({
                busyActionId: '',
                errorMessage: err && err.message ? err.message : String(err)
            });
        }
    }

    handleNavigateToTargetCode (targetId) {
        const vm = this.props.vm;
        if (!vm || !targetId) return;
        if (typeof vm.setEditingTarget === 'function') {
            vm.setEditingTarget(targetId);
        }
        this.props.onActivateTab(0);
        this.props.onClose();
    }

    async handleApplyRecommendation (rec) {
        if (!rec) return;
        if (rec.actionType === 'inspect-extension' && rec.payload && rec.payload.extId) {
            this.handleInspectExtension(rec.payload.extId);
            return;
        }
        const isRu = this.isRu();
        this.setState({busyActionId: rec.id, statusMessage: '', errorMessage: ''});
        try {
            const res = await applyRecommendationAction({
                vm: this.props.vm,
                recommendation: rec,
                onActivateTab: this.props.onActivateTab,
                onOpenCleanup: this.props.onOpenCleanup,
                onCloseModal: this.props.onClose
            });
            if (res.navigated) return;
            if (res.applied) {
                const analysis = await analyzeProjectResources(this.props.vm, isRu);
                if (!this.mounted) return;
                let statusMessage = isRu ?
                    `Готово! Применена оптимизация: ${rec.title}` :
                    `Done! Applied optimization: ${rec.title}`;
                if (rec.actionType === 'convert-sound-to-mp3' && res.result) {
                    statusMessage = isRu ?
                        `Звук переконвертирован в MP3: ${formatBytes(res.result.beforeBytes, true)} → ${formatBytes(res.result.afterBytes, true)} (экономия ${formatBytes(res.result.savedBytes, true)}).` :
                        `Converted to MP3: ${formatBytes(res.result.beforeBytes, false)} → ${formatBytes(res.result.afterBytes, false)} (saved ${formatBytes(res.result.savedBytes, false)}).`;
                } else if (rec.actionType === 'convert-all-sounds-to-mp3' && res.result) {
                    statusMessage = this.formatBulkMp3Status(res.result, isRu);
                } else if (rec.actionType === 'delete-all-unused-sounds' && res.result) {
                    statusMessage = this.formatBulkUnusedSoundsStatus(res.result, isRu);
                }
                this.setState({
                    busyActionId: '',
                    analysis,
                    statusMessage
                });
            } else {
                if (!this.mounted) return;
                this.setState({busyActionId: ''});
            }
        } catch (err) {
            if (!this.mounted) return;
            this.setState({
                busyActionId: '',
                errorMessage: err && err.message ? err.message : String(err)
            });
        }
    }

    handleNavigateItem (item) {
        const vm = this.props.vm;
        if (!vm || !item) return;
        if (item.targetId && typeof vm.setEditingTarget === 'function') {
            vm.setEditingTarget(item.targetId);
        }
        if (item.category === 'costumes') {
            const target = vm.runtime.getTargetById(item.targetId);
            if (target && typeof target.setCostume === 'function' && Number.isInteger(item.costumeIndex)) {
                target.setCostume(item.costumeIndex);
            }
            this.props.onActivateTab(1);
        } else if (item.category === 'sounds') {
            this.props.onActivateTab(2);
        } else if (item.category === 'code') {
            this.props.onActivateTab(0);
        }
        this.props.onClose();
    }

    render () {
        return (
            <ResourceOptimizerModalComponent
                activeTab={this.state.activeTab}
                analysis={this.state.analysis}
                analysisStage={this.state.analysisStage}
                busyActionId={this.state.busyActionId}
                errorMessage={this.state.errorMessage}
                extensionInspector={this.state.extensionInspector}
                isRu={this.isRu()}
                loading={this.state.loading}
                preserveRestOfScripts={this.state.preserveRestOfScripts}
                revealKey={this.state.revealKey}
                selectedCategory={this.state.selectedCategory}
                statusMessage={this.state.statusMessage}
                onApplyRecommendation={this.handleApplyRecommendation}
                onClose={this.props.onClose}
                onCloseExtensionInspector={this.handleCloseExtensionInspector}
                onConfirmRemoveExtension={this.handleConfirmRemoveExtension}
                onConvertAllWavToMp3={this.handleConvertAllWavToMp3}
                onConvertSoundToMp3={this.handleConvertSoundToMp3}
                onDeleteAllUnusedSounds={this.handleDeleteAllUnusedSounds}
                onInspectExtension={this.handleInspectExtension}
                onNavigateItem={this.handleNavigateItem}
                onNavigateToTargetCode={this.handleNavigateToTargetCode}
                onRefresh={this.handleRefresh}
                onRefreshExtensionInspector={this.handleRefreshExtensionInspector}
                onSelectCategory={this.handleSelectCategory}
                onSelectTab={this.handleSelectTab}
                onTogglePreserveScripts={this.handleTogglePreserveScripts}
            />
        );
    }
}

UliResourceOptimizerModal.propTypes = {
    locale: PropTypes.string,
    onActivateTab: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onOpenCleanup: PropTypes.func.isRequired,
    vm: PropTypes.instanceOf(VM).isRequired
};

const mapStateToProps = state => ({
    vm: state.scratchGui.vm,
    locale: state.locales.locale
});

const mapDispatchToProps = dispatch => ({
    onClose: () => dispatch(closeResourceOptimizerModal()),
    onActivateTab: tabIndex => dispatch(activateTab(tabIndex)),
    onOpenCleanup: () => dispatch(openCleanupProjectModal())
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(UliResourceOptimizerModal);
