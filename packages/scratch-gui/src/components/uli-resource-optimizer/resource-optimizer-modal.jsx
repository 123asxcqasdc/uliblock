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
import uliSnailIcon from '../../lib/default-project/uli-snail.svg';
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
    analysisStage,
    revealKey,
    activeTab,
    selectedCategory,
    statusMessage,
    errorMessage,
    extensionInspector,
    preserveRestOfScripts,
    onSelectTab,
    onSelectCategory,
    onRefresh,
    onApplyRecommendation,
    onInspectExtension,
    onCloseExtensionInspector,
    onRefreshExtensionInspector,
    onTogglePreserveScripts,
    onConfirmRemoveExtension,
    onConvertAllWavToMp3,
    onConvertSoundToMp3,
    onDeleteAllUnusedSounds,
    onNavigateToTargetCode,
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

    const uniqueWavItems = [];
    const unusedSoundItems = [];
    if (activeCatKey === 'sounds' && activeItems.length > 0) {
        const seenWav = new Set();
        for (const s of activeItems) {
            if (s.format === 'wav' && !seenWav.has(s.md5ext)) {
                seenWav.add(s.md5ext);
                uniqueWavItems.push(s);
            }
            if (s.callsCount === 0 && !s.hasDynamicPlay) {
                unusedSoundItems.push(s);
            }
        }
    }
    const heavyWavItems = uniqueWavItems.filter(s => s.rawBytes >= 40 * 1024);
    const bulkWavCandidates = heavyWavItems.length >= 2 ? heavyWavItems : uniqueWavItems;

    const getCatLabel = key => {
        const m = CATEGORY_META[key];
        return m ? (isRu ? m.ru : m.en) : key;
    };

    const getTierLabel = tier => {
        if (tier === 'high') return isRu ? '🔥 Высокая ценность' : '🔥 High value';
        if (tier === 'medium') return isRu ? '⚡ Средняя ценность' : '⚡ Medium value';
        return isRu ? '💡 Низкая ценность' : '💡 Low value';
    };

    const getRoleLabel = role => {
        if (role === 'hat') return isRu ? 'шапка' : 'hat';
        if (role === 'reporter') return isRu ? 'значение' : 'reporter';
        if (role === 'boolean') return isRu ? 'условие' : 'boolean';
        if (role === 'c-block') return isRu ? 'C-блок' : 'C-block';
        return isRu ? 'команда' : 'command';
    };

    const renderExtensionInspector = () => {
        if (!extensionInspector) return null;
        const {extId, totalCount, targetCount, usages, opcodeCounts, tips} = extensionInspector;
        const isRemoving = busyActionId === `remove-ext:${extId}`;

        return (
            <div className={styles.extInspector}>
                <div className={styles.extInspectorHead}>
                    <div className={styles.extInspectorTitleGroup}>
                        <button
                            className={styles.backBtn}
                            disabled={Boolean(busyActionId)}
                            type="button"
                            onClick={onCloseExtensionInspector}
                        >
                            {isRu ? '← Назад' : '← Back'}
                        </button>
                        <span className={styles.extInspectorTitle}>
                            {isRu ? `Удаление расширения «${extId}»` : `Remove extension "${extId}"`}
                        </span>
                    </div>
                    <span className={classNames(styles.tierBadge, totalCount > 0 ? styles.tierMedium : styles.tierHigh)}>
                        {totalCount > 0 ?
                            (isRu ?
                                `Использований: ${totalCount} (в ${targetCount} спрайтах)` :
                                `Usages: ${totalCount} (in ${targetCount} sprites)`) :
                            (isRu ? '0 использований — можно безопасно удалить' : '0 usages — safe to remove')}
                    </span>
                </div>

                {tips && tips.length > 0 ? (
                    <div className={styles.tipsBox}>
                        <div className={styles.tipsTitle}>
                            {isRu ? '💡 Как реализовать обходным путём без расширения:' : '💡 How to recreate via workarounds:'}
                        </div>
                        <ul className={styles.tipsList}>
                            {tips.map((tip, idx) => (
                                <li key={idx}>{tip}</li>
                            ))}
                        </ul>
                    </div>
                ) : null}

                {opcodeCounts && opcodeCounts.length > 0 ? (
                    <div className={styles.opcodeChips}>
                        {opcodeCounts.map(item => (
                            <span
                                key={item.opcode}
                                className={styles.opcodeChip}
                            >
                                {item.opcode} × {item.count}
                            </span>
                        ))}
                    </div>
                ) : null}

                <div className={styles.listScroll}>
                    {usages.length === 0 ? (
                        <div className={styles.emptyState}>
                            {isRu ?
                                '🎉 В проекте не осталось ни одного блока этого расширения. Нажмите «Убрать расширение», чтобы отключить его.' :
                                '🎉 No blocks from this extension remain in the project. Click "Remove extension" to unload it.'}
                        </div>
                    ) : usages.map(u => (
                        <div
                            key={u.id}
                            className={styles.usageRow}
                        >
                            <div
                                className={styles.resName}
                                title={u.targetName}
                            >
                                {u.isStage ? '🎭 ' : '🐾 '}{u.targetName}
                            </div>
                            <div>
                                <span className={styles.rolePill}>{getRoleLabel(u.role)}</span>
                            </div>
                            <div
                                className={styles.resSub}
                                title={u.scriptContext}
                            >
                                {u.scriptContext}
                            </div>
                            <div
                                className={styles.usageBlockText}
                                title={`${u.opcode}: ${u.summary}`}
                            >
                                {u.summary}
                            </div>
                            <div>
                                <button
                                    className={classNames(styles.actionBtn, styles.actionBtnSecondary)}
                                    type="button"
                                    onClick={() => onNavigateToTargetCode(u.targetId)}
                                >
                                    {isRu ? 'Открыть код' : 'Open code'}
                                </button>
                            </div>
                        </div>
                    ))}
                </div>

                <div className={styles.extFooter}>
                    {totalCount > 0 ? (
                        <label className={styles.preserveLabel}>
                            <input
                                checked={preserveRestOfScripts}
                                disabled={Boolean(busyActionId)}
                                type="checkbox"
                                onChange={e => onTogglePreserveScripts(e.target.checked)}
                            />
                            <span>
                                {isRu ?
                                    'Бережно вырезать только блоки расширения (остальной код скриптов сохранится)' :
                                    'Carefully splice out only extension blocks (keep surrounding scripts intact)'}
                            </span>
                        </label>
                    ) : <span />}

                    <div className={styles.extFooterActions}>
                        <button
                            className={styles.refreshBtn}
                            disabled={Boolean(busyActionId)}
                            type="button"
                            onClick={onRefreshExtensionInspector}
                        >
                            {isRu ? '🔄 Проверить снова' : '🔄 Re-scan usages'}
                        </button>
                        <button
                            className={styles.dangerBtn}
                            disabled={Boolean(busyActionId)}
                            type="button"
                            onClick={() => onConfirmRemoveExtension(extId)}
                        >
                            {isRemoving ?
                                (isRu ? 'Удаляем...' : 'Removing...') :
                                (totalCount > 0 ?
                                    (isRu ?
                                        `🗑️ Удалить блоки (${totalCount}) и убрать расширение` :
                                        `🗑️ Remove blocks (${totalCount}) & unload extension`) :
                                    (isRu ? '🗑️ Убрать расширение' : '🗑️ Unload extension'))}
                        </button>
                    </div>
                </div>
            </div>
        );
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

    const renderAnalysisShowcase = () => {
        const pct = Math.max(6, Math.min(100, Number(analysisStage && analysisStage.progress) || 12));
        const phase = (analysisStage && analysisStage.phase) || 'snapshot';
        const detail = (analysisStage && analysisStage.detail) || (
            isRu ? 'Изучаем спрайты, костюмы, звуки и код...' : 'Inspecting sprites, costumes, sounds, and code...'
        );
        const steps = [
            {key: 'snapshot', label: isRu ? '📦 Снимок .sb3' : '📦 .sb3 snapshot'},
            {key: 'code', label: isRu ? '🧩 Код и блоки' : '🧩 Code & blocks'},
            {key: 'assets', label: isRu ? '🖼️ Костюмы и звуки' : '🖼️ Costumes & sounds'},
            {key: 'recommendations', label: isRu ? '✨ Советы' : '✨ Tips'}
        ];
        const phaseOrder = {snapshot: 0, code: 1, assets: 2, recommendations: 3, done: 4};
        const currentIdx = phaseOrder[phase] !== undefined ? phaseOrder[phase] : 0;

        return (
            <div className={styles.analyzerStage}>
                <div className={styles.analyzerRadar}>
                    <span className={styles.radarPulse} />
                    <span className={classNames(styles.radarPulse, styles.radarPulseDelay)} />
                    <span className={styles.radarRing} />
                    <div className={styles.radarOrbit}>
                        <span className={classNames(styles.orbitIcon, styles.orbitIcon1)}>🖼️</span>
                        <span className={classNames(styles.orbitIcon, styles.orbitIcon2)}>🔊</span>
                        <span className={classNames(styles.orbitIcon, styles.orbitIcon3)}>🧩</span>
                        <span className={classNames(styles.orbitIcon, styles.orbitIcon4)}>📦</span>
                    </div>
                    <div className={styles.snailMascotWrap}>
                        <img
                            alt={isRu ? 'Улитка-анализатор UliBlock' : 'UliBlock analyzer snail'}
                            className={styles.snailMascot}
                            draggable={false}
                            src={uliSnailIcon}
                        />
                    </div>
                </div>

                <div className={styles.analyzerTextGroup}>
                    <div className={styles.analyzerTitle}>
                        {isRu ? 'Анализируем проект в UliBlock...' : 'Analyzing project in UliBlock...'}
                    </div>
                    <div className={styles.analyzerDetail}>{detail}</div>
                </div>

                <div className={styles.analyzerProgressWrap}>
                    <div className={styles.analyzerProgressTrack}>
                        <div
                            className={styles.analyzerProgressFill}
                            style={{width: `${pct}%`}}
                        />
                    </div>
                    <span className={styles.analyzerProgressPct}>{pct}%</span>
                </div>

                <div className={styles.analyzerSteps}>
                    {steps.map((step, idx) => {
                        const isDone = idx < currentIdx || phase === 'done';
                        const isActive = idx === currentIdx && phase !== 'done';
                        return (
                            <span
                                key={step.key}
                                className={classNames(styles.analyzerStep, {
                                    [styles.analyzerStepActive]: isActive,
                                    [styles.analyzerStepDone]: isDone
                                })}
                            >
                                {isDone ? '✓ ' : ''}{step.label}
                            </span>
                        );
                    })}
                </div>
            </div>
        );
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
                            {analysis ? formatBytes(analysis.sb3TotalBytes, isRu) : <span className={styles.summarySkeleton} />}
                        </span>
                        <span className={styles.summarySub}>
                            {analysis ?
                                `${isRu ? 'Без сжатия' : 'Uncompressed'}: ${formatBytes(analysis.totalRawBytes, isRu)}` :
                                (isRu ? 'Подсчёт размера...' : 'Measuring size...')}
                        </span>
                    </div>

                    <div className={styles.summaryCard}>
                        <span className={styles.summaryLabel}>
                            {isRu ? 'Потенциал экономии' : 'Potential savings'}
                        </span>
                        <span className={styles.summaryValue}>
                            {analysis ? `~ ${formatBytes(analysis.potentialSavingsBytes, isRu)}` : <span className={styles.summarySkeleton} />}
                        </span>
                        <span className={styles.summarySub}>
                            {analysis ?
                                (isRu ? `Найдено советов: ${recs.length}` : `Opportunities: ${recs.length}`) :
                                (isRu ? 'Поиск оптимизаций...' : 'Finding opportunities...')}
                        </span>
                    </div>

                    <div className={styles.summaryCard}>
                        <span className={styles.summaryLabel}>
                            {isRu ? 'Оценка оптимизации' : 'Optimization score'}
                        </span>
                        <span className={classNames(styles.summaryValue, healthClass)}>
                            {analysis ? `${healthScore} / 100` : <span className={styles.summarySkeleton} />}
                        </span>
                        <span className={styles.summarySub}>
                            {analysis ?
                                (healthScore >= 80 ?
                                    (isRu ? 'Проект хорошо оптимизирован' : 'Well optimized') :
                                    (isRu ? 'Есть тяжёлые ресурсы' : 'Heavy resources found')) :
                                (isRu ? 'Расчёт оценки...' : 'Calculating score...')}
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

                {loading && analysis && !extensionInspector ? (
                    <div className={styles.rescanBanner}>
                        <img
                            alt=""
                            className={styles.rescanSnail}
                            draggable={false}
                            src={uliSnailIcon}
                        />
                        <span className={styles.rescanText}>
                            {(analysisStage && analysisStage.detail) ||
                                (isRu ? 'Повторный анализ проекта...' : 'Re-scanning project...')}
                        </span>
                        <div className={styles.rescanBar}>
                            <div
                                className={styles.rescanBarFill}
                                style={{
                                    width: `${Math.max(8, Math.min(100, Number(analysisStage && analysisStage.progress) || 20))}%`
                                }}
                            />
                        </div>
                    </div>
                ) : null}

                {extensionInspector ? renderExtensionInspector() : (loading && !analysis) ? renderAnalysisShowcase() : (
                    <div
                        className={classNames(styles.resultsContainer, {
                            [styles.dimmedDuringRescan]: loading && Boolean(analysis)
                        })}
                    >
                        {analysis ? (
                    <div
                        key={`breakdown-${revealKey}`}
                        className={classNames(styles.breakdownBox, styles.revealBlock)}
                    >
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
                        ) : filteredRecs.map((rec, idx) => {
                            const isBusy = busyActionId === rec.id;
                            const tierCls = rec.valueTier === 'high' ?
                                styles.tierHigh :
                                (rec.valueTier === 'medium' ? styles.tierMedium : styles.tierLow);
                            return (
                                <div
                                    key={`${revealKey}-${rec.id}`}
                                    className={classNames(styles.recCard, styles.revealItem)}
                                    style={{animationDelay: `${Math.min(idx, 10) * 32}ms`}}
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
                    <React.Fragment>
                        {activeCatKey === 'sounds' &&
                        (bulkWavCandidates.length >= 2 || unusedSoundItems.length >= 2) ? (
                            <div className={styles.bulkSoundsBar}>
                                <span className={styles.bulkSoundsInfo}>
                                    {isRu ? '⚡ Массовые действия со звуками:' : '⚡ Bulk sound actions:'}
                                </span>
                                <div className={styles.bulkSoundsActions}>
                                    {bulkWavCandidates.length >= 2 ? (
                                        <button
                                            className={styles.actionBtn}
                                            disabled={Boolean(busyActionId)}
                                            type="button"
                                            onClick={() => onConvertAllWavToMp3(bulkWavCandidates)}
                                        >
                                            {busyActionId === 'bulk-mp3' ?
                                                (isRu ? 'Сжимаем в MP3...' : 'Compressing...') :
                                                (isRu ?
                                                    `🎵 Сжать все WAV в MP3 (${bulkWavCandidates.length})` :
                                                    `🎵 Compress all WAV to MP3 (${bulkWavCandidates.length})`)}
                                        </button>
                                    ) : null}
                                    {unusedSoundItems.length >= 2 ? (
                                        <button
                                            className={styles.dangerBtn}
                                            disabled={Boolean(busyActionId)}
                                            type="button"
                                            onClick={() => onDeleteAllUnusedSounds(unusedSoundItems)}
                                        >
                                            {busyActionId === 'bulk-delete-unused-sounds' ?
                                                (isRu ? 'Удаляем...' : 'Deleting...') :
                                                (isRu ?
                                                    `🗑️ Удалить все неиспользуемые (${unusedSoundItems.length})` :
                                                    `🗑️ Delete all unused (${unusedSoundItems.length})`)}
                                        </button>
                                    ) : null}
                                </div>
                            </div>
                        ) : null}
                        <div className={styles.listScroll}>
                            {activeItems.length === 0 ? (
                                <div className={styles.emptyState}>
                                    {isRu ? 'В этой категории пока нет ресурсов.' : 'No resources in this category.'}
                                </div>
                            ) : activeItems.map((item, idx) => {
                            const fillPct = Math.max(3, Math.min(100, ((item.rawBytes || 0) / maxItemBytes) * 100));
                            const canJump = item.category === 'costumes' || item.category === 'sounds' || item.category === 'code';
                            return (
                                <div
                                    key={`${revealKey}-${item.id}`}
                                    className={classNames(styles.resourceRow, styles.revealItem)}
                                    style={{animationDelay: `${Math.min(idx, 12) * 24}ms`}}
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
                                    <div style={{display: 'flex', gap: '6px', justifyContent: 'flex-end'}}>
                                        {item.category === 'sounds' && item.format === 'wav' ? (
                                            <button
                                                className={styles.actionBtn}
                                                disabled={Boolean(busyActionId)}
                                                type="button"
                                                onClick={() => onConvertSoundToMp3(item)}
                                            >
                                                {busyActionId === `mp3:${item.id}` ?
                                                    (isRu ? 'MP3...' : 'MP3...') :
                                                    '🎵 → MP3'}
                                            </button>
                                        ) : null}
                                        {item.category === 'extensions' ? (
                                            <button
                                                className={classNames(styles.actionBtn, styles.actionBtnSecondary)}
                                                type="button"
                                                onClick={() => onInspectExtension(item.extId)}
                                            >
                                                {isRu ? 'Удалить...' : 'Remove...'}
                                            </button>
                                        ) : canJump ? (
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
                    </React.Fragment>
                )}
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
    analysisStage: PropTypes.shape({
        phase: PropTypes.string,
        progress: PropTypes.number,
        detail: PropTypes.string
    }),
    busyActionId: PropTypes.string,
    errorMessage: PropTypes.string,
    extensionInspector: PropTypes.shape({
        extId: PropTypes.string,
        totalCount: PropTypes.number,
        targetCount: PropTypes.number,
        usages: PropTypes.arrayOf(PropTypes.object),
        opcodeCounts: PropTypes.arrayOf(PropTypes.object),
        tips: PropTypes.arrayOf(PropTypes.string)
    }),
    isRu: PropTypes.bool.isRequired,
    loading: PropTypes.bool.isRequired,
    onApplyRecommendation: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onCloseExtensionInspector: PropTypes.func.isRequired,
    onConfirmRemoveExtension: PropTypes.func.isRequired,
    onConvertAllWavToMp3: PropTypes.func.isRequired,
    onConvertSoundToMp3: PropTypes.func.isRequired,
    onDeleteAllUnusedSounds: PropTypes.func.isRequired,
    onInspectExtension: PropTypes.func.isRequired,
    onNavigateItem: PropTypes.func.isRequired,
    onNavigateToTargetCode: PropTypes.func.isRequired,
    onRefresh: PropTypes.func.isRequired,
    onRefreshExtensionInspector: PropTypes.func.isRequired,
    onSelectCategory: PropTypes.func.isRequired,
    onSelectTab: PropTypes.func.isRequired,
    onTogglePreserveScripts: PropTypes.func.isRequired,
    preserveRestOfScripts: PropTypes.bool.isRequired,
    revealKey: PropTypes.number,
    selectedCategory: PropTypes.string.isRequired,
    statusMessage: PropTypes.string
};

export default ResourceOptimizerModalComponent;
