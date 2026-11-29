import React from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import Modal from '../../containers/modal.jsx';
import Box from '../box/box.jsx';
import {
    CATEGORIES,
    formatBytes,
    formatDuration
} from '../../lib/uli-resource-optimizer';
import styles from './resource-optimizer-modal.css';

const CATEGORY_META = {
    costumes: {
        color: '#7c5dfa',
        icon: '🖼️',
        ru: 'Костюмы',
        en: 'Costumes'
    },
    sounds: {
        color: '#cf63cf',
        icon: '🔊',
        ru: 'Звуки',
        en: 'Sounds'
    },
    code: {
        color: '#4c97ff',
        icon: '🧩',
        ru: 'Код',
        en: 'Code'
    },
    extensions: {
        color: '#0fbd8c',
        icon: '🔌',
        ru: 'Расширения',
        en: 'Extensions'
    },
    variables: {
        color: '#ff8c1a',
        icon: '📦',
        ru: 'Переменные и списки',
        en: 'Vars & Lists'
    }
};

const ResourceOptimizerModalComponent = ({
    isRu,
    loading,
    busyActionId,
    analysis,
    activeTab,
    selectedCategory,
    statusMessage,
    errorMessage,
    onSelectTab,
    onSelectCategory,
    onRefresh,
    onApplyRecommendation,
    onNavigateItem,
    onClose
}) => {
    const title = isRu ? 'Ресурс-оптимизатор проекта' : 'Project Resource Optimizer';
    const healthScore = analysis ? analysis.healthScore : 100;
    const healthClass = healthScore >= 80 ?
        styles.healthGood :
        (healthScore >= 50 ? styles.healthWarn : styles.healthBad);

    const recs = analysis ? analysis.recommendations : [];
    const filteredRecs = selectedCategory === 'all' ?
        recs :
        recs.filter(r => r.category === selectedCategory);

    const activeCatKey = selectedCategory === 'all' ? 'costumes' : selectedCategory;
    const activeItems = (analysis && analysis.itemsByCategory && analysis.itemsByCategory[activeCatKey]) || [];
    const maxItemBytes = activeItems.length > 0 ? Math.max(1, activeItems[0].rawBytes || 1) : 1;

    const getCatLabel = key => {
        const m = CATEGORY_META[key];
        return m ? (isRu ? m.ru : m.en) : key;
    };

    const getTierLabel = tier => {
        if (tier === 'high') return isRu ? '🔥 Высокая ценность' : '🔥 High value';
        if (tier === 'medium') return isRu ? '⚡ Средняя ценность' : '⚡ Medium value';
        return isRu ? '💡 Низкая ценность' : '💡 Low value';
    };

    const renderResourceDetail = item => {
        if (item.category === 'costumes') {
            const flags = [];
            flags.push(item.format.toUpperCase());
            if (item.hasEmbeddedRasterInSvg) flags.push(isRu ? 'растр внутри SVG' : 'embedded raster');
            if (item.shareCount > 1) flags.push(isRu ? `ссылок: ${item.shareCount}×` : `shared ${item.shareCount}×`);
            flags.push(item.isUsedInCode || item.isCurrent ?
                (isRu ? 'используется' : 'used') :
                (isRu ? 'не найден в коде' : 'not in code'));
            return flags.join(' · ');
        }
        if (item.category === 'sounds') {
            const flags = [item.format.toUpperCase()];
            if (item.durationSec > 0) flags.push(formatDuration(item.durationSec));
            if (item.rate > 0) flags.push(`${item.rate} Hz`);
            if (item.shareCount > 1) flags.push(isRu ? `копий/ссылок: ${item.shareCount}×` : `refs: ${item.shareCount}×`);
            flags.push(item.callsCount > 0 ?
                (isRu ? `вызовов: ${item.callsCount}` : `calls: ${item.callsCount}`) :
                (isRu ? 'нет прямых вызовов' : 'no direct calls'));
            return flags.join(' · ');
        }
        if (item.category === 'code') {
            const parts = [
                isRu ? `блоков: ${item.blockCount}` : `blocks: ${item.blockCount}`,
                isRu ? `скриптов: ${item.scriptCount}` : `scripts: ${item.scriptCount}`
            ];
            if (item.hatlessCount > 0) parts.push(isRu ? `бесшапочных: ${item.hatlessCount}` : `hatless: ${item.hatlessCount}`);
            return parts.join(' · ');
        }
        if (item.category === 'extensions') {
            const parts = [item.isCustom ? (isRu ? 'пользовательское' : 'custom') : (isRu ? 'встроенное' : 'built-in')];
            parts.push(item.isUsedInCode ? (isRu ? 'используется' : 'used') : (isRu ? 'не используется' : 'unused'));
            return parts.join(' · ');
        }
        if (item.category === 'variables') {
            const parts = [
                item.kind === 'list' ?
                    (isRu ? `список (${item.itemCount} элем.)` : `list (${item.itemCount} items)`) :
                    (isRu ? `переменная (${item.charLength} симв.)` : `var (${item.charLength} chars)`)
            ];
            parts.push(item.isUsed ? (isRu ? 'используется' : 'used') : (isRu ? 'не используется' : 'unused'));
            return parts.join(' · ');
        }
        return '';
    };

    return (
        <Modal
            className={styles.modalContent}
            contentLabel={title}
            id="uliResourceOptimizerModal"
            onRequestClose={onClose}
        >
            <Box className={styles.body}>
                <div className={styles.summaryGrid}>
                    <div className={styles.summaryCard}>
                        <span className={styles.summaryLabel}>
                            {isRu ? 'Размер файла .sb3' : '.sb3 file size'}
                        </span>
                        <span className={styles.summaryValue}>
                            {analysis ? formatBytes(analysis.sb3TotalBytes, isRu) : '—'}
                        </span>
                        <span className={styles.summarySub}>
                            {analysis ?
                                `${isRu ? 'Без сжатия' : 'Uncompressed'}: ${formatBytes(analysis.totalRawBytes, isRu)}` :
                                (isRu ? 'Сканирование...' : 'Scanning...')}
                        </span>
                    </div>

                    <div className={styles.summaryCard}>
                        <span className={styles.summaryLabel}>
                            {isRu ? 'Потенциал экономии' : 'Potential savings'}
                        </span>
                        <span className={styles.summaryValue}>
                            {analysis ? `~ ${formatBytes(analysis.potentialSavingsBytes, isRu)}` : '—'}
                        </span>
                        <span className={styles.summarySub}>
                            {analysis ?
                                (isRu ? `Найдено советов: ${recs.length}` : `Opportunities: ${recs.length}`) :
                                ''}
                        </span>
                    </div>

                    <div className={styles.summaryCard}>
                        <span className={styles.summaryLabel}>
                            {isRu ? 'Оценка оптимизации' : 'Optimization score'}
                        </span>
                        <span className={classNames(styles.summaryValue, healthClass)}>
                            {analysis ? `${healthScore} / 100` : '—'}
                        </span>
                        <span className={styles.summarySub}>
                            {analysis ?
                                (healthScore >= 80 ?
                                    (isRu ? 'Проект хорошо оптимизирован' : 'Well optimized') :
                                    (isRu ? 'Есть тяжёлые ресурсы' : 'Heavy resources found')) :
                                ''}
                        </span>
                    </div>

                    <button
                        className={styles.refreshBtn}
                        disabled={loading || Boolean(busyActionId)}
                        type="button"
                        onClick={onRefresh}
                    >
                        {loading ?
                            (isRu ? '⏳ Анализ...' : '⏳ Analyzing...') :
                            (isRu ? '🔄 Обновить' : '🔄 Refresh')}
                    </button>
                </div>

                {statusMessage ? (
                    <div className={styles.statusBanner}>{statusMessage}</div>
                ) : null}
                {errorMessage ? (
                    <div className={styles.errorBanner}>{errorMessage}</div>
                ) : null}

                {analysis ? (
                    <div className={styles.breakdownBox}>
                        <div className={styles.stackedBar}>
                            {CATEGORIES.map(catKey => {
                                const stat = analysis.categoryStats[catKey];
                                const pct = stat ? stat.pctOfSb3 : 0;
                                if (!stat || stat.compressedBytes <= 0) return null;
                                return (
                                    <div
                                        key={catKey}
                                        className={styles.stackedSeg}
                                        style={{
                                            width: `${Math.max(1.5, pct)}%`,
                                            backgroundColor: CATEGORY_META[catKey].color
                                        }}
                                        title={`${getCatLabel(catKey)}: ${formatBytes(stat.compressedBytes, isRu)} (${pct.toFixed(1)}%)`}
                                    />
                                );
                            })}
                        </div>

                        <div className={styles.catCards}>
                            {CATEGORIES.map(catKey => {
                                const stat = analysis.categoryStats[catKey];
                                const meta = CATEGORY_META[catKey];
                                const isActive = selectedCategory === catKey;
                                return (
                                    <button
                                        key={catKey}
                                        className={classNames(styles.catCard, {
                                            [styles.catCardActive]: isActive
                                        })}
                                        type="button"
                                        onClick={() => onSelectCategory(isActive && activeTab === 'recommendations' ? 'all' : catKey)}
                                    >
                                        <span className={styles.catCardHead}>
                                            <span
                                                className={styles.catDot}
                                                style={{backgroundColor: meta.color}}
                                            />
                                            <span>{meta.icon} {getCatLabel(catKey)}</span>
                                        </span>
                                        <span className={styles.catSize}>
                                            {formatBytes(stat.compressedBytes, isRu)}
                                        </span>
                                        <span className={styles.catMeta}>
                                            {stat.pctOfSb3.toFixed(1)}% · {stat.count} {isRu ? 'шт.' : 'items'}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ) : null}

                <div className={styles.tabsRow}>
                    <div className={styles.modeTabs}>
                        <button
                            className={classNames(styles.modeTab, {
                                [styles.modeTabActive]: activeTab === 'recommendations'
                            })}
                            type="button"
                            onClick={() => onSelectTab('recommendations')}
                        >
                            {isRu ? `✨ Рекомендации (${recs.length})` : `✨ Recommendations (${recs.length})`}
                        </button>
                        <button
                            className={classNames(styles.modeTab, {
                                [styles.modeTabActive]: activeTab === 'resources'
                            })}
                            type="button"
                            onClick={() => onSelectTab('resources')}
                        >
                            {isRu ? '📊 Все ресурсы по категориям' : '📊 All resources by category'}
                        </button>
                    </div>

                    <div className={styles.filterPills}>
                        {activeTab === 'recommendations' ? (
                            <button
                                className={classNames(styles.filterPill, {
                                    [styles.filterPillActive]: selectedCategory === 'all'
                                })}
                                type="button"
                                onClick={() => onSelectCategory('all')}
                            >
                                {isRu ? 'Все' : 'All'}
                            </button>
                        ) : null}
                        {CATEGORIES.map(catKey => {
                            const active = activeTab === 'resources' ?
                                activeCatKey === catKey :
                                selectedCategory === catKey;
                            return (
                                <button
                                    key={catKey}
                                    className={classNames(styles.filterPill, {
                                        [styles.filterPillActive]: active
                                    })}
                                    type="button"
                                    onClick={() => onSelectCategory(catKey)}
                                >
                                    {CATEGORY_META[catKey].icon} {getCatLabel(catKey)}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {activeTab === 'recommendations' ? (
                    <div className={styles.listScroll}>
                        {loading && !analysis ? (
                            <div className={styles.emptyState}>
                                {isRu ? 'Анализируем ресурсы проекта...' : 'Analyzing project resources...'}
                            </div>
                        ) : filteredRecs.length === 0 ? (
                            <div className={styles.emptyState}>
                                {isRu ?
                                    '🎉 Отлично! В этой категории не найдено тяжёлых или избыточных ресурсов для оптимизации.' :
                                    '🎉 Great! No heavy or redundant resources found to optimize in this category.'}
                            </div>
                        ) : filteredRecs.map(rec => {
                            const isBusy = busyActionId === rec.id;
                            const tierCls = rec.valueTier === 'high' ?
                                styles.tierHigh :
                                (rec.valueTier === 'medium' ? styles.tierMedium : styles.tierLow);
                            return (
                                <div
                                    key={rec.id}
                                    className={styles.recCard}
                                >
                                    <div className={styles.recTop}>
                                        <div className={styles.recTitleWrap}>
                                            <div className={styles.recBadges}>
                                                <span className={classNames(styles.tierBadge, tierCls)}>
                                                    {getTierLabel(rec.valueTier)} ({rec.valueScore}/100)
                                                </span>
                                                {rec.estimatedSavingsBytes > 0 ? (
                                                    <span className={styles.savingsBadge}>
                                                        −{formatBytes(rec.estimatedSavingsBytes, isRu)}
                                                    </span>
                                                ) : null}
                                                <span className={styles.catBadge}>
                                                    {CATEGORY_META[rec.category].icon} {getCatLabel(rec.category)}
                                                </span>
                                            </div>
                                            <div className={styles.recTitle}>{rec.title}</div>
                                        </div>
                                        <button
                                            className={classNames(styles.actionBtn, {
                                                [styles.actionBtnSecondary]: !rec.canAutoApply
                                            })}
                                            disabled={Boolean(busyActionId)}
                                            type="button"
                                            onClick={() => onApplyRecommendation(rec)}
                                        >
                                            {isBusy ? (isRu ? 'Выполняем...' : 'Applying...') : rec.actionLabel}
                                        </button>
                                    </div>
                                    <div className={styles.recDesc}>{rec.description}</div>
                                    <div className={styles.recHint}>
                                        <strong>{isRu ? 'Совет: ' : 'Tip: '}</strong>{rec.actionHint}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className={styles.listScroll}>
                        {activeItems.length === 0 ? (
                            <div className={styles.emptyState}>
                                {isRu ? 'В этой категории пока нет ресурсов.' : 'No resources in this category.'}
                            </div>
                        ) : activeItems.map(item => {
                            const fillPct = Math.max(3, Math.min(100, ((item.rawBytes || 0) / maxItemBytes) * 100));
                            const canJump = item.category === 'costumes' || item.category === 'sounds' || item.category === 'code';
                            return (
                                <div
                                    key={item.id}
                                    className={styles.resourceRow}
                                >
                                    <div
                                        className={styles.resName}
                                        title={item.name}
                                    >
                                        {item.name}
                                    </div>
                                    <div
                                        className={styles.resSub}
                                        title={item.targetName || ''}
                                    >
                                        {item.targetName || (item.isCustom ? 'Custom URL' : 'Built-in')}
                                    </div>
                                    <div
                                        className={styles.resSub}
                                        title={renderResourceDetail(item)}
                                    >
                                        {renderResourceDetail(item)}
                                    </div>
                                    <div className={styles.resSizeCol}>
                                        <span>
                                            <strong>{formatBytes(item.compressedBytes, isRu)}</strong>
                                            {item.rawBytes !== item.compressedBytes ?
                                                ` (${formatBytes(item.rawBytes, isRu)})` :
                                                ''}
                                        </span>
                                        <div className={styles.resBarTrack}>
                                            <div
                                                className={styles.resBarFill}
                                                style={{
                                                    width: `${fillPct}%`,
                                                    backgroundColor: CATEGORY_META[item.category].color
                                                }}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        {canJump ? (
                                            <button
                                                className={classNames(styles.actionBtn, styles.actionBtnSecondary)}
                                                type="button"
                                                onClick={() => onNavigateItem(item)}
                                            >
                                                {isRu ? 'Открыть' : 'Open'}
                                            </button>
                                        ) : null}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </Box>
        </Modal>
    );
};

ResourceOptimizerModalComponent.propTypes = {
    activeTab: PropTypes.oneOf(['recommendations', 'resources']).isRequired,
    analysis: PropTypes.shape({
        sb3TotalBytes: PropTypes.number,
        totalRawBytes: PropTypes.number,
        potentialSavingsBytes: PropTypes.number,
        healthScore: PropTypes.number,
        categoryStats: PropTypes.objectOf(PropTypes.object),
        itemsByCategory: PropTypes.objectOf(PropTypes.array),
        recommendations: PropTypes.arrayOf(PropTypes.object)
    }),
    busyActionId: PropTypes.string,
    errorMessage: PropTypes.string,
    isRu: PropTypes.bool.isRequired,
    loading: PropTypes.bool.isRequired,
    onApplyRecommendation: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onNavigateItem: PropTypes.func.isRequired,
    onRefresh: PropTypes.func.isRequired,
    onSelectCategory: PropTypes.func.isRequired,
    onSelectTab: PropTypes.func.isRequired,
    selectedCategory: PropTypes.string.isRequired,
    statusMessage: PropTypes.string
};

export default ResourceOptimizerModalComponent;
