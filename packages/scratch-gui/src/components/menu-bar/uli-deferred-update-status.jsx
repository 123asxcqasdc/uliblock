import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import styles from './uli-deferred-update-status.css';

const formatMB = bytes => (bytes / (1024 * 1024)).toFixed(1);

class UliDeferredUpdateStatus extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            snapshot: null
        };
        this.unsubscribe = null;
        this.handleDismissError = this.handleDismissError.bind(this);
    }

    componentDidMount () {
        if (typeof window === 'undefined' || !window.EditorPreload) {
            return;
        }
        if (typeof window.EditorPreload.onDeferredUpdateProgress === 'function') {
            this.unsubscribe = window.EditorPreload.onDeferredUpdateProgress(snapshot => {
                this.setState({snapshot});
            });
        }
        if (typeof window.EditorPreload.getDeferredUpdateState === 'function') {
            window.EditorPreload.getDeferredUpdateState()
                .then(snapshot => {
                    if (snapshot) {
                        this.setState({snapshot});
                    }
                })
                .catch(() => {});
        }
    }

    componentWillUnmount () {
        if (typeof this.unsubscribe === 'function') {
            this.unsubscribe();
            this.unsubscribe = null;
        }
    }

    handleDismissError (e) {
        e.stopPropagation();
        if (
            typeof window !== 'undefined' &&
            window.EditorPreload &&
            typeof window.EditorPreload.dismissDeferredUpdateError === 'function'
        ) {
            window.EditorPreload.dismissDeferredUpdateError().catch(() => {});
        }
    }

    render () {
        const {snapshot} = this.state;
        if (!snapshot || !snapshot.active || snapshot.status === 'idle' || snapshot.status === 'launched') {
            return null;
        }

        const isRu = Boolean(this.props.locale && this.props.locale.toLowerCase().startsWith('ru'));
        const versionLabel = snapshot.version ? `v${snapshot.version}` : '';

        if (snapshot.status === 'ready') {
            const label = isRu ?
                (versionLabel ? `Обновление ${versionLabel} готово` : 'Обновление готово') :
                (versionLabel ? `Update ${versionLabel} ready` : 'Update ready');
            const tooltip = isRu ?
                `Обновление ${versionLabel} скачано и установится автоматически после закрытия всех окон UliBlock.` :
                `Update ${versionLabel} downloaded and will install automatically once all UliBlock windows are closed.`;

            return (
                <div
                    className={classNames(styles.container, styles.ready)}
                    title={tooltip}
                >
                    <span className={styles.content}>
                        <svg
                            className={styles.icon}
                            viewBox="0 0 16 16"
                            fill="none"
                            aria-hidden="true"
                        >
                            <path
                                d="M3.2 8.4L6.4 11.6L12.8 4.8"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                        <span className={styles.label}>{label}</span>
                    </span>
                </div>
            );
        }

        if (snapshot.status === 'error') {
            const label = isRu ? 'Ошибка обновления' : 'Update error';
            const tooltip = isRu ?
                `Не удалось скачать обновление${snapshot.error ? `: ${snapshot.error}` : ''}` :
                `Failed to download update${snapshot.error ? `: ${snapshot.error}` : ''}`;

            return (
                <div
                    className={classNames(styles.container, styles.error)}
                    title={tooltip}
                >
                    <span className={styles.content}>
                        <svg
                            className={styles.icon}
                            viewBox="0 0 16 16"
                            fill="none"
                            aria-hidden="true"
                        >
                            <circle
                                cx="8"
                                cy="8"
                                r="6.25"
                                stroke="currentColor"
                                strokeWidth="1.5"
                            />
                            <path
                                d="M8 4.6V8.5M8 11.2V11.3"
                                stroke="currentColor"
                                strokeWidth="1.75"
                                strokeLinecap="round"
                            />
                        </svg>
                        <span className={styles.label}>{label}</span>
                    </span>
                    <button
                        type="button"
                        className={styles.dismissButton}
                        onClick={this.handleDismissError}
                        aria-label={isRu ? 'Скрыть' : 'Dismiss'}
                        title={isRu ? 'Скрыть' : 'Dismiss'}
                    >
                        {'×'}
                    </button>
                </div>
            );
        }

        const hasPercent = typeof snapshot.percent === 'number';
        const clampedPercent = hasPercent ? Math.max(0, Math.min(100, snapshot.percent)) : 0;
        const label = hasPercent ?
            (isRu ? `Обновление · ${clampedPercent}%` : `Updating · ${clampedPercent}%`) :
            (isRu ? 'Обновление…' : 'Updating…');

        let tooltip;
        if (hasPercent && snapshot.total > 0) {
            tooltip = isRu ?
                `Скачивание обновления ${versionLabel}: ${clampedPercent}% (${formatMB(snapshot.received)} / ${formatMB(snapshot.total)} МБ) — установится после закрытия всех окон` :
                `Downloading update ${versionLabel}: ${clampedPercent}% (${formatMB(snapshot.received)} / ${formatMB(snapshot.total)} MB) — will install after closing all windows`;
        } else {
            tooltip = snapshot.statusText || (isRu ?
                `Скачивание обновления ${versionLabel} в фоне — установится после закрытия всех окон` :
                `Downloading update ${versionLabel} in background — will install after closing all windows`);
        }

        return (
            <div
                className={classNames(styles.container, styles.downloading)}
                title={tooltip}
            >
                {hasPercent && (
                    <div
                        className={styles.progressFill}
                        style={{width: `${clampedPercent}%`}}
                    />
                )}
                <div className={styles.progressTrack}>
                    <div
                        className={classNames(styles.progressBar, {
                            [styles.indeterminate]: !hasPercent
                        })}
                        style={hasPercent ? {width: `${clampedPercent}%`} : undefined}
                    />
                </div>
                <span className={styles.content}>
                    <svg
                        className={styles.icon}
                        viewBox="0 0 16 16"
                        fill="none"
                        aria-hidden="true"
                    >
                        <path
                            d="M8 2.5V10.5M8 10.5L4.75 7.25M8 10.5L11.25 7.25M3 13H13"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </svg>
                    <span className={styles.label}>{label}</span>
                </span>
            </div>
        );
    }
}

UliDeferredUpdateStatus.propTypes = {
    locale: PropTypes.string
};

export default UliDeferredUpdateStatus;
