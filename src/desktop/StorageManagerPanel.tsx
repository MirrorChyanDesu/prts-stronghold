// 青逝痕 Tenkinoko 制作
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderCog,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { StorageChooseRootResult, StorageOverview } from './battleReports';

function fmtBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function compactPath(full: string): string {
  if (!full) return '';
  return full.replace(/^[A-Za-z]:\\Users\\[^\\]+\\/i, '~\\');
}

let cachedOverview: StorageOverview | null = null;

function defaultSelectedResidues(next: StorageOverview | null): string[] {
  if (!next || !Array.isArray(next.cDriveResidues)) return [];
  return next.cDriveResidues
    .filter(item => item.canCleanNow && item.category !== 'reports')
    .map(item => item.id);
}

export function StorageManagerPanel({ active = true }: { active?: boolean }) {
  const api = typeof window !== 'undefined' ? window.electronAPI?.storage : undefined;
  const [overview, setOverview] = useState<StorageOverview | null>(() => cachedOverview);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [pendingTarget, setPendingTarget] = useState<StorageChooseRootResult | null>(null);
  const [migrateReports, setMigrateReports] = useState(true);

  const [selectedResidueIds, setSelectedResidueIds] = useState<string[]>(() => defaultSelectedResidues(cachedOverview));
  const [uninstallArmed, setUninstallArmed] = useState(false);
  const [uninstallIncludeReports, setUninstallIncludeReports] = useState(false);

  const applyOverview = useCallback((next: StorageOverview | null) => {
    cachedOverview = next;
    setOverview(next);
    if (next) {
      setSelectedResidueIds(defaultSelectedResidues(next));
    }
  }, []);

  const refresh = useCallback(async (opts?: { silent?: boolean }) => {
    if (!api) return;
    const silent = opts?.silent ?? false;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const next = await api.getOverview();
      applyOverview(next);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : '读取存储信息失败');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [api, applyOverview]);

  useEffect(() => {
    if (active && api) {
      void refresh({ silent: Boolean(cachedOverview) });
    }
  }, [active, api, refresh]);

  if (!api) {
    return (
      <div className="d-storage-mgr-empty">
        <AlertTriangle size={16} />
        <div>
          <strong>当前外壳版本尚未内置存储迁移与 C 盘清理接口</strong>
          <p>
            请升级至新版原生便携包以启用一键迁移，或直接运行配套脚本 <code>PRTS-C盘残留与卸载清理.bat</code>。
          </p>
        </div>
      </div>
    );
  }

  const startAutoMigration = async (targetPath: string, includeReportsFlag = true) => {
    setNotice('');
    setError('');
    setBusy('migrate');
    try {
      const res = await api.migrateRoot({
        targetDir: targetPath,
        includeReports: includeReportsFlag,
      });
      if (!res.ok) {
        setError(res.error || '启动迁移失败');
        setBusy(null);
        return;
      }
      setPendingTarget(null);
      setNotice(`已开始自动迁移至 ${res.newDataRoot}，软件将在 2～3 秒内重启并清理旧缓存…`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '启动迁移失败');
      setBusy(null);
    }
  };

  const handleChooseTarget = async () => {
    setNotice('');
    setError('');
    setBusy('choose');
    try {
      const res = await api.chooseRoot();
      if (res.canceled) return;
      if (!res.ok || !res.normalizedPath) {
        setError(res.error || '所选路径不可用');
        setPendingTarget(null);
        return;
      }
      if (!res.warning) {
        await startAutoMigration(res.normalizedPath, migrateReports);
        return;
      }
      setPendingTarget(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '选择目录失败');
    } finally {
      setBusy(prev => (prev === 'choose' ? null : prev));
    }
  };

  const handleClearCache = async () => {
    setNotice('');
    setError('');
    setBusy('cache');
    try {
      const res = await api.clearCache();
      if (res.overview) {
        cachedOverview = res.overview;
        setOverview(res.overview);
      }
      setNotice(res.freedBytes > 0 ? `已清理缓存，释放 ${fmtBytes(res.freedBytes)}。` : '浏览器缓存已干净。');
    } catch (err) {
      setError(err instanceof Error ? err.message : '清理缓存失败');
    } finally {
      setBusy(null);
    }
  };

  const handleCleanSelected = async () => {
    if (selectedResidueIds.length === 0) return;
    setNotice('');
    setError('');
    setBusy('clean');
    try {
      const res = await api.cleanCDriveResidues({ ids: selectedResidueIds, uninstallAll: false });
      if (res.overview) {
        applyOverview(res.overview);
      }
      if (res.failed && res.failed.length > 0) {
        setError(`部分目录被占用未能删除：${res.failed.join('、')}`);
      } else {
        setNotice(`已清理 ${res.cleanedCount ?? 0} 项 C 盘残留，释放 ${fmtBytes(res.freedBytes)}。`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '清理 C 盘残留失败');
    } finally {
      setBusy(null);
    }
  };

  const handleUninstallClean = async () => {
    if (!uninstallArmed) {
      setUninstallArmed(true);
      return;
    }
    setNotice('');
    setError('');
    setBusy('uninstall');
    try {
      const res = await api.cleanCDriveResidues({
        uninstallAll: true,
        includeReports: uninstallIncludeReports,
      });
      if (!res.ok) {
        setError(res.error || '启动卸载清理失败');
        setBusy(null);
        return;
      }
      if (res.exiting) {
        setNotice(`正在退出程序并清理 C 盘全部 ${res.scheduledCount ?? 0} 个 PRTS 目录…`);
      } else {
        setNotice('C 盘当前无 PRTS 残留目录。');
        setUninstallArmed(false);
        setBusy(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '卸载清理失败');
      setBusy(null);
    }
  };

  const toggleResidue = (id: string) => {
    setSelectedResidueIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const selectedBytes = (Array.isArray(overview?.cDriveResidues) ? overview.cDriveResidues : [])
    .filter(item => selectedResidueIds.includes(item.id))
    .reduce((sum, item) => sum + item.bytes, 0);

  return (
    <div className="d-storage-mgr">
      {notice && (
        <div className="d-storage-mgr-banner is-ok" role="status">
          <CheckCircle2 size={14} />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="d-storage-mgr-banner is-err" role="alert">
          <AlertTriangle size={14} />
          <span>{error}</span>
        </div>
      )}

      {/* Block 1: Compact Storage Root & 1-Click Migration */}
      <section className={`d-panel d-storage-mgr-card${overview?.isOnSystemDrive ? ' is-warn' : ' is-safe'}`}>
        <header className="d-storage-mgr-head">
          <div className="d-storage-mgr-title">
            <HardDrive size={14} />
            <h3>当前数据目录</h3>
            {overview && (
              <span className={`d-storage-mgr-pill${overview.isOnSystemDrive ? ' is-warn' : ' is-ok'}`}>
                {overview.isOnSystemDrive ? '位于 C 盘 · 建议迁出' : '非 C 盘 · 自动继承'}
              </span>
            )}
          </div>
          <button
            type="button"
            className="d-button d-small"
            disabled={loading || busy !== null}
            onClick={() => void refresh({ silent: false })}
          >
            <RefreshCw size={12} className={loading ? 'd-hotupdate-spin' : undefined} />
            <span>刷新</span>
          </button>
        </header>

        <div className="d-storage-mgr-summary">
          <code className="d-storage-mgr-path" title={overview?.effectiveRoot ?? ''}>
            {overview?.effectiveRoot ?? '读取中…'}
          </code>
          {overview && (
            <div className="d-storage-mgr-inline-stats">
              <span>运行缓存 <b>{fmtBytes(overview.sizes?.runtimeCacheBytes ?? 0)}</b></span>
              <span>{overview.productKey === 'telemetry' ? '配置 / 缓存' : '配置 / BGM'} <b>{fmtBytes(overview.sizes?.profileBytes ?? 0)}</b></span>
              <span>战报 <b>{fmtBytes(overview.sizes?.reportsBytes ?? 0)}</b></span>
              <span>C 盘余 <b>{fmtBytes(overview.freeBytesOnCDrive ?? null)}</b></span>
            </div>
          )}
        </div>

        <div className="d-storage-mgr-actions">
          {overview?.isOnSystemDrive && overview.recommendedTarget && (
            <button
              type="button"
              className="d-button d-primary d-small"
              disabled={busy !== null}
              onClick={() => void startAutoMigration(overview.recommendedTarget!.path, true)}
              title={`自动迁至 ${overview.recommendedTarget.path} 并重启清理旧缓存`}
            >
              <FolderCog size={13} />
              <span>
                {busy === 'migrate'
                  ? '正在迁移并重启…'
                  : `一键迁出 C 盘（至 ${overview.recommendedTarget.drive}）`}
              </span>
            </button>
          )}
          <button
            type="button"
            className={overview?.isOnSystemDrive && overview.recommendedTarget ? 'd-button d-small' : 'd-button d-primary d-small'}
            disabled={busy !== null}
            onClick={() => void handleChooseTarget()}
            title="选择新目录后将自动退出、复制校验、切换路径并重启（更新不丢失）"
          >
            <FolderCog size={13} />
            <span>{busy === 'choose' ? '选择目录…' : busy === 'migrate' ? '迁移中…' : '更换目录并自动迁移'}</span>
          </button>
          <button
            type="button"
            className="d-button d-small"
            disabled={busy !== null || !overview}
            onClick={() => void api.openDir(overview?.effectiveRoot)}
          >
            <FolderOpen size={13} />
            <span>打开目录</span>
          </button>
          <button
            type="button"
            className="d-button d-small"
            disabled={busy !== null || !overview}
            onClick={() => void handleClearCache()}
          >
            <Sparkles size={13} />
            <span>{busy === 'cache' ? '清理中…' : `清缓存 (${fmtBytes(overview?.sizes?.browserCacheBytes)})`}</span>
          </button>
        </div>

        {pendingTarget?.ok && pendingTarget.normalizedPath && (
          <div className="d-storage-mgr-confirm">
            <div className="d-storage-mgr-confirm-head">
              <strong>目标提醒：</strong>
              <code>{pendingTarget.normalizedPath}</code>
            </div>
            {pendingTarget.warning && (
              <p className="d-storage-mgr-warn-line">
                <AlertTriangle size={12} />
                <span>{pendingTarget.warning}</span>
              </p>
            )}
            <label className="d-storage-mgr-check">
              <input
                type="checkbox"
                checked={migrateReports}
                onChange={e => setMigrateReports(e.target.checked)}
              />
              <span>同步迁移历史战报到新目录</span>
            </label>
            <div className="d-storage-mgr-actions">
              <button
                type="button"
                className="d-button d-primary d-small"
                disabled={busy !== null}
                onClick={() => void startAutoMigration(pendingTarget.normalizedPath!, migrateReports)}
              >
                <span>仍要迁移并重启</span>
              </button>
              <button type="button" className="d-button d-small" onClick={() => setPendingTarget(null)}>
                取消
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Block 2: Compact C-Drive Residue & Uninstall Cleanup */}
      <section className="d-panel d-storage-mgr-card">
        <header className="d-storage-mgr-head">
          <div className="d-storage-mgr-title">
            <Trash2 size={14} />
            <h3>C 盘残留清理</h3>
            {overview && (
              <span className={`d-storage-mgr-pill${(overview.cDriveTotalBytes ?? 0) > 0 ? ' is-warn' : ' is-ok'}`}>
                {(overview.cDriveTotalBytes ?? 0) > 0 ? `共 ${fmtBytes(overview.cDriveTotalBytes)}` : '0 B 无残留'}
              </span>
            )}
          </div>
        </header>

        {overview && (Array.isArray(overview.cDriveResidues) ? overview.cDriveResidues : []).length === 0 ? (
          <div className="d-storage-mgr-clean-ok">
            <CheckCircle2 size={14} />
            <span>C 盘无任何 PRTS 缓存或残留文件。</span>
          </div>
        ) : (
          <div className="d-storage-mgr-list">
            {(Array.isArray(overview?.cDriveResidues) ? overview.cDriveResidues : []).map(item => {
              const checked = selectedResidueIds.includes(item.id);
              return (
                <label
                  key={item.id}
                  className={`d-storage-mgr-row${item.isActive ? ' is-active' : ''}`}
                  title={`${item.path}\n${item.description}`}
                >
                  <input
                    type="checkbox"
                    disabled={!item.canCleanNow || busy !== null}
                    checked={checked}
                    onChange={() => toggleResidue(item.id)}
                  />
                  <span className="d-storage-mgr-row-name">
                    <strong>{item.label}</strong>
                    <code>{compactPath(item.path)}</code>
                  </span>
                  <span className={`d-storage-mgr-tag${item.isActive ? ' is-lock' : item.category === 'pointer' ? ' is-ptr' : ' is-free'}`}>
                    {item.isActive ? '使用中' : item.category === 'pointer' ? '卸载时清' : '可清理'}
                  </span>
                  <b className="d-storage-mgr-row-size">{fmtBytes(item.bytes)}</b>
                </label>
              );
            })}
          </div>
        )}

        <div className="d-storage-mgr-uninstall-box">
          <div className="d-storage-mgr-actions">
            <button
              type="button"
              className="d-button d-primary d-small"
              disabled={busy !== null || selectedResidueIds.length === 0}
              onClick={() => void handleCleanSelected()}
            >
              <Trash2 size={13} />
              <span>
                {busy === 'clean'
                  ? '清理中…'
                  : selectedResidueIds.length > 0
                    ? `清理已选（${fmtBytes(selectedBytes)}）`
                    : '清理已选'}
              </span>
            </button>

            <button
              type="button"
              className={`d-button d-small d-hotupdate-rollback${uninstallArmed ? ' is-armed' : ''}`}
              disabled={busy !== null || !overview || !(Array.isArray(overview.cDriveResidues) && overview.cDriveResidues.length > 0)}
              onClick={() => void handleUninstallClean()}
            >
              <Trash2 size={13} />
              <span>
                {busy === 'uninstall'
                  ? '正在退出清理…'
                  : uninstallArmed
                    ? '再次点击确认：退出并清空 C 盘全部 PRTS 文件'
                    : '彻底卸载清理'}
              </span>
            </button>

            {uninstallArmed && (
              <button
                type="button"
                className="d-button d-small"
                disabled={busy !== null}
                onClick={() => setUninstallArmed(false)}
              >
                取消
              </button>
            )}
          </div>

          {uninstallArmed && (
            <label className="d-storage-mgr-check is-danger">
              <input
                type="checkbox"
                checked={uninstallIncludeReports}
                onChange={e => setUninstallIncludeReports(e.target.checked)}
              />
              <span>同时删除「我的文档」中的历史战报（默认保留）</span>
            </label>
          )}
        </div>
      </section>
    </div>
  );
}
