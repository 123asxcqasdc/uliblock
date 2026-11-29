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
    applyRecommendationAction
} from '../lib/uli-resource-optimizer';
import ResourceOptimizerModalComponent from '../components/uli-resource-optimizer/resource-optimizer-modal.jsx';

class UliResourceOptimizerModal extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            loading: true,
            busyActionId: '',
            analysis: null,
            activeTab: 'recommendations',
            selectedCategory: 'all',
            statusMessage: '',
            errorMessage: ''
        };
        this.mounted = false;
        this.handleRefresh = this.handleRefresh.bind(this);
        this.handleSelectTab = this.handleSelectTab.bind(this);
        this.handleSelectCategory = this.handleSelectCategory.bind(this);
        this.handleApplyRecommendation = this.handleApplyRecommendation.bind(this);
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
        this.setState({loading: true, errorMessage: ''});
        try {
            const analysis = await analyzeProjectResources(this.props.vm, this.isRu());
            if (!this.mounted) return;
            this.setState({
                loading: false,
                analysis
            });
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

    async handleApplyRecommendation (rec) {
        if (!rec) return;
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
                this.setState({
                    busyActionId: '',
                    analysis,
                    statusMessage: isRu ?
                        `Готово! Применена оптимизация: ${rec.title}` :
                        `Done! Applied optimization: ${rec.title}`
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
                busyActionId={this.state.busyActionId}
                errorMessage={this.state.errorMessage}
                isRu={this.isRu()}
                loading={this.state.loading}
                selectedCategory={this.state.selectedCategory}
                statusMessage={this.state.statusMessage}
                onApplyRecommendation={this.handleApplyRecommendation}
                onClose={this.props.onClose}
                onNavigateItem={this.handleNavigateItem}
                onRefresh={this.handleRefresh}
                onSelectCategory={this.handleSelectCategory}
                onSelectTab={this.handleSelectTab}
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
