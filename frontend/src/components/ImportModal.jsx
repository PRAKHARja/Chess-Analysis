import React, { useEffect, useState } from 'react';
import { X, Search, Upload, Loader2, Sparkles, Globe, FileText } from 'lucide-react';
import { SAMPLE_GAMES, formatTimeControl } from '../utils';

export default function ImportModal({
  open,
  onClose,
  onAnalyze,
  depth,
  onChangeDepth,
}) {
  const [tab, setTab] = useState('chesscom');
  const [username, setUsername] = useState('');
  const [pgnText, setPgnText] = useState('');
  const [fetchedGames, setFetchedGames] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onClose]);

  if (!open) return null;

  const handleFetch = async (source) => {
    const clean = username.trim();
    if (!clean) {
      setError(`Enter a ${source === 'chesscom' ? 'Chess.com' : 'Lichess'} username.`);
      return;
    }
    setLoading(true);
    setError('');
    setFetchedGames([]);
    try {
      const resp = await fetch(`/api/import/${source}/${encodeURIComponent(clean)}?limit=25`);
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.detail || 'Could not fetch games.');
      }
      setFetchedGames(data.games || []);
      if (!data.games?.length) {
        setError('No recent standard chess games found for this user.');
      }
    } catch (e) {
      setError(e.message || 'Failed to fetch games.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPgnText(String(reader.result || ''));
      setError('');
    };
    reader.readAsText(file);
  };

  const handleStartPgn = () => {
    if (!pgnText.trim()) {
      setError('Paste a PGN or upload a .pgn file first.');
      return;
    }
    onAnalyze({ pgn: pgnText.trim(), source: 'pgn' });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl bg-[#262421] border border-[#45423d] shadow-2xl overflow-hidden animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#21201d] border-b border-[#3d3a35]">
          <div>
            <h2 className="font-display font-bold text-lg text-white">Import Game for Review</h2>
            <p className="text-xs text-[#9b9892]">
              Fetch straight from Chess.com / Lichess, paste PGN, or try a classic sample
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#a7a49e] hover:text-white hover:bg-[#3a3733]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs + Depth control */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 border-b border-[#3d3a35] bg-[#2a2825]">
          <div className="flex gap-1.5">
            {[
              { id: 'chesscom', label: 'Chess.com', icon: Globe },
              { id: 'lichess', label: 'Lichess', icon: Globe },
              { id: 'pgn', label: 'PGN / File', icon: FileText },
              { id: 'samples', label: 'Samples', icon: Sparkles },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setTab(t.id);
                  setError('');
                  setFetchedGames([]);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  tab === t.id
                    ? 'bg-[#81b64c] text-white'
                    : 'bg-[#36332f] text-[#c7c4be] hover:text-white'
                }`}
              >
                <t.icon size={13} />
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#c7c4be]">
            <span>Review Depth:</span>
            <select
              value={depth}
              onChange={(e) => onChangeDepth(Number(e.target.value))}
              className="bg-[#21201d] border border-[#45423d] rounded px-2 py-1 text-xs font-bold text-white focus:outline-none focus:border-[#81b64c]"
            >
              <option value={8}>Lightning (d8)</option>
              <option value={10}>Fast (d10)</option>
              <option value={12}>Standard (d12)</option>
              <option value={14}>Deep (d14)</option>
              <option value={16}>Master (d16)</option>
              <option value={18}>Ultra (d18)</option>
            </select>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {(tab === 'chesscom' || tab === 'lichess') && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleFetch(tab);
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8d8a84]" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={
                      tab === 'chesscom'
                        ? 'Enter Chess.com username (e.g. Hikaru, GothamChess)'
                        : 'Enter Lichess username (e.g. DrNykterstein)'
                    }
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#1d1c19] border border-[#45423d] text-sm text-white placeholder-[#78756f] focus:outline-none focus:border-[#81b64c]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="cc-btn-primary px-4 py-2 rounded-lg text-sm flex items-center gap-2 shrink-0"
                >
                  {loading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                  Fetch Games
                </button>
              </form>

              {error && (
                <div className="rounded-md bg-[#ca3431]/15 border border-[#ca3431]/40 px-3 py-2 text-xs text-[#f5b4b2]">
                  {error}
                </div>
              )}

              {fetchedGames.length > 0 && (
                <div className="rounded-lg border border-[#3d3a35] overflow-hidden divide-y divide-[#302e2b]">
                  {fetchedGames.map((g, idx) => {
                    const userWon =
                      (g.userColor === 'white' && g.result === '1-0') ||
                      (g.userColor === 'black' && g.result === '0-1');
                    const isDraw = g.result === '1/2-1/2';
                    return (
                      <div
                        key={g.id || idx}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#21201d] hover:bg-[#2d2b27] transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs font-semibold text-white">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isDraw ? 'bg-[#9b9892]' : userWon ? 'bg-[#81b64c]' : 'bg-[#ca3431]'
                              }`}
                            />
                            <span className="truncate">
                              {g.white} ({g.whiteElo || '?'}) vs {g.black} ({g.blackElo || '?'})
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-[#9b9892] mt-0.5 pl-4">
                            <span className="font-mono font-bold text-[#c7c4be]">{g.result}</span>
                            {g.timeClass && <span className="capitalize">{g.timeClass}</span>}
                            {g.timeControl && <span>{formatTimeControl(g.timeControl)}</span>}
                            {g.date && <span>{g.date}</span>}
                            {g.opening && <span className="truncate">· {g.opening}</span>}
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            onAnalyze({
                              pgn: g.pgn,
                              source: g.source,
                              sourceUrl: g.url,
                            });
                            onClose();
                          }}
                          className="cc-btn-primary px-3 py-1.5 rounded-md text-xs shrink-0"
                        >
                          Review
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'pgn' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#c7c4be]">
                  Paste PGN below
                </label>
                <label className="cc-btn-secondary px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5 cursor-pointer">
                  <Upload size={13} />
                  Upload .pgn
                  <input type="file" accept=".pgn,.txt" onChange={handleFileUpload} className="hidden" />
                </label>
              </div>
              <textarea
                value={pgnText}
                onChange={(e) => setPgnText(e.target.value)}
                rows={10}
                placeholder={`[White "Player 1"]\n[Black "Player 2"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...`}
                className="w-full rounded-lg bg-[#1d1c19] border border-[#45423d] p-3 font-mono text-xs text-[#e8e6e3] placeholder-[#68655f] focus:outline-none focus:border-[#81b64c] resize-y"
              />
              {error && (
                <div className="rounded-md bg-[#ca3431]/15 border border-[#ca3431]/40 px-3 py-2 text-xs text-[#f5b4b2]">
                  {error}
                </div>
              )}
              <button
                onClick={handleStartPgn}
                className="cc-btn-primary w-full py-2.5 rounded-lg text-sm"
              >
                Analyze Game with Stockfish 19
              </button>
            </div>
          )}

          {tab === 'samples' && (
            <div className="space-y-2.5">
              {SAMPLE_GAMES.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-[#21201d] border border-[#3d3a35] hover:border-[#81b64c]/60 transition-colors"
                >
                  <div>
                    <div className="font-display font-bold text-sm text-white">{s.title}</div>
                    <div className="text-xs text-[#a7a49e] mt-0.5">{s.subtitle}</div>
                  </div>
                  <button
                    onClick={() => {
                      onAnalyze({ pgn: s.pgn, source: 'sample' });
                      onClose();
                    }}
                    className="cc-btn-primary px-3.5 py-1.5 rounded-md text-xs shrink-0"
                  >
                    Review
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
