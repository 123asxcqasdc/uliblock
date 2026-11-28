import React from 'react';
import PropTypes from 'prop-types';
import {connect} from 'react-redux';
import VM from 'scratch-vm';
import {closeUlilockModal} from '../reducers/modals';
import {setProjectTitle} from '../reducers/project-title';
import {setProjectUnchanged} from '../reducers/project-changed';
import {showAlertWithTimeout} from '../reducers/alerts';
import {
    consumePendingUlilockSession,
    isDesktopUliLockAvailable
} from '../lib/uli-ulilock';
import UlilockModalComponent from '../components/uli-ulilock/ulilock-modal.jsx';

class UliUlilockModal extends React.Component {
    constructor (props) {
        super(props);
        const session = consumePendingUlilockSession();
        this.unlockSession = session;
        this.resolved = false;

        this.state = {
            mode: session ? 'unlock' : 'encrypt',
            fileName: session ? session.fileName : '',
            hint: session ? session.hint : '',
            password: '',
            confirmPassword: '',
            hintInput: '',
            showPassword: false,
            busy: false,
            errorMessage: ''
        };
    }

    componentWillUnmount () {
        if (this.unlockSession && !this.resolved && this.unlockSession.reject) {
            const abortErr = new Error('Cancelled');
            abortErr.name = 'AbortError';
            this.unlockSession.reject(abortErr);
        }
    }

    isRu () {
        return Boolean(this.props.locale && this.props.locale.toLowerCase().startsWith('ru'));
    }

    handleCancel = () => {
        if (this.state.busy) return;
        this.props.onClose();
    };

    handleSubmit = async () => {
        const isRu = this.isRu();
        if (!isDesktopUliLockAvailable()) return;

        const {mode, password, confirmPassword, hintInput} = this.state;
        if (!password) {
            this.setState({
                errorMessage: isRu ? 'Введите пароль.' : 'Please enter a password.'
            });
            return;
        }

        if (mode === 'unlock') {
            this.setState({busy: true, errorMessage: ''});
            try {
                const res = await window.EditorPreload.ulilock.decrypt({
                    data: this.unlockSession.data,
                    password,
                    fileId: this.unlockSession.fileId
                });
                if (!res || !res.ok) {
                    this.setState({
                        busy: false,
                        errorMessage: isRu ?
                            'Неверный пароль или файл повреждён.' :
                            'Incorrect password or corrupted file.'
                    });
                    return;
                }
                this.resolved = true;
                const decryptedBytes = res.data;
                const resolver = this.unlockSession.resolve;
                const hint = res.hint || this.unlockSession.hint || '';
                this.props.onClose();
                resolver({
                    data: decryptedBytes.buffer.slice(
                        decryptedBytes.byteOffset,
                        decryptedBytes.byteOffset + decryptedBytes.byteLength
                    ),
                    password,
                    hint
                });
            } catch (err) {
                this.setState({
                    busy: false,
                    errorMessage: err.message || String(err)
                });
            }
            return;
        }

        // Encrypt & save mode
        if (password !== confirmPassword) {
            this.setState({
                errorMessage: isRu ? 'Пароли не совпадают.' : 'Passwords do not match.'
            });
            return;
        }

        this.setState({busy: true, errorMessage: ''});
        try {
            const sb3Bytes = await this.props.vm.saveProjectSb3('uint8array');
            const res = await window.EditorPreload.ulilock.encryptAndSave({
                data: sb3Bytes,
                password,
                hint: hintInput.trim(),
                suggestedName: this.props.projectTitle || 'UliBlock Project'
            });
            if (!res || res.canceled) {
                this.setState({busy: false});
                return;
            }

            const titleMatch = res.name.match(/^(.*)\.(?:sb[23]?|ulilk)$/i);
            if (titleMatch && titleMatch[1]) {
                this.props.onSetProjectTitle(titleMatch[1].substring(0, 100));
            }
            window.dispatchEvent(new CustomEvent('uliblock:ulilock-saved', {
                detail: {
                    id: res.id,
                    name: res.name
                }
            }));
            this.props.onProjectUnchanged();
            this.props.onShowSaveSuccessAlert();
            this.props.onClose();
        } catch (err) {
            this.setState({
                busy: false,
                errorMessage: err.message || String(err)
            });
        }
    };

    render () {
        return (
            <UlilockModalComponent
                busy={this.state.busy}
                confirmPassword={this.state.confirmPassword}
                desktopAvailable={isDesktopUliLockAvailable()}
                errorMessage={this.state.errorMessage}
                fileName={this.state.fileName}
                hint={this.state.hint}
                hintInput={this.state.hintInput}
                isRu={this.isRu()}
                mode={this.state.mode}
                password={this.state.password}
                showPassword={this.state.showPassword}
                onCancel={this.handleCancel}
                onConfirmPasswordChange={confirmPassword => this.setState({confirmPassword, errorMessage: ''})}
                onHintInputChange={hintInput => this.setState({hintInput})}
                onPasswordChange={password => this.setState({password, errorMessage: ''})}
                onSubmit={this.handleSubmit}
                onToggleShowPassword={() => this.setState(prev => ({showPassword: !prev.showPassword}))}
            />
        );
    }
}

UliUlilockModal.propTypes = {
    locale: PropTypes.string,
    projectTitle: PropTypes.string,
    vm: PropTypes.instanceOf(VM).isRequired,
    onClose: PropTypes.func.isRequired,
    onSetProjectTitle: PropTypes.func.isRequired,
    onProjectUnchanged: PropTypes.func.isRequired,
    onShowSaveSuccessAlert: PropTypes.func.isRequired
};

const mapStateToProps = state => ({
    locale: state.locales.locale,
    vm: state.scratchGui.vm,
    projectTitle: state.scratchGui.projectTitle
});

const mapDispatchToProps = dispatch => ({
    onClose: () => dispatch(closeUlilockModal()),
    onSetProjectTitle: title => dispatch(setProjectTitle(title)),
    onProjectUnchanged: () => dispatch(setProjectUnchanged()),
    onShowSaveSuccessAlert: () => showAlertWithTimeout(dispatch, 'twSaveToDiskSuccess')
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(UliUlilockModal);
