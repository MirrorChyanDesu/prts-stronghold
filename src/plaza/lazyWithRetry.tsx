// 青逝痕 Tenkinoko 制作
import React, { Component, lazy, type ComponentType, type ReactNode } from 'react';

const CHUNK_RELOAD_KEY = 'prts-plaza-chunk-r';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

function buildFreshPageUrl(): string {
  const u = new URL(window.location.href);
  u.searchParams.set('_r', String(Date.now()));
  return u.toString();
}

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|MIME type|ChunkLoadError/i.test(msg);
}

function tryAutoReloadForStaleChunk(err: unknown): boolean {
  if (typeof window === 'undefined' || !isChunkLoadError(err)) return false;
  try {
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    const now = Date.now();
    if (!last || now - last > CHUNK_RELOAD_COOLDOWN_MS) {
      window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
      window.location.replace(buildFreshPageUrl());
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2,
) {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 600 : 1500));
        }
      }
    }
    if (tryAutoReloadForStaleChunk(lastError)) {
      return await new Promise<never>(() => {});
    }
    throw lastError;
  });
}

interface BoundaryProps {
  label?: string;
  onError?: () => void;
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
}

export class PlazaChunkBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  private handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="d-panel wp-empty" role="alert">
          <strong>{this.props.label ? `${this.props.label}加载超时` : '页面模块加载超时'}</strong>
          <p>当前移动网络可能存在波动，点下方按钮即可重试加载。</p>
          <div className="d-inline" style={{ justifyContent: 'center', gap: 8 }}>
            <button type="button" className="d-button d-primary d-small" onClick={this.handleRetry}>
              重试加载
            </button>
            <button
              type="button"
              className="d-button d-small"
              onClick={() => window.location.replace(buildFreshPageUrl())}
            >
              刷新页面
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
