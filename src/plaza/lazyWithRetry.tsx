// 青逝痕 Tenkinoko 制作
import React, { Component, lazy, type ComponentType, type ReactNode } from 'react';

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
              onClick={() => window.location.reload()}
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
