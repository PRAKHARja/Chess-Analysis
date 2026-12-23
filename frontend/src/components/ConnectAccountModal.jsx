import React, { useEffect, useRef, useState } from 'react';
import { X, Link2, Loader2, RefreshCw, Sparkles, CheckCircle2, LogOut } from 'lucide-react';
import { apiFetch } from '../api';

export default function ConnectAccountModal({
  open,
  onClose,
  account,
  onConnected,
  onUpdated,
  onDisconnected,
}) {
  const isConnected = Boolean(account?.connected);
  const [username, setUsername] = useState(account?.username || '');
  const [autoSync, setAutoSync] = useState(account?.settings?.autoSync ?? true);
  const [autoAnalyze, setAutoAnalyze] = useState(account?.settings?.autoAnalyze ?? false);
  const [syncIntervalSec, setSyncIntervalSec] = useState(account?.settings?.syncIntervalSec ?? 60);
  const [defaultDepth, setDefaultDepth] = useState(account?.settings?.defaultDepth ?? 12);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const wasOpenRef = useRef(false);
  const mouseDownOnBackdropRef = useRef(false);

  // Only initialize form state when the modal transitions from closed -> open
  // (prevents the 12-second background /api/account poll from wiping user input!)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setUsername(account?.username || '');
      setAutoSync(account?.settings?.autoSync ?? true);
      setAutoAnalyze(account?.settings?.autoAnalyze ?? false);
      setSyncIntervalSec(account?.settings?.syncIntervalSec ?? 60);
      setDefaultDepth(account?.settings?.defaultDepth ?? 12);
      setError('');
      setLoading(false);
    }
    wasOpenRef.current = open;
  }, [open, account]);

  // Close cleanly on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onClose]);

  if (!open) return null;

  const parseJsonSafe = async (resp) => {
    const text = await resp.text();
    try {
      return JSON.parse(text);
    } catch {
      return { detail: text || `Request failed (${resp.status})` };
    }
  };

  const sameConnectedUser =
    isConnected &&
    username.trim().toLowerCase() === (account?.username || '').trim().toLowerCase();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sameConnectedUser) {
      await handleSaveSettings();
      return;
    }
    const clean = username.trim();
    if (!clean) {
      setError('Enter your Chess.com username.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const resp = await apiFetch('/api/account/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: clean,
          autoSync,
          autoAnalyze,
          syncIntervalSec,
          defaultDepth,
        }),
      });
      const data = await parseJsonSafe(resp);
      if (!resp.ok) throw new Error(data.detail || 'Could not connect account.');
      onConnected?.(data);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to connect. Check the username and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSettings = async () => {
    setLoading(true);
    setError('');
    try {
      const resp = await apiFetch('/api/account/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          autoSync,
          autoAnalyze,
          syncIntervalSec,
          defaultDepth,
        }),
      });
      const data = await parseJsonSafe(resp);
      if (!resp.ok) throw new Error(data.detail || 'Could not update settings.');
      onUpdated?.(data);
      onClose();
    } catch (err) {
      setError(err.message || 'Update failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setLoading(true);
    setError('');
    try {
      const resp = await apiFetch('/api/account/disconnect?clearGames=true', { method: 'POST' });
      const data = await parseJsonSafe(resp);
      if (!resp.ok) throw new Error(data.detail || 'Could not disconnect account.');
      onDisconnected?.(data);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to disconnect.');
    } finally {
      setLoading(false);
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
              <Link2 size={16} className="text-[#81b64c]" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base text-white">
                {isConnected ? 'Chess.com Account & Sync' : 'Connect Your Chess.com Account'}
              </h2>
              <p className="text-[11px] text-[#9b9892]">
                No password needed — uses Chess.com&apos;s official public API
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#c7c4be] mb-1.5">
              Chess.com Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. your_username"
              autoComplete="off"
              spellCheck={false}
              autoFocus
              className="w-full px-3 py-2.5 rounded-lg bg-[#1d1c19] border border-[#45423d] text-sm text-white placeholder-[#6e6b65] focus:outline-none focus:border-[#81b64c]"
            />
            {sameConnectedUser && (
              <div className="flex items-center gap-1.5 text-[11px] text-[#9dd463] mt-1.5">
                <CheckCircle2 size={12} />
                Connected to <strong>{account.username}</strong>
              </div>
            )}
          </div>

          {/* Toggles */}
          <div className="space-y-2.5 rounded-lg bg-[#21201d] border border-[#3d3a35] p-3">
            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <RefreshCw size={12} className="text-[#81b64c]" />
                  Live Auto-Sync
                </div>
                <div className="text-[11px] text-[#9b9892]">
                  Automatically pull every new game you finish on Chess.com
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoSync}
                onChange={(e) => setAutoSync(e.target.checked)}
                className="mt-0.5 accent-[#81b64c] w-4 h-4 cursor-pointer"
              />
            </label>

            <div className="border-t border-[#302e2b] pt-2.5">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Sparkles size={12} className="text-[#f7c631]" />
                    Auto-Review New Games
                  </div>
                  <div className="text-[11px] text-[#9b9892]">
                    Run Stockfish 19 Game Review in the background automatically
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoAnalyze}
                  onChange={(e) => setAutoAnalyze(e.target.checked)}
                  className="mt-0.5 accent-[#81b64c] w-4 h-4 cursor-pointer"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5 border-t border-[#302e2b] pt-2.5">
              <div>
                <label className="block text-[10px] uppercase tracking-wider font-bold text-[#8d8a84] mb-1">
                  Check every
                </label>
                <select
                  value={syncIntervalSec}
                  onChange={(e) => setSyncIntervalSec(Number(e.target.value))}
                  className="w-full bg-[#2a2825] border border-[#45423d] rounded px-2 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-[#81b64c]"
                >
                  <option value={30}>30 seconds</option>
                  <option value={60}>1 minute</option>
                  <option value={120}>2 minutes</option>
                  <option value={300}>5 minutes</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider font-bold text-[#8d8a84] mb-1">
                  Review depth
                </label>
                <select
                  value={defaultDepth}
                  onChange={(e) => setDefaultDepth(Number(e.target.value))}
                  className="w-full bg-[#2a2825] border border-[#45423d] rounded px-2 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-[#81b64c]"
                >
                  <option value={8}>Lightning (d8)</option>
                  <option value={10}>Fast (d10)</option>
                  <option value={12}>Standard (d12)</option>
                  <option value={14}>Deep (d14)</option>
                  <option value={16}>Master (d16)</option>
                </select>
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-md bg-[#ca3431]/15 border border-[#ca3431]/40 px-3 py-2 text-xs text-[#f5b4b2]">
              {error}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            {isConnected && (
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={loading}
                className="px-3 py-2 rounded-lg bg-[#ca3431]/20 border border-[#ca3431]/40 text-[#f5b4b2] hover:bg-[#ca3431]/35 text-xs font-semibold flex items-center gap-1.5"
              >
                <LogOut size={13} />
                Disconnect
              </button>
            )}
            {sameConnectedUser ? (
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={loading}
                className="cc-btn-primary flex-1 py-2.5 rounded-lg text-sm flex items-center justify-center gap-2"
              >
                {loading && <Loader2 size={14} className="animate-spin" />}
                Save Sync Settings
              </button>
            ) : (
              <button
                type="submit"
                disabled={loading}
                className="cc-btn-primary flex-1 py-2.5 rounded-lg text-sm flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={15} />}
                {loading ? 'Connecting & Importing...' : 'Connect & Sync Games'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
