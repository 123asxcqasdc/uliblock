import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';
import ScanningStepComponent from '../components/connection-modal/scanning-step.jsx';
import VM from 'scratch-vm';

class ScanningStep extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handlePeripheralListUpdate',
            'handlePeripheralScanTimeout',
            'handlePickerCancelled',
            'handleOpenABB',
            'handleRefresh'
        ]);
        this.state = {
            scanning: true,
            peripheralList: [],
            abbPickerActive: false
        };
        this._unsubAbbStatus = null;
        this._unsubAbbCancel = null;
    }
    componentDidMount () {
        this.props.vm.scanForPeripheral(this.props.extensionId);
        this.props.vm.on(
            'PERIPHERAL_LIST_UPDATE', this.handlePeripheralListUpdate);
        this.props.vm.on(
            'PERIPHERAL_SCAN_TIMEOUT', this.handlePeripheralScanTimeout);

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
        this.props.vm.removeListener(
            'PERIPHERAL_LIST_UPDATE', this.handlePeripheralListUpdate);
        this.props.vm.removeListener(
            'PERIPHERAL_SCAN_TIMEOUT', this.handlePeripheralScanTimeout);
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
        this.setState({
            scanning: false,
            peripheralList: []
        });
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
            scanning: false,
            peripheralList: []
        });
    }
    handlePeripheralListUpdate (newList) {
        // TODO: sort peripherals by signal strength? so they don't jump around
        const peripheralArray = Object.keys(newList).map(id =>
            newList[id]
        );
        this.setState({peripheralList: peripheralArray});
    }
    handleRefresh () {
        this.props.vm.scanForPeripheral(this.props.extensionId);
        this.setState({
            scanning: true,
            peripheralList: []
        });
    }
    render () {
        return (
            <ScanningStepComponent
                connectionSmallIconURL={this.props.connectionSmallIconURL}
                peripheralList={this.state.peripheralList}
                phase={this.state.phase}
                scanning={this.state.scanning}
                title={this.props.extensionId}
                onConnected={this.props.onConnected}
                onConnecting={this.props.onConnecting}
                onOpenABB={
                    typeof window !== 'undefined' && window.UliABB && window.UliABB.openWindow ?
                        this.handleOpenABB :
                        null
                }
                onRefresh={this.handleRefresh}
                onUpdatePeripheral={this.props.onUpdatePeripheral}
            />
        );
    }
}

ScanningStep.propTypes = {
    connectionSmallIconURL: PropTypes.string,
    extensionId: PropTypes.string.isRequired,
    onConnected: PropTypes.func.isRequired,
    onConnecting: PropTypes.func.isRequired,
    onUpdatePeripheral: PropTypes.func,
    vm: PropTypes.instanceOf(VM).isRequired
};

export default ScanningStep;
