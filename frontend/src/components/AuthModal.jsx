import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  User,
  Mail,
  Lock,
  Loader2,
  LogOut,
  Download,
  Upload,
  CheckCircle2,
  Cloud,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../api';

export default function AuthModal({
  open,
  onClose,
  authUser,
  onAuthChange,
}) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [importLocal, setImportLocal] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [showPwForm, setShowPwForm] = useState(false);
  const wasOpenRef = useRef(false);
  const mouseDownOnBackdropRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setError('');
      setMessage('');
      setPassword('');
      setLoading(false);
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onClose]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : { email, password, displayName, importLocal };
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.detail || 'Authentication failed.');
      }
      setAuthToken(data.token);
      onAuthChange?.(data.user);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not authenticate.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      setAuthToken('');
      onAuthChange?.(null);
      setLoading(false);
      onClose();
    }
  };

  const handleExport = async () => {
    setError('');
    setMessage('');
    try {
      const resp = await apiFetch('/api/auth/export');
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || 'Export failed.');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chessreview-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage('Account backup downloaded!');
    } catch (err) {
      setError(err.message || 'Export failed.');
    }
  };

  const handleImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const resp = await apiFetch('/api/auth/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || 'Import failed.');
      setMessage(
        `Restored ${data.imported?.games || 0} game(s) & ${data.imported?.daily_reports || 0} report(s)!`
      );
      onAuthChange?.(authUser);
    } catch (err) {
      setError(err.message || 'Invalid backup file.');
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (mouseDownOnBackdropRef.current && e.target === e.currentTarget && !loading) {
          onClose();
        }
        mouseDownOnBackdropRef.current = false;
      }}
    >
      <div
        className="w-full max-w-md rounded-xl bg-[#262421] border border-[#45423d] shadow-2xl overflow-hidden animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#21201d] border-b border-[#3d3a35]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#81b64c]/20 border border-[#81b64c]/40 flex items-center justify-center">
              <Cloud size={16} className="text-[#81b64c]" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base text-white">
                {authUser ? 'Your ChessReview Account' : mode === 'login' ? 'Sign In' : 'Create Free Account'}
              </h2>
              <p className="text-[11px] text-[#9b9892]">
                Access your saved reviews, dashboard & Chess.com link from anywhere
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#a7a49e] hover:text-white hover:bg-[#3a3733]"
          >
            <X size={17} />
          </button>
        </div>

        {authUser ? (
          <div className="p-5 space-y-4">
            <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] p-3.5 flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-[#81b64c] text-white font-display font-extrabold text-lg flex items-center justify-center shrink-0">
                {(authUser.displayName || authUser.email || '?')[0].toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display font-bold text-sm text-white truncate">
                  {authUser.displayName}
                </div>
                <div className="text-xs text-[#9b9892] truncate">{authUser.email}</div>
                <div className="flex items-center gap-1 text-[10px] text-[#a5de6b] mt-1 font-semibold">
                  <CheckCircle2 size={11} />
                  Signed in · Progress synced to your account
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handleExport}
                disabled={loading}
                className="cc-btn-secondary py-2 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5"
              >
                <Download size={13} />
                Export Backup
              </button>
              <label className="cc-btn-secondary py-2 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5 cursor-pointer">
                <Upload size={13} />
                Import Backup
                <input type="file" accept=".json" onChange={handleImport} className="hidden" />
              </label>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowPwForm((v) => !v)}
                className="text-xs font-semibold text-[#9dd463] hover:underline"
              >
                {showPwForm ? 'Hide password change' : 'Change password'}
              </button>
              {showPwForm && (
                <div className="mt-2 space-y-2 rounded-lg bg-[#21201d] border border-[#3d3a35] p-3">
                  <input
                    type="password"
                    value={oldPw}
                    onChange={(e) => setOldPw(e.target.value)}
                    placeholder="Current password"
                    className="w-full px-3 py-1.5 rounded bg-[#1d1c19] border border-[#45423d] text-xs text-white focus:outline-none focus:border-[#81b64c]"
                  />
                  <input
                    type="password"
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    placeholder="New password (min 6 chars)"
                    className="w-full px-3 py-1.5 rounded bg-[#1d1c19] border border-[#45423d] text-xs text-white focus:outline-none focus:border-[#81b64c]"
                  />
                  <button
                    type="button"
                    disabled={loading}
                    onClick={async () => {
                      setError('');
                      setMessage('');
                      const r = await apiFetch('/api/auth/change-password', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ oldPassword: oldPw, newPassword: newPw }),
                      });
                      const d = await r.json();
                      if (!r.ok) {
                        setError(d.detail || 'Could not change password.');
                      } else {
                        setMessage('Password updated!');
                        setOldPw('');
                        setNewPw('');
                        setShowPwForm(false);
                      }
                    }}
                    className="cc-btn-primary w-full py-1.5 rounded text-xs"
                  >
                    Update Password
                  </button>
                </div>
              )}
            </div>

            {message && (
              <div className="rounded-md bg-[#81b64c]/15 border border-[#81b64c]/40 px-3 py-2 text-xs text-[#c9e6a8]">
                {message}
              </div>
            )}
            {error && (
              <div className="rounded-md bg-[#ca3431]/15 border border-[#ca3431]/40 px-3 py-2 text-xs text-[#f5b4b2]">
                {error}
              </div>
            )}

            <button
              onClick={handleLogout}
              disabled={loading}
              className="w-full py-2.5 rounded-lg bg-[#ca3431]/20 border border-[#ca3431]/45 text-[#f5b4b2] hover:bg-[#ca3431]/35 text-xs font-bold flex items-center justify-center gap-2"
            >
              <LogOut size={14} />
              Sign Out
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#1d1c19] border border-[#3d3a35]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`py-1.5 rounded-md text-xs font-bold transition-colors ${
                  mode === 'login' ? 'bg-[#81b64c] text-white' : 'text-[#9b9892] hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`py-1.5 rounded-md text-xs font-bold transition-colors ${
                  mode === 'register' ? 'bg-[#81b64c] text-white' : 'text-[#9b9892] hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>

            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-[#c7c4be] mb-1">
                  Display Name
                </label>
                <div className="relative">
                  <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8d8a84]" />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Prakhar"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#1d1c19] border border-[#45423d] text-sm text-white placeholder-[#6e6b65] focus:outline-none focus:border-[#81b64c]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#c7c4be] mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8d8a84]" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#1d1c19] border border-[#45423d] text-sm text-white placeholder-[#6e6b65] focus:outline-none focus:border-[#81b64c]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#c7c4be] mb-1">
                Password
              </label>
              <div className="relative">
                <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8d8a84]" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#1d1c19] border border-[#45423d] text-sm text-white placeholder-[#6e6b65] focus:outline-none focus:border-[#81b64c]"
                />
              </div>
            </div>

            {mode === 'register' && (
              <label className="flex items-center gap-2 text-xs text-[#c7c4be] cursor-pointer">
                <input
                  type="checkbox"
                  checked={importLocal}
                  onChange={(e) => setImportLocal(e.target.checked)}
                  className="accent-[#81b64c] w-4 h-4"
                />
                Move my existing local games & settings into this account
              </label>
            )}

            {error && (
              <div className="rounded-md bg-[#ca3431]/15 border border-[#ca3431]/40 px-3 py-2 text-xs text-[#f5b4b2]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="cc-btn-primary w-full py-2.5 rounded-lg text-sm flex items-center justify-center gap-2"
            >
              {loading && <Loader2 size={15} className="animate-spin" />}
              {mode === 'login' ? 'Sign In' : 'Create Account & Sync'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
