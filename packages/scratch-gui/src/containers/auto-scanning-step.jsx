import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';
import ScanningStepComponent, {PHASES} from '../components/connection-modal/auto-scanning-step.jsx';
import VM from 'scratch-vm';

class AutoScanningStep extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handlePeripheralListUpdate',
            'handlePeripheralScanTimeout',
            'handlePickerCancelled',
            'handleOpenABB',
            'handleStartScan',
            'handleRefresh'
        ]);
        this.state = {
            phase: PHASES.prescan,
            abbPickerActive: false
        };
        this._unsubAbbStatus = null;
        this._unsubAbbCancel = null;
    }
    componentDidMount () {
        if (typeof window !== 'undefined' && window.UliABB) {
            if (window.UliABB.getConfig) {
                window.UliABB.getConfig()
                    .then(cfg => this.setState({
                        abbPickerActive: Boolean(cfg && cfg.enabled && cfg.selectionMode === 'picker')
                    }))
                    .catch(() => {});
            }
            if (window.UliABB.onStatusChanged) {
                this._unsubAbbStatus = window.UliABB.onStatusChanged(status => {
                    const cfg = status && status.config;
                    this.setState({
                        abbPickerActive: Boolean(cfg && cfg.enabled && cfg.selectionMode === 'picker')
                    });
                });
            }
            if (window.UliABB.onPickerCancelled) {
                this._unsubAbbCancel = window.UliABB.onPickerCancelled(this.handlePickerCancelled);
            }
        }
    }
    componentWillUnmount () {
        // @todo: stop the peripheral scan here
        this.unbindPeripheralUpdates();
        if (this._unsubAbbStatus) {
            this._unsubAbbStatus();
            this._unsubAbbStatus = null;
        }
        if (this._unsubAbbCancel) {
            this._unsubAbbCancel();
            this._unsubAbbCancel = null;
        }
    }
    handlePickerCancelled () {
        if (this.state.phase === PHASES.pressbutton) {
            this.setState({
                phase: PHASES.notfound
            });
            this.unbindPeripheralUpdates();
        }
    }
    handleOpenABB () {
        if (typeof window !== 'undefined' && window.UliABB && window.UliABB.openWindow) {
            window.UliABB.openWindow({focusTab: 'devices'});
        }
    }
    handlePeripheralScanTimeout () {
        if (this.state.abbPickerActive) {
            return;
        }
        this.setState({
            phase: PHASES.notfound
        });
        this.unbindPeripheralUpdates();
    }
    handlePeripheralListUpdate (newList) {
        // TODO: sort peripherals by signal strength? so they don't jump around
        const peripheralArray = Object.keys(newList).map(id =>
            newList[id]
        );
        if (peripheralArray.length > 0) {
            this.props.onConnecting(peripheralArray[0].peripheralId);
        }
    }
    bindPeripheralUpdates () {
        this.props.vm.on(
            'PERIPHERAL_LIST_UPDATE', this.handlePeripheralListUpdate);
        this.props.vm.on(
            'PERIPHERAL_SCAN_TIMEOUT', this.handlePeripheralScanTimeout);
    }
    unbindPeripheralUpdates () {
        this.props.vm.removeListener(
            'PERIPHERAL_LIST_UPDATE', this.handlePeripheralListUpdate);
        this.props.vm.removeListener(
            'PERIPHERAL_SCAN_TIMEOUT', this.handlePeripheralScanTimeout);
    }
    handleRefresh () {
        // @todo: stop the peripheral scan here, it is more important for auto scan
        // due to timeout and cancellation
        if (typeof window !== 'undefined' && window.UliABB && window.UliABB.cancelPicker) {
            window.UliABB.cancelPicker().catch(() => {});
        }
        this.setState({
            phase: PHASES.prescan
        });
        this.unbindPeripheralUpdates();
    }
    handleStartScan () {
        this.bindPeripheralUpdates();
        this.props.vm.scanForPeripheral(this.props.extensionId);
        this.setState({
            phase: PHASES.pressbutton
        });

    }
    render () {
        return (
            <ScanningStepComponent
                connectionTipIconURL={this.props.connectionTipIconURL}
                phase={this.state.phase}
                title={this.props.extensionId}
                onOpenABB={
                    typeof window !== 'undefined' && window.UliABB && window.UliABB.openWindow ?
                        this.handleOpenABB :
                        null
                }
                onRefresh={this.handleRefresh}
                onStartScan={this.handleStartScan}
                onUpdatePeripheral={this.props.onUpdatePeripheral}
            />
        );
    }
}

AutoScanningStep.propTypes = {
    connectionTipIconURL: PropTypes.string,
    extensionId: PropTypes.string.isRequired,
    onConnecting: PropTypes.func.isRequired,
    onUpdatePeripheral: PropTypes.func,
    vm: PropTypes.instanceOf(VM).isRequired
};

export default AutoScanningStep;
