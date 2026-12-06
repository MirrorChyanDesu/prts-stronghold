// 青逝痕 Tenkinoko 制作
import React, { useEffect, useState } from 'react';
import { Check, KeyRound, LogIn, LogOut, Mail, ShieldCheck, User, UserPlus } from 'lucide-react';
import { DesktopDialog } from '../desktop/DesktopDialog';
import { ESCAPE_PRIORITY } from '../shared/escapeStack';
import {
  fetchMe,
  loginAccount,
  logoutAccount,
  PlazaApiError,
  registerAccount,
  resetPasswordAccount,
  saveStoredPlazaSession,
  sendEmailCode,
  updateNickname,
  type PlazaSession,
} from '../shared/plazaApi';
import './plazaWidgets.css';

interface PlazaAuthModalProps {
  open: boolean;
  session: PlazaSession | null;
  onSessionChange(session: PlazaSession | null): void;
  onClose(): void;
  initialMode?: 'login' | 'register' | 'reset';
  hint?: string;
}

export function PlazaAuthModal({
  open,
  session,
  onSessionChange,
  onClose,
  initialMode = 'login',
  hint,
}: PlazaAuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [nickname, setNickname] = useState('');
  const [editNickname, setEditNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError('');
    setNotice('');
    setEditNickname(session?.user.nickname ?? '');
  }, [open, initialMode, session?.user.nickname]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown(c => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  if (!open) return null;

  const handleSendCode = async () => {
    const trimmed = email.trim();
    if (!trimmed) {
      setError('请先输入邮箱地址');
      return;
    }
    setSendingCode(true);
    setError('');
    setNotice('');
    try {
      await sendEmailCode(trimmed, mode === 'reset' ? 'reset' : 'register');
      setCooldown(60);
      setNotice('验证码已发送至邮箱（10 分钟内有效，如未看到请检查垃圾箱）');
    } catch (err) {
      if (err instanceof PlazaApiError && err.retryAfterSeconds) {
        setCooldown(err.retryAfterSeconds);
      }
      setError(err instanceof Error ? err.message : '发送验证码失败');
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'login') {
        const next = await loginAccount({ email: email.trim(), password });
        onSessionChange(next);
        onClose();
        return;
      }
      if (mode === 'register') {
        const next = await registerAccount({
          email: email.trim(),
          code: code.trim(),
          password,
          nickname: nickname.trim(),
        });
        onSessionChange(next);
        onClose();
        return;
      }
      const res = await resetPasswordAccount({
        email: email.trim(),
        code: code.trim(),
        password,
      });
      const user = await fetchMe(res.token);
      const next: PlazaSession = { token: res.token, expiresAt: res.expiresAt, user };
      saveStoredPlazaSession(next);
      onSessionChange(next);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || busy) return;
    const trimmed = editNickname.trim();
    if (trimmed === session.user.nickname) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await updateNickname(session.token, trimmed);
      const next: PlazaSession = { ...session, user: { ...session.user, ...updated } };
      saveStoredPlazaSession(next);
      onSessionChange(next);
      setNotice('昵称已更新，历史发布的阵容与评论将同步显示新昵称');
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改昵称失败');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    if (!session || busy) return;
    setBusy(true);
    try {
      await logoutAccount(session.token);
      onSessionChange(null);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <DesktopDialog
      title={session ? '社区广场账号' : '登录 / 注册 PRTS 社区账号'}
      escapePriority={ESCAPE_PRIORITY.AUTH_MODAL}
      onClose={onClose}
    >
      <div className="p-auth-modal">
        {session ? (
          <div className="p-auth-profile">
            <div className="p-auth-id-card">
              <div className="p-auth-avatar"><User size={20} /></div>
              <div className="p-auth-meta">
                <strong>{session.user.nickname}</strong>
                <span>{session.user.email}</span>
              </div>
              <span className="p-auth-pill"><ShieldCheck size={12} />已登录</span>
            </div>

            <form className="p-auth-form" onSubmit={e => void handleSaveNickname(e)}>
              <label className="p-field">
                <span>修改社区昵称（2–16 字，全站唯一）</span>
                <div className="p-inline-input">
                  <input
                    type="text"
                    value={editNickname}
                    onChange={e => { setEditNickname(e.target.value); setError(''); }}
                    maxLength={16}
                    placeholder="输入新昵称"
                  />
                  <button
                    type="submit"
                    className="d-button d-primary d-small"
                    disabled={busy || !editNickname.trim() || editNickname.trim() === session.user.nickname}
                  >
                    <Check size={13} />保存
                  </button>
                </div>
              </label>
            </form>

            {error && <p className="p-auth-alert is-error" role="alert">{error}</p>}
            {notice && <p className="p-auth-alert is-ok">{notice}</p>}

            <div className="p-auth-footer">
              <span className="d-muted">桌面端与网页广场通用同一账号，登录态自动保持 90 天。</span>
              <button type="button" className="d-button d-small" disabled={busy} onClick={() => void handleLogout()}>
                <LogOut size={13} />退出登录
              </button>
            </div>
          </div>
        ) : (
          <>
            {hint && <p className="p-auth-hint">{hint}</p>}
            <div className="p-auth-tabs" role="tablist" aria-label="账号操作切换">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => { setMode('login'); setError(''); setNotice(''); }}
              >
                <LogIn size={13} />邮箱登录
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => { setMode('register'); setError(''); setNotice(''); }}
              >
                <UserPlus size={13} />注册账号
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'reset'}
                onClick={() => { setMode('reset'); setError(''); setNotice(''); }}
              >
                <KeyRound size={13} />重置密码
              </button>
            </div>

            <form className="p-auth-form" onSubmit={e => void handleSubmitAuth(e)}>
              <label className="p-field">
                <span>邮箱地址</span>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={e => { setEmail(e.target.value); setError(''); }}
                  placeholder="name@qq.com / 163 / gmail"
                />
              </label>

              {(mode === 'register' || mode === 'reset') && (
                <label className="p-field">
                  <span>6 位邮箱验证码</span>
                  <div className="p-inline-input">
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      value={code}
                      onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                      placeholder="输入 6 位数字验证码"
                    />
                    <button
                      type="button"
                      className="d-button d-small"
                      disabled={sendingCode || cooldown > 0 || !email.trim()}
                      onClick={() => void handleSendCode()}
                    >
                      <Mail size={13} />
                      {sendingCode ? '发送中…' : cooldown > 0 ? `${cooldown}s 后重发` : '发送验证码'}
                    </button>
                  </div>
                </label>
              )}

              {mode === 'register' && (
                <label className="p-field">
                  <span>社区昵称（2–16 字）</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={16}
                    value={nickname}
                    onChange={e => { setNickname(e.target.value); setError(''); }}
                    placeholder="用于展示作者署名与评论"
                  />
                </label>
              )}

              <label className="p-field">
                <span>{mode === 'reset' ? '设置新密码（8–64 位）' : '密码（8–64 位）'}</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={64}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={e => { setPassword(e.target.value); setError(''); }}
                  placeholder="请输入 8 位以上密码"
                />
              </label>

              {error && <p className="p-auth-alert is-error" role="alert">{error}</p>}
              {notice && <p className="p-auth-alert is-ok">{notice}</p>}

              <div className="p-auth-submit-row">
                <span className="d-muted">仅注册与找回密码需要邮箱验证码，日常登录免发信。</span>
                <button type="submit" className="d-button d-primary" disabled={busy}>
                  {busy ? '处理中…' : mode === 'login' ? '登录社区' : mode === 'register' ? '完成注册' : '重置并登录'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </DesktopDialog>
  );
}
