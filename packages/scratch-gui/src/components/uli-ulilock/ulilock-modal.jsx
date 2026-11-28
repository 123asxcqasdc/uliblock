import React from 'react';
import PropTypes from 'prop-types';
import Box from '../box/box.jsx';
import Modal from '../../containers/modal.jsx';
import {getPasswordStrength} from '../../lib/uli-ulilock';
import styles from './ulilock-modal.css';

const UlilockModalComponent = ({
    isRu,
    mode,
    fileName,
    hint,
    password,
    confirmPassword,
    hintInput,
    showPassword,
    busy,
    errorMessage,
    desktopAvailable,
    onPasswordChange,
    onConfirmPasswordChange,
    onHintInputChange,
    onToggleShowPassword,
    onSubmit,
    onCancel
}) => {
    const isUnlock = mode === 'unlock';
    const title = isUnlock ?
        (isRu ? 'UliLock — Расшифровать проект' : 'UliLock — Unlock Project') :
        (isRu ? 'UliLock — Зашифровать проект (.ulilk)' : 'UliLock — Encrypt Project (.ulilk)');

    const strength = getPasswordStrength(password);
    const strengthLabel = [
        '',
        isRu ? 'Слабый' : 'Weak',
        isRu ? 'Средний' : 'Medium',
        isRu ? 'Надёжный' : 'Strong'
    ][strength];
    const strengthClass = [
        '',
        styles.strengthWeak,
        styles.strengthMedium,
        styles.strengthStrong
    ][strength];

    return (
        <Modal
            className={styles.modalContent}
            contentLabel={title}
            id="ulilockModal"
            onRequestClose={onCancel}
        >
            <form
                className={styles.body}
                onSubmit={e => {
                    e.preventDefault();
                    onSubmit();
                }}
            >
                <div className={styles.hero}>
                    <div className={styles.heroBadge}>
                        {isUnlock ? '🔓' : '🔐'}
                    </div>
                    <div style={{minWidth: 0, flex: 1}}>
                        <div className={styles.heroTitle}>
                            {isUnlock ?
                                (isRu ? 'Проект защищён паролем UliLock' : 'Project Protected with UliLock') :
                                (isRu ? 'Защищённый формат .ulilk (AES-256-GCM)' : 'Encrypted .ulilk Format (AES-256-GCM)')}
                        </div>
                        <div className={styles.heroDesc}>
                            {isUnlock ?
                                (isRu ?
                                    'Введите пароль, чтобы расшифровать и открыть проект в редакторе.' :
                                    'Enter the password to decrypt and open this project in the editor.') :
                                (isRu ?
                                    'Весь проект (блоки, костюмы, звуки и расширения) будет зашифрован паролем в файл .ulilk.' :
                                    'The entire project (blocks, costumes, sounds, and extensions) will be password-encrypted into a .ulilk file.')}
                        </div>
                        {isUnlock && fileName ? (
                            <div
                                className={styles.filePill}
                                title={fileName}
                            >
                                {fileName}
                            </div>
                        ) : null}
                    </div>
                </div>

                {isUnlock && hint ? (
                    <div className={styles.hintBox}>
                        <strong>{isRu ? 'Подсказка: ' : 'Hint: '}</strong>
                        {hint}
                    </div>
                ) : null}

                {!desktopAvailable ? (
                    <div className={styles.errorBox}>
                        {isRu ?
                            'Шифрование .ulilk доступно только в настольном приложении UliBlock.' :
                            '.ulilk encryption is only available in the UliBlock desktop app.'}
                    </div>
                ) : null}

                <div className={styles.field}>
                    <label className={styles.label}>
                        {isRu ? 'Пароль' : 'Password'}
                    </label>
                    <div className={styles.passwordRow}>
                        <input
                            autoFocus
                            className={styles.input}
                            disabled={busy || !desktopAvailable}
                            placeholder={isRu ? 'Введите пароль...' : 'Enter password...'}
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={e => onPasswordChange(e.target.value)}
                        />
                        <button
                            className={styles.toggleBtn}
                            title={showPassword ?
                                (isRu ? 'Скрыть пароль' : 'Hide password') :
                                (isRu ? 'Показать пароль' : 'Show password')}
                            type="button"
                            onClick={onToggleShowPassword}
                        >
                            {showPassword ? '🙈' : '👁'}
                        </button>
                    </div>
                    {!isUnlock && password ? (
                        <div className={styles.strengthRow}>
                            <div className={styles.strengthBars}>
                                <div className={`${styles.strengthBar} ${strength >= 1 ? strengthClass : ''}`} />
                                <div className={`${styles.strengthBar} ${strength >= 2 ? strengthClass : ''}`} />
                                <div className={`${styles.strengthBar} ${strength >= 3 ? strengthClass : ''}`} />
                            </div>
                            <span className={styles.strengthText}>{strengthLabel}</span>
                        </div>
                    ) : null}
                </div>

                {!isUnlock ? (
                    <React.Fragment>
                        <div className={styles.field}>
                            <label className={styles.label}>
                                {isRu ? 'Повторите пароль' : 'Confirm password'}
                            </label>
                            <input
                                className={styles.input}
                                disabled={busy || !desktopAvailable}
                                placeholder={isRu ? 'Повторите пароль...' : 'Repeat password...'}
                                type={showPassword ? 'text' : 'password'}
                                value={confirmPassword}
                                onChange={e => onConfirmPasswordChange(e.target.value)}
                            />
                        </div>
                        <div className={styles.field}>
                            <label className={styles.label}>
                                {isRu ? 'Подсказка к паролю (необязательно)' : 'Password hint (optional)'}
                            </label>
                            <input
                                className={styles.input}
                                disabled={busy || !desktopAvailable}
                                maxLength={200}
                                placeholder={isRu ? 'Например: дата первой игры...' : 'e.g. name of my first sprite...'}
                                type="text"
                                value={hintInput}
                                onChange={e => onHintInputChange(e.target.value)}
                            />
                        </div>
                        <div className={styles.warningNote}>
                            {isRu ?
                                'Важно: восстановить файл .ulilk без пароля невозможно. Храните пароль в надёжном месте.' :
                                'Important: a .ulilk file cannot be recovered without its password. Keep your password safe.'}
                        </div>
                    </React.Fragment>
                ) : null}

                {errorMessage ? (
                    <div className={styles.errorBox}>{errorMessage}</div>
                ) : null}

                <Box className={styles.footer}>
                    <button
                        className={styles.btn}
                        disabled={busy}
                        type="button"
                        onClick={onCancel}
                    >
                        {isRu ? 'Отмена' : 'Cancel'}
                    </button>
                    <button
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        disabled={busy || !desktopAvailable || !password}
                        type="submit"
                    >
                        {busy ?
                            (isRu ? 'Обработка...' : 'Processing...') :
                            (isUnlock ?
                                (isRu ? 'Расшифровать и открыть' : 'Unlock & Open') :
                                (isRu ? 'Зашифровать и сохранить...' : 'Encrypt & Save...'))}
                    </button>
                </Box>
            </form>
        </Modal>
    );
};

UlilockModalComponent.propTypes = {
    isRu: PropTypes.bool.isRequired,
    mode: PropTypes.oneOf(['unlock', 'encrypt']).isRequired,
    fileName: PropTypes.string,
    hint: PropTypes.string,
    password: PropTypes.string.isRequired,
    confirmPassword: PropTypes.string.isRequired,
    hintInput: PropTypes.string.isRequired,
    showPassword: PropTypes.bool.isRequired,
    busy: PropTypes.bool.isRequired,
    errorMessage: PropTypes.string.isRequired,
    desktopAvailable: PropTypes.bool.isRequired,
    onPasswordChange: PropTypes.func.isRequired,
    onConfirmPasswordChange: PropTypes.func.isRequired,
    onHintInputChange: PropTypes.func.isRequired,
    onToggleShowPassword: PropTypes.func.isRequired,
    onSubmit: PropTypes.func.isRequired,
    onCancel: PropTypes.func.isRequired
};

export default UlilockModalComponent;
