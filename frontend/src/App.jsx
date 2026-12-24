import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  FlipVertical2,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Plus,
  Award,
  List,
  Cpu,
  History,
  Undo2,
  Palette,
  Loader2,
  AlertCircle,
  Eye,
  EyeOff,
  Link2,
  RefreshCw,
  Gamepad2,
  BarChart3,
  Sun,
  User,
  Puzzle,
} from 'lucide-react';
import { apiFetch, getAuthToken, setAuthToken } from './api';
import ChessBoard from './components/ChessBoard';
import EvalBar from './components/EvalBar';
import EvalGraph from './components/EvalGraph';
import CoachCard from './components/CoachCard';
import MoveList from './components/MoveList';
import EngineLines from './components/EngineLines';
import GameReviewPanel from './components/GameReviewPanel';
import ImportModal from './components/ImportModal';
import HistoryPanel from './components/HistoryPanel';
import MyGamesPanel from './components/MyGamesPanel';
import ConnectAccountModal from './components/ConnectAccountModal';
import DashboardView from './components/DashboardView';
import DailyReportView from './components/DailyReportView';
import AuthModal from './components/AuthModal';
import OpeningExplorer from './components/OpeningExplorer';
import PuzzleTrainerView from './components/PuzzleTrainerView';
import GameOverModal from './components/GameOverModal';
import {
  BOARD_THEMES,
  SAMPLE_GAMES,
  START_FEN,
  buildAnnotatedPgn,
  formatClock,
  getCapturedAndMaterial,
  getGameTermination,
  uciToFromTo,
} from './utils';
import { playMoveSound, playRetryFeedback, setSoundEnabled } from './sound';

export default function App() {
  const [analysis, setAnalysis] = useState(null);
  const [currentPly, setCurrentPly] = useState(0);
  const [activeTab, setActiveTab] = useState('mygames');
  const [flipped, setFlipped] = useState(false);
  const [themeKey, setThemeKey] = useState('green');
  const [soundOn, setSoundOn] = useState(true);
  const [showBestArrow, setShowBestArrow] = useState(true);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [showDashboard, setShowDashboard] = useState(false);
  const [showDaily, setShowDaily] = useState(false);
  const [showPuzzles, setShowPuzzles] = useState(false);
  const [duePuzzlesCount, setDuePuzzlesCount] = useState(0);
  const [batchStatus, setBatchStatus] = useState(null);
  const [playVsEngine, setPlayVsEngine] = useState(false);
  const [playLevel, setPlayLevel] = useState('medium');
  const [pvPreviewLabel, setPvPreviewLabel] = useState('');
  const [gameOverOpen, setGameOverOpen] = useState(false);
  const lastShownGameOverIdRef = useRef(null);
  const prevPlyRef = useRef(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Connected Chess.com account & live synced games state
  const [account, setAccount] = useState({ connected: false, newCount: 0, totalCount: 0 });
  const [myGames, setMyGames] = useState([]);
  const [loadingMyGames, setLoadingMyGames] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [toast, setToast] = useState(null); // { message, actionLabel, onAction }
  const prevNewCountRef = useRef(0);
  const prevLastSyncedRef = useRef(null);

  // Analysis settings & progress
  const [reviewDepth, setReviewDepth] = useState(10);
  const [liveDepth, setLiveDepth] = useState(16);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0, message: '', moveSan: '', eval: '' });
  const [errorMsg, setErrorMsg] = useState('');
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [engineInfo, setEngineInfo] = useState({ available: true, name: 'Stockfish 19' });

  // Exploration (off-line side variation) state
  const [exploreFen, setExploreFen] = useState(null);
  const [exploreHistory, setExploreHistory] = useState([]); // [{ fenBefore, move, san, uci }]
  const [liveResult, setLiveResult] = useState({ lines: [], threat: null, loading: false });
  const [showThreat, setShowThreat] = useState(false);
  const [hoveredLine, setHoveredLine] = useState(null);
  const [customCoach, setCustomCoach] = useState(null);
  const [explainingCustom, setExplainingCustom] = useState(false);

  // Retry Mistakes state
  const [retryState, setRetryState] = useState(null);

  const playTimerRef = useRef(null);
  const abortLiveRef = useRef(null);

  const loadMyGames = useCallback(async (silent = false) => {
    if (!silent) setLoadingMyGames(true);
    try {
      const resp = await apiFetch('/api/account/games?limit=80');
      const data = await resp.json();
      if (data?.games) setMyGames(data.games);
    } catch {
      // ignore transient network errors
    } finally {
      if (!silent) setLoadingMyGames(false);
    }
  }, []);

  const refreshAccount = useCallback(async (silent = true) => {
    try {
      const resp = await apiFetch('/api/account');
      const data = await resp.json();
      setAccount(data);

      if (data?.connected) {
        const shouldFetchGames =
          !silent ||
          data.lastSyncedAt !== prevLastSyncedRef.current ||
          data.newCount !== prevNewCountRef.current;

        if (shouldFetchGames) {
          loadMyGames(silent);
        }

        if (silent && prevLastSyncedRef.current && data.newCount > prevNewCountRef.current) {
          const diff = data.newCount - prevNewCountRef.current;
          setToast({
            message: `${diff} new Chess.com game${diff > 1 ? 's' : ''} synced!`,
            actionLabel: 'View',
            onAction: () => {
              setActiveTab('mygames');
              setToast(null);
            },
          });
        }
        prevNewCountRef.current = data.newCount || 0;
        prevLastSyncedRef.current = data.lastSyncedAt;
      }
      return data;
    } catch {
      return null;
    }
  }, [loadMyGames]);

  // Check backend engine health + restore login session + load shared link if ?share=<id>
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => {
        if (d?.engine) setEngineInfo(d.engine);
      })
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const shareId = params.get('share');
    if (shareId) {
      fetch(`/api/share/${encodeURIComponent(shareId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.moves) {
            setAnalysis(d);
            setCurrentPly(0);
            setActiveTab('review');
            setToast({ message: `Opened shared game: ${d.meta?.white} vs ${d.meta?.black}` });
          }
        })
        .catch(() => {});
    }

    const init = async () => {
      if (getAuthToken()) {
        try {
          const r = await apiFetch('/api/auth/me');
          const d = await r.json();
          if (d?.authenticated && d.user) {
            setAuthUser(d.user);
          } else {
            setAuthToken('');
          }
        } catch {
          // ignore
        }
      }
      refreshAccount(false);
      apiFetch('/api/puzzles?dueOnly=true&limit=1')
        .then((r) => r.json())
        .then((d) => {
          if (d?.stats) setDuePuzzlesCount(d.stats.due || 0);
        })
        .catch(() => {});
    };
    init();
  }, [refreshAccount]);

  // Poll account status every 12s so newly played Chess.com games appear live
  useEffect(() => {
    const id = setInterval(() => {
      refreshAccount(true);
    }, 12000);
    return () => clearInterval(id);
  }, [refreshAccount]);

  // Auto-hide toast after 6s
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const handleManualSync = async () => {
    if (!account?.connected) {
      setConnectOpen(true);
      return;
    }
    setSyncingNow(true);
    try {
      const resp = await apiFetch('/api/account/sync', { method: 'POST' });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || 'Sync failed.');
      if (data.account) setAccount(data.account);
      await loadMyGames(true);
      setToast({
        message:
          data.added > 0
            ? `Found ${data.added} new game${data.added > 1 ? 's' : ''}!`
            : 'Already up to date with Chess.com.',
      });
    } catch (e) {
      setErrorMsg(e.message || 'Could not sync games.');
    } finally {
      setSyncingNow(false);
    }
  };

  const handleMarkAllSeen = async () => {
    await apiFetch('/api/account/games/mark-all-seen', { method: 'POST' });
    prevNewCountRef.current = 0;
    setAccount((prev) => ({ ...prev, newCount: 0 }));
    setMyGames((prev) => prev.map((g) => ({ ...g, is_new: 0 })));
  };

  const handleAnalyzeSyncedGame = async (g) => {
    if (g.is_new) {
      apiFetch(`/api/account/games/${encodeURIComponent(g.game_id)}/mark-seen`, { method: 'POST' });
    }
    setFlipped(g.user_color === 'black');
    await startAnalysis({
      pgn: g.pgn,
      source: 'chesscom',
      sourceUrl: g.url,
      depthOverride: account?.settings?.defaultDepth || reviewDepth,
    });
    loadMyGames(true);
    refreshAccount(true);
  };

  const handleOpenAnalyzedSyncedGame = async (g) => {
    if (g.is_new) {
      apiFetch(`/api/account/games/${encodeURIComponent(g.game_id)}/mark-seen`, { method: 'POST' });
      setMyGames((prev) => prev.map((x) => (x.game_id === g.game_id ? { ...x, is_new: 0 } : x)));
      setAccount((prev) => ({ ...prev, newCount: Math.max(0, (prev.newCount || 1) - 1) }));
    }
    setFlipped(g.user_color === 'black');
    await loadSavedGame(g.analyzed_game_id);
  };

  useEffect(() => {
    setSoundEnabled(soundOn);
  }, [soundOn]);

  // Derived active FEN, move object, evaluation
  const moves = analysis?.moves || [];
  const isOffLine = Boolean(exploreFen);
  const termination = useMemo(() => getGameTermination(analysis), [analysis]);
  const isAtGameEnd = moves.length > 0 && currentPly === moves.length && !isOffLine;
  const currentMove = currentPly > 0 && currentPly <= moves.length ? moves[currentPly - 1] : null;
  const baseFen = currentMove ? currentMove.fenAfter : analysis?.startFen || START_FEN;
  const displayedFen = exploreFen || baseFen;

  // Show the Game Over pop-up once when reaching the final move of a game
  useEffect(() => {
    if (!analysis?.id) {
      lastShownGameOverIdRef.current = null;
      setGameOverOpen(false);
      prevPlyRef.current = currentPly;
      return;
    }
    const arrivedAtEnd =
      isAtGameEnd &&
      prevPlyRef.current < moves.length &&
      !retryState?.active &&
      !showDashboard &&
      !showDaily &&
      !showPuzzles;

    if (arrivedAtEnd && termination && lastShownGameOverIdRef.current !== analysis.id) {
      lastShownGameOverIdRef.current = analysis.id;
      setGameOverOpen(true);
    }
    prevPlyRef.current = currentPly;
  }, [analysis?.id, currentPly, isAtGameEnd, moves.length, retryState?.active, showDashboard, showDaily, showPuzzles, termination]);

  const mistakePlies = useMemo(
    () =>
      moves
        .filter((m) => ['mistake', 'miss', 'blunder'].includes(m.classification))
        .map((m) => m.ply),
    [moves]
  );

  // Current Eval score shown on EvalBar
  const activeEval = useMemo(() => {
    if (isOffLine && liveResult.lines?.[0]?.score) return liveResult.lines[0].score;
    if (liveResult.lines?.[0]?.score && activeTab === 'engine' && !retryState?.active) {
      return liveResult.lines[0].score;
    }
    if (currentMove) return currentMove.evalAfter;
    return analysis?.startEval || { type: 'cp', mate: null, cp: 25, display: '+0.25' };
  }, [isOffLine, liveResult.lines, activeTab, currentMove, analysis, retryState]);

  // Last move highlight
  const lastMove = useMemo(() => {
    if (isOffLine && exploreHistory.length > 0) {
      const last = exploreHistory[exploreHistory.length - 1];
      return { from: last.from, to: last.to };
    }
    if (retryState?.active) {
      // Show opponent's previous move before the mistake
      const prevMove = retryState.targetPly > 1 ? moves[retryState.targetPly - 2] : null;
      return prevMove ? { from: prevMove.from, to: prevMove.to } : null;
    }
    if (currentMove) return { from: currentMove.from, to: currentMove.to };
    return null;
  }, [isOffLine, exploreHistory, retryState, moves, currentMove]);

  // Classification badge right on the destination square
  const classificationBadge = useMemo(() => {
    if (isOffLine || retryState?.active || !currentMove) return null;
    return { square: currentMove.to, type: currentMove.classification };
  }, [isOffLine, retryState, currentMove]);

  // Engine arrows overlay
  const engineArrows = useMemo(() => {
    const arrows = [];
    if (hoveredLine?.bestMoveUci) {
      const mv = uciToFromTo(hoveredLine.bestMoveUci);
      if (mv) arrows.push({ ...mv, color: '#5c8bb0', opacity: 0.88 });
      return arrows;
    }
    if (retryState?.active) {
      if (retryState.status === 'correct' || retryState.revealed) {
        const mv = uciToFromTo(retryState.bestMoveUci);
        if (mv) arrows.push({ ...mv, color: '#81b64c', opacity: 0.9 });
      }
      return arrows;
    }
    if (isOffLine || activeTab === 'engine') {
      const best = liveResult.lines?.[0]?.bestMoveUci;
      if (showBestArrow && best) {
        const mv = uciToFromTo(best);
        if (mv) arrows.push({ ...mv, color: '#81b64c', opacity: 0.85 });
      }
      if (showThreat && liveResult.threat?.moveUci) {
        const t = uciToFromTo(liveResult.threat.moveUci);
        if (t) arrows.push({ ...t, color: '#ca3431', opacity: 0.78 });
      }
      return arrows;
    }
    if (showBestArrow && currentMove?.bestMoveUci && currentMove.bestMoveUci !== currentMove.uci) {
      // Show arrow from position BEFORE the move (only if user wants to compare) OR show next best reply
      // Showing the better move on the current board uses topLinesAfter[0] for next move,
      // and for mistakes/blunders we highlight the missed best move arrow clearly.
      if (['inaccuracy', 'mistake', 'miss', 'blunder', 'excellent', 'good'].includes(currentMove.classification)) {
        const mv = uciToFromTo(currentMove.bestMoveUci);
        if (mv) arrows.push({ ...mv, color: '#81b64c', opacity: 0.78 });
      }
    } else if (showBestArrow && currentMove?.topLinesAfter?.[0]?.bestMoveUci) {
      const mv = uciToFromTo(currentMove.topLinesAfter[0].bestMoveUci);
      if (mv) arrows.push({ ...mv, color: '#81b64c', opacity: 0.65 });
    }
    return arrows;
  }, [hoveredLine, retryState, isOffLine, activeTab, liveResult, showBestArrow, showThreat, currentMove]);

  // Pre-fill Multi-PV lines from cached review data when on-line, or fetch live when exploring / Engine tab
  const displayedLines = useMemo(() => {
    if (isOffLine || (activeTab === 'engine' && liveResult.lines?.length)) {
      return liveResult.lines;
    }
    if (currentMove?.topLinesAfter?.length) return currentMove.topLinesAfter;
    if (currentPly === 0 && analysis?.startLines?.length) return analysis.startLines;
    return liveResult.lines;
  }, [isOffLine, activeTab, liveResult.lines, currentMove, currentPly, analysis]);

  // Run live Stockfish position analysis when exploring or on Engine tab with threat/depth changes
  useEffect(() => {
    const needLive = isOffLine || activeTab === 'engine' || showThreat;
    if (!needLive || retryState?.active) return;

    const timer = setTimeout(() => {
      if (abortLiveRef.current) abortLiveRef.current.abort();
      const ctrl = new AbortController();
      abortLiveRef.current = ctrl;
      setLiveResult((prev) => ({ ...prev, loading: true }));

      fetch('/api/analyze/position', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          fen: displayedFen,
          depth: liveDepth,
          multipv: 3,
          includeThreat: showThreat,
        }),
      })
        .then((r) => r.json())
        .then((data) => {
          if (data?.lines) {
            setLiveResult({ lines: data.lines, threat: data.threat || null, loading: false });
          } else {
            setLiveResult((prev) => ({ ...prev, loading: false }));
          }
        })
        .catch((err) => {
          if (err.name !== 'AbortError') {
            setLiveResult((prev) => ({ ...prev, loading: false }));
          }
        });
    }, 180);

    return () => clearTimeout(timer);
  }, [displayedFen, isOffLine, activeTab, liveDepth, showThreat, retryState?.active]);

  // Auto-play timer
  useEffect(() => {
    if (!isPlaying || !moves.length) return;
    playTimerRef.current = setInterval(() => {
      setCurrentPly((prev) => {
        if (prev >= moves.length) {
          setIsPlaying(false);
          return prev;
        }
        const next = prev + 1;
        const mv = moves[next - 1];
        if (mv) playMoveSound(mv);
        return next;
      });
    }, 850);
    return () => clearInterval(playTimerRef.current);
  }, [isPlaying, moves]);

  // Navigation helper
  const goToPly = useCallback(
    (ply, playSound = true) => {
      setIsPlaying(false);
      setExploreFen(null);
      setExploreHistory([]);
      setCustomCoach(null);
      setHoveredLine(null);
      setRetryState(null);
      const clamped = Math.max(0, Math.min(moves.length, ply));
      if (playSound && clamped > 0 && clamped !== currentPly) {
        const mv = moves[clamped - 1];
        if (mv) playMoveSound(mv);
      }
      setCurrentPly(clamped);
    },
    [moves, currentPly]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (importOpen || connectOpen || authOpen || gameOverOpen) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToPly(currentPly + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToPly(currentPly - 1);
      } else if (e.key === 'Home' || e.key === 'ArrowUp') {
        e.preventDefault();
        goToPly(0);
      } else if (e.key === 'End' || e.key === 'ArrowDown') {
        e.preventDefault();
        goToPly(moves.length);
      } else if (e.key.toLowerCase() === 'f') {
        setFlipped((v) => !v);
      } else if (e.key === ' ') {
        e.preventDefault();
        if (moves.length) setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentPly, moves.length, goToPly, importOpen, connectOpen, authOpen, gameOverOpen]);

  // Start SSE full game analysis
  const startAnalysis = async ({ pgn, source = 'pgn', sourceUrl = null, forceReanalyze = false, depthOverride = null }) => {
    const usedDepth = depthOverride || reviewDepth;
    setAnalyzing(true);
    setErrorMsg('');
    setIsPlaying(false);
    setExploreFen(null);
    setExploreHistory([]);
    setCustomCoach(null);
    setRetryState(null);
    setProgress({ current: 0, total: 1, message: 'Starting Stockfish 19...', moveSan: '', eval: '' });

    try {
      const resp = await apiFetch('/api/analyze/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pgn,
          depth: usedDepth,
          multipv: 3,
          source,
          sourceUrl,
          forceReanalyze,
        }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.detail || `Server error (${resp.status})`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const rawEvent of events) {
          const lines = rawEvent.split('\n');
          let eventName = 'message';
          let dataStr = '';
          for (const ln of lines) {
            if (ln.startsWith('event:')) eventName = ln.slice(6).trim();
            else if (ln.startsWith('data:')) dataStr += ln.slice(5).trim();
          }
          if (!dataStr) continue;
          const payload = JSON.parse(dataStr);
          if (eventName === 'progress') {
            setProgress(payload);
          } else if (eventName === 'complete') {
            setAnalysis(payload);
            setCurrentPly(0);
            setActiveTab('review');
            setHistoryRefresh((n) => n + 1);
          } else if (eventName === 'error') {
            throw new Error(payload.message || 'Analysis failed.');
          }
        }
      }
    } catch (e) {
      setErrorMsg(e.message || 'Analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  // Load saved analysis from history (and optionally jump straight into Retry mode on a specific ply!)
  const loadSavedGame = async (gameId, retryPly = null) => {
    try {
      const resp = await apiFetch(`/api/history/${gameId}`);
      if (!resp.ok) throw new Error('Could not load saved game.');
      const data = await resp.json();
      setAnalysis(data);
      setExploreFen(null);
      setExploreHistory([]);
      setCustomCoach(null);
      setRetryState(null);
      setShowDashboard(false);
      setShowDaily(false);
      setShowPuzzles(false);
      setPlayVsEngine(false);
      setPvPreviewLabel('');

      if (retryPly && data.moves?.[retryPly - 1]) {
        const mv = data.moves[retryPly - 1];
        setFlipped(mv.color === 'black');
        setCurrentPly(retryPly - 1);
        setExploreFen(mv.fenBefore);
        setActiveTab('moves');
        setRetryState({
          active: true,
          list: [retryPly],
          index: 0,
          total: 1,
          targetPly: retryPly,
          moveSan: mv.san,
          bestMoveUci: mv.bestMoveUci,
          bestMoveSan: mv.bestMoveSan,
          fenBefore: mv.fenBefore,
          status: 'prompt',
          hintActive: false,
          revealed: false,
          message: `It's ${mv.color === 'white' ? 'White' : 'Black'} to move. Spot a stronger move than ${mv.san}!`,
        });
      } else {
        setCurrentPly(0);
        setActiveTab('review');
      }
    } catch (e) {
      setErrorMsg(e.message);
    }
  };

  // Start Retry Mistakes mode for a specific ply or all mistakes
  const startRetryAt = (targetPly, listOverride = null) => {
    const list = listOverride || (mistakePlies.length ? mistakePlies : [targetPly]);
    const idx = Math.max(0, list.indexOf(targetPly));
    const mv = moves[targetPly - 1];
    if (!mv) return;
    setIsPlaying(false);
    setExploreFen(mv.fenBefore);
    setExploreHistory([]);
    setCustomCoach(null);
    setCurrentPly(targetPly - 1);
    setActiveTab('moves');
    setRetryState({
      active: true,
      list,
      index: idx,
      total: list.length,
      targetPly,
      moveSan: mv.san,
      bestMoveUci: mv.bestMoveUci,
      bestMoveSan: mv.bestMoveSan,
      fenBefore: mv.fenBefore,
      status: 'prompt',
      hintActive: false,
      revealed: false,
      message: `It's ${mv.color === 'white' ? 'White' : 'Black'} to move. Spot a stronger move than ${mv.san}!`,
    });
  };

  const handleNextRetry = () => {
    if (!retryState) return;
    if (retryState.index + 1 >= retryState.list.length) {
      setRetryState(null);
      setExploreFen(null);
      return;
    }
    const nextIdx = retryState.index + 1;
    startRetryAt(retryState.list[nextIdx], retryState.list);
  };

  const handleRevealRetry = () => {
    if (!retryState?.bestMoveUci) return;
    const mv = moves[retryState.targetPly - 1];
    setRetryState((prev) => ({
      ...prev,
      status: 'correct',
      revealed: true,
      message: `Best move was ${prev.bestMoveSan}. ${mv?.coach?.whyBest || ''}`,
    }));
  };

  // Handle user making a move on the board (Retry or Self-Analysis exploration)
  const handleBoardMove = (from, to, promotion) => {
    const chess = new Chess(displayedFen);
    let moved;
    try {
      moved = chess.move({ from, to, promotion: promotion || 'q' });
    } catch {
      return false;
    }
    if (!moved) return false;

    const uci = `${moved.from}${moved.to}${moved.promotion || ''}`;

    // Retry Mistakes verification
    if (retryState?.active) {
      const targetMove = moves[retryState.targetPly - 1];
      const matchesBest =
        uci === retryState.bestMoveUci ||
        (moved.san === retryState.bestMoveSan);

      // Also accept if it's in the top engine alternatives close to best
      const altGood = (targetMove?.topLinesBefore || []).some(
        (l) => l.bestMoveUci === uci && Math.abs((l.score?.cp || 0) - (targetMove.evalBefore?.cp || 0)) <= 65
      );

      if (matchesBest || altGood) {
        playRetryFeedback(true);
        setExploreFen(chess.fen());
        setExploreHistory([{ from, to, san: moved.san, uci, fenBefore: displayedFen }]);
        setRetryState((prev) => ({
          ...prev,
          status: 'correct',
          message: matchesBest
            ? `Nailed it! ${moved.san} is the engine's best move. ${targetMove?.coach?.whyBest || ''}`
            : `Great find! ${moved.san} is also much better than ${prev.moveSan}.`,
        }));
        return true;
      } else {
        playRetryFeedback(false);
        setRetryState((prev) => ({
          ...prev,
          status: 'wrong',
          message: `${moved.san} isn't the strongest move here. Try again or tap Show Hint!`,
        }));
        return false;
      }
    }

    // Normal exploration mode
    playMoveSound({
      isCapture: moved.captured != null,
      isCastle: moved.flags?.includes('k') || moved.flags?.includes('q'),
      isCheck: chess.inCheck(),
      isCheckmate: chess.isCheckmate(),
    });
    setCustomCoach(null);
    setPvPreviewLabel('');
    const nextFen = chess.fen();
    setExploreHistory((prev) => [...prev, { from, to, san: moved.san, uci, fenBefore: displayedFen }]);
    setExploreFen(nextFen);
    if (activeTab === 'review') setActiveTab('engine');

    // Play vs Stockfish automatic reply when enabled
    if (playVsEngine && !chess.isGameOver()) {
      apiFetch('/api/engine/play-move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen: nextFen, level: playLevel }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d?.moveUci && d.fenAfter) {
            const mv = uciToFromTo(d.moveUci);
            if (mv) {
              setExploreHistory((prev) => [
                ...prev,
                { from: mv.from, to: mv.to, san: d.moveSan, uci: d.moveUci, fenBefore: nextFen },
              ]);
              setExploreFen(d.fenAfter);
              playMoveSound({ isCheck: d.fenAfter.includes('+') });
            }
          }
        })
        .catch(() => {});
    }
    return true;
  };

  // Interactive PV line stepping: jump to any move inside Best line / Punishment / Engine line
  const handlePreviewPvSequence = (startFen, sanList, label) => {
    if (!startFen || !sanList?.length) return;
    try {
      const ch = new Chess(startFen);
      const hist = [];
      for (const san of sanList) {
        const fenBefore = ch.fen();
        const mv = ch.move(san);
        if (!mv) break;
        hist.push({ from: mv.from, to: mv.to, san: mv.san, uci: `${mv.from}${mv.to}${mv.promotion || ''}`, fenBefore });
      }
      if (hist.length > 0) {
        setIsPlaying(false);
        setExploreHistory(hist);
        setExploreFen(ch.fen());
        setPvPreviewLabel(label || 'Previewing line');
        playMoveSound({ isCapture: false });
      }
    } catch {
      // ignore invalid PV
    }
  };

  const handleShareGame = async () => {
    if (!analysis?.id) return;
    try {
      const r = await apiFetch(`/api/share/${encodeURIComponent(analysis.id)}`, { method: 'POST' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || 'Could not create share link.');
      const url = `${window.location.origin}/?share=${d.shareId}`;
      try {
        await navigator.clipboard.writeText(url);
        setToast({ message: 'Share link copied to clipboard!' });
      } catch {
        setToast({ message: `Share link: ${url}` });
      }
    } catch (e) {
      setErrorMsg(e.message || 'Share failed.');
    }
  };

  const handleDownloadPgn = () => {
    if (!analysis) return;
    const pgnOut = buildAnnotatedPgn(analysis);
    const blob = new Blob([pgnOut], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(analysis.meta?.white || 'white').replace(/\s+/g, '_')}_vs_${(analysis.meta?.black || 'black').replace(/\s+/g, '_')}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
    setToast({ message: 'Annotated PGN downloaded!' });
  };

  const handleBatchReview = async (queue) => {
    if (!queue?.length) return;
    setBatchStatus({ active: true, current: 0, total: queue.length });
    for (let i = 0; i < queue.length; i++) {
      setBatchStatus({ active: true, current: i + 1, total: queue.length });
      const g = queue[i];
      await startAnalysis({
        pgn: g.pgn,
        source: 'chesscom',
        sourceUrl: g.url,
        depthOverride: Math.min(10, account?.settings?.defaultDepth || 10),
      });
    }
    setBatchStatus(null);
    loadMyGames(true);
    refreshAccount(true);
    setToast({ message: `Batch review finished (${queue.length} games)!` });
  };

  // Explain the last exploration move with Coach reasoning
  const handleExplainCustomMove = async () => {
    const last = exploreHistory[exploreHistory.length - 1];
    if (!last) return;
    setExplainingCustom(true);
    try {
      const resp = await fetch('/api/explain-move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fen: last.fenBefore,
          moveUci: last.uci,
          depth: Math.min(liveDepth, 16),
        }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setCustomCoach({
          san: data.san,
          bestMoveSan: data.bestMoveSan,
          classification: data.classification.classification,
          colorHex: data.classification.color,
          evalAfter: data.evalAfter,
          winBefore: data.classification.winBefore,
          winAfter: data.classification.winAfter,
          winLoss: data.classification.winLoss,
          coach: data.coach,
        });
      }
    } finally {
      setExplainingCustom(false);
    }
  };

  // Jump to first/next move of a classification for White or Black
  const handleJumpToClassification = (color, cls) => {
    const matching = moves.filter((m) => m.color === color && m.classification === cls);
    if (!matching.length) return;
    const afterCurrent = matching.find((m) => m.ply > currentPly);
    const target = afterCurrent || matching[0];
    goToPly(target.ply);
    setActiveTab('moves');
  };

  // Captured pieces & material diff for player bars
  const capturedInfo = useMemo(() => getCapturedAndMaterial(displayedFen), [displayedFen]);
  const topIsWhite = flipped;
  const topName = topIsWhite ? analysis?.meta?.white || 'White' : analysis?.meta?.black || 'Black';
  const botName = topIsWhite ? analysis?.meta?.black || 'Black' : analysis?.meta?.white || 'White';
  const topElo = topIsWhite ? analysis?.meta?.whiteElo : analysis?.meta?.blackElo;
  const botElo = topIsWhite ? analysis?.meta?.blackElo : analysis?.meta?.whiteElo;
  const topAcc = topIsWhite ? analysis?.summary?.white?.accuracy : analysis?.summary?.black?.accuracy;
  const botAcc = topIsWhite ? analysis?.summary?.black?.accuracy : analysis?.summary?.white?.accuracy;
  const topCaps = topIsWhite ? capturedInfo.whiteCaptured : capturedInfo.blackCaptured;
  const botCaps = topIsWhite ? capturedInfo.blackCaptured : capturedInfo.whiteCaptured;
  const topMatAdv = topIsWhite
    ? capturedInfo.diff > 0 ? `+${capturedInfo.diff}` : ''
    : capturedInfo.diff < 0 ? `+${Math.abs(capturedInfo.diff)}` : '';
  const botMatAdv = !topIsWhite
    ? capturedInfo.diff > 0 ? `+${capturedInfo.diff}` : ''
    : capturedInfo.diff < 0 ? `+${Math.abs(capturedInfo.diff)}` : '';

  const getLastClockForColor = (color) => {
    for (let i = currentPly - 1; i >= 0; i--) {
      if (moves[i]?.color === color && moves[i]?.clock) return formatClock(moves[i].clock);
    }
    return null;
  };
  const topClock = getLastClockForColor(topIsWhite ? 'white' : 'black');
  const botClock = getLastClockForColor(topIsWhite ? 'black' : 'white');

  const pct = progress.total ? Math.round((progress.current / progress.total) * 100) : 0;

  const renderPlayerBar = ({ name, elo, acc, caps, matAdv, clock, isWhite }) => (
    <div className="h-[40px] flex items-center justify-between gap-2 px-0.5 select-none">
      <div className="flex items-center gap-2 min-w-0">
        <div
          className={`w-7 h-7 rounded-[4px] border shrink-0 flex items-center justify-center text-xs font-bold ${
            isWhite
              ? 'bg-[#f0efe9] text-[#262421] border-black/30'
              : 'bg-[#21201d] text-[#f0efe9] border-[#524e47]'
          }`}
        >
          {(name || '?')[0].toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[13px] font-bold text-white leading-tight">
            <span className="truncate max-w-[160px] sm:max-w-[220px]">{name}</span>
            {elo && <span className="text-[11px] font-normal text-[#9b9892]">({elo})</span>}
            {acc != null && (
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-[#81b64c]/20 text-[#9dd463] border border-[#81b64c]/30">
                {acc.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="flex items-center gap-0.5 h-4 mt-0.5">
            {caps.map((pk, idx) => (
              <img
                key={idx}
                src={`/pieces/${pk}.svg`}
                alt=""
                className="w-3.5 h-3.5 opacity-90 -mr-1"
              />
            ))}
            {matAdv && (
              <span className="ml-2 text-[10px] font-bold text-[#c7c4be]">{matAdv}</span>
            )}
          </div>
        </div>
      </div>
      {clock && (
        <div className="font-mono text-xs font-bold px-2 py-1 rounded bg-[#21201d] border border-[#3d3a35] text-[#e8e6e3] shrink-0">
          {clock}
        </div>
      )}
    </div>
  );

  const hintSquare = retryState?.active && retryState.hintActive && retryState.bestMoveUci
    ? retryState.bestMoveUci.slice(0, 2)
    : null;

  const activeNav = showPuzzles
    ? 'puzzles'
    : showDashboard
    ? 'stats'
    : showDaily
    ? 'daily'
    : activeTab === 'mygames'
    ? 'games'
    : 'review';

  const selectNav = (id) => {
    setShowPuzzles(id === 'puzzles');
    setShowDashboard(id === 'stats');
    setShowDaily(id === 'daily');
    if (id === 'games') setActiveTab('mygames');
    if (id === 'review' && activeTab === 'mygames') setActiveTab(analysis ? 'review' : 'moves');
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#302e2b] text-[#e8e6e3]">
      {/* ===== DESKTOP CHESS.COM-STYLE LEFT ICON RAIL ===== */}
      <aside className="hidden lg:flex w-[74px] shrink-0 flex-col items-center justify-between py-2.5 bg-[#262421] border-r border-[#1e1d1a] sticky top-0 h-screen z-30 select-none">
        <div className="flex flex-col items-center gap-1 w-full px-1">
          <button
            onClick={() => selectNav('review')}
            className="mb-2 flex flex-col items-center gap-1 group"
            title="ChessReview"
          >
            <div className="w-10 h-10 rounded-lg bg-[#81b64c] flex items-center justify-center shadow-md group-hover:brightness-110 transition">
              <img src="/pieces/wN.svg" alt="" className="w-7 h-7" />
            </div>
          </button>

          {[
            { id: 'review', label: 'Review', icon: Award, color: '#81b64c' },
            { id: 'games', label: 'Games', icon: Gamepad2, color: '#e8e6e3', badge: account?.newCount || 0 },
            { id: 'puzzles', label: 'Puzzles', icon: Puzzle, color: '#9dd463', badge: duePuzzlesCount },
            { id: 'stats', label: 'Stats', icon: BarChart3, color: '#5c8bb0' },
            { id: 'daily', label: 'Daily', icon: Sun, color: '#f7c631' },
          ].map((item) => {
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                onClick={() => selectNav(item.id)}
                className={`relative w-full py-2 rounded-lg flex flex-col items-center gap-0.5 transition-colors ${
                  isActive
                    ? 'bg-[#36332e] text-white'
                    : 'text-[#a7a49e] hover:bg-[#302e2b] hover:text-white'
                }`}
              >
                {isActive && (
                  <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-[#81b64c]" />
                )}
                <item.icon size={19} style={{ color: isActive ? item.color : undefined }} />
                <span className="text-[10px] font-bold leading-tight">{item.label}</span>
                {item.badge > 0 && (
                  <span className="absolute top-1 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#81b64c] text-white text-[9px] font-extrabold flex items-center justify-center">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Rail Bottom Utility Stack */}
        <div className="flex flex-col items-center gap-1.5 w-full px-1.5">
          <button
            onClick={() => setImportOpen(true)}
            className="w-full py-2 rounded-lg bg-[#81b64c] hover:brightness-110 text-white flex flex-col items-center gap-0.5 shadow-sm transition"
            title="Import Game (PGN / Chess.com / Lichess)"
          >
            <Plus size={18} strokeWidth={2.6} />
            <span className="text-[9px] font-extrabold">Import</span>
          </button>

          <button
            onClick={() => setConnectOpen(true)}
            className="relative w-full py-1.5 rounded-lg text-[#a7a49e] hover:bg-[#302e2b] hover:text-white flex flex-col items-center gap-0.5 transition-colors"
            title={account?.connected ? `Chess.com: ${account.username}` : 'Connect Chess.com'}
          >
            {account?.connected && (
              <span
                className={`absolute top-1 right-2.5 w-2 h-2 rounded-full ${
                  account.settings?.autoSync ? 'bg-[#81b64c] animate-pulse' : 'bg-[#6e6b65]'
                }`}
              />
            )}
            <Link2 size={17} className={account?.connected ? 'text-[#81b64c]' : ''} />
            <span className="text-[9px] font-semibold">Sync</span>
          </button>

          <div className="flex items-center gap-1">
            <div className="relative">
              <button
                onClick={() => setShowThemeMenu((v) => !v)}
                className="p-1.5 rounded-lg text-[#a7a49e] hover:bg-[#302e2b] hover:text-white"
                title="Board theme"
              >
                <Palette size={15} />
              </button>
              {showThemeMenu && (
                <div className="absolute left-full bottom-0 ml-2 w-40 rounded-lg bg-[#262421] border border-[#45423d] shadow-2xl py-1 z-50">
                  {Object.entries(BOARD_THEMES).map(([k, th]) => (
                    <button
                      key={k}
                      onClick={() => {
                        setThemeKey(k);
                        setShowThemeMenu(false);
                      }}
                      className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-[#36332e] ${
                        themeKey === k ? 'text-[#81b64c] font-bold' : 'text-[#e8e6e3]'
                      }`}
                    >
                      <span className="w-3.5 h-3.5 rounded-sm border border-black/30 overflow-hidden grid grid-cols-2">
                        <span style={{ backgroundColor: th.light }} />
                        <span style={{ backgroundColor: th.dark }} />
                        <span style={{ backgroundColor: th.dark }} />
                        <span style={{ backgroundColor: th.light }} />
                      </span>
                      {th.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              onClick={() => setSoundOn((v) => !v)}
              className="p-1.5 rounded-lg text-[#a7a49e] hover:bg-[#302e2b] hover:text-white"
              title={soundOn ? 'Mute sound' : 'Enable sound'}
            >
              {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>
          </div>

          <button
            onClick={() => setAuthOpen(true)}
            className="w-full py-1.5 rounded-lg text-[#c7c4be] hover:bg-[#302e2b] hover:text-white flex flex-col items-center gap-0.5 transition-colors"
            title={authUser ? `Signed in as ${authUser.email}` : 'Sign in / Create Account'}
          >
            {authUser ? (
              <span className="w-7 h-7 rounded-full bg-[#81b64c] text-white text-xs font-extrabold flex items-center justify-center">
                {(authUser.displayName || authUser.email || '?')[0].toUpperCase()}
              </span>
            ) : (
              <User size={18} className="text-[#81b64c]" />
            )}
            <span className="text-[9px] font-bold truncate max-w-[60px]">
              {authUser ? authUser.displayName : 'Sign In'}
            </span>
          </button>
        </div>
      </aside>

      {/* ===== MAIN COLUMN (Mobile Header + Workspace) ===== */}
      <div className="flex-1 min-w-0 flex flex-col pb-safe-nav lg:pb-0">
        {/* Compact Mobile-Only Top Header (zero overlap, native Chess.com feel!) */}
        <header className="lg:hidden h-11 px-3 bg-[#21201d] border-b border-[#3a3733] flex items-center justify-between gap-2 shrink-0 sticky top-0 z-30">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded bg-[#81b64c] flex items-center justify-center shrink-0">
              <img src="/pieces/wN.svg" alt="" className="w-4 h-4" />
            </div>
            <span className="font-display font-extrabold text-sm text-white whitespace-nowrap">
              Chess<span className="text-[#81b64c]">Review</span>
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={account?.connected ? handleManualSync : () => setConnectOpen(true)}
              className="p-1.5 rounded-md text-[#c7c4be] hover:bg-[#33302c]"
              title={account?.connected ? `Sync ${account.username}` : 'Connect Chess.com'}
            >
              {account?.connected ? (
                <RefreshCw size={15} className={syncingNow || account.syncing ? 'animate-spin text-[#81b64c]' : 'text-[#81b64c]'} />
              ) : (
                <Link2 size={15} className="text-[#81b64c]" />
              )}
            </button>
            <button
              onClick={() => {
                const keys = Object.keys(BOARD_THEMES);
                setThemeKey(keys[(keys.indexOf(themeKey) + 1) % keys.length]);
              }}
              className="p-1.5 rounded-md text-[#c7c4be] hover:bg-[#33302c]"
              title="Switch board theme"
            >
              <Palette size={15} />
            </button>
            <button
              onClick={() => setSoundOn((v) => !v)}
              className="p-1.5 rounded-md text-[#c7c4be] hover:bg-[#33302c]"
              title={soundOn ? 'Mute' : 'Unmute'}
            >
              {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>
            <button
              onClick={() => setImportOpen(true)}
              className="cc-btn-primary px-2 py-1 rounded text-[11px] flex items-center gap-1 ml-0.5 whitespace-nowrap"
            >
              <Plus size={13} />
              Import
            </button>
            <button
              onClick={() => setAuthOpen(true)}
              className="p-1 rounded-md border border-[#3f3c37] bg-[#2b2926] ml-0.5"
              title={authUser ? authUser.email : 'Sign In'}
            >
              {authUser ? (
                <span className="w-5 h-5 rounded-full bg-[#81b64c] text-white text-[10px] font-extrabold flex items-center justify-center">
                  {(authUser.displayName || authUser.email || '?')[0].toUpperCase()}
                </span>
              ) : (
                <User size={15} className="text-[#81b64c]" />
              )}
            </button>
          </div>
        </header>

      {/* Progress / Error banners */}
      {analyzing && (
        <div className="px-4 py-2 bg-[#262421] border-b border-[#81b64c]/40 flex items-center gap-3">
          <Loader2 size={16} className="animate-spin text-[#81b64c] shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-semibold text-white truncate">
                Analyzing with Stockfish 19 (d{reviewDepth})
                {progress.moveSan ? ` · ${progress.moveSan} (${progress.eval})` : ''}
              </span>
              <span className="font-mono text-[#9dd463] font-bold">
                {progress.current}/{progress.total || '?'} ({pct}%)
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[#3a3733] overflow-hidden">
              <div
                className="h-full bg-[#81b64c] transition-all duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="px-4 py-2 bg-[#ca3431]/20 border-b border-[#ca3431]/50 text-xs text-[#f5b4b2] flex items-center gap-2">
          <AlertCircle size={14} />
          <span className="flex-1">{errorMsg}</span>
          <button onClick={() => setErrorMsg('')} className="underline text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Layout or Full-View Puzzles / Dashboard / Daily Report */}
      {showPuzzles ? (
        <PuzzleTrainerView
          onBack={() => setShowPuzzles(false)}
          onOpenGame={(gameId) => loadSavedGame(gameId)}
        />
      ) : showDaily ? (
        <DailyReportView
          onBack={() => setShowDaily(false)}
          onOpenGame={(gameId) => loadSavedGame(gameId)}
          onJumpToRetryMove={(gameId, ply) => loadSavedGame(gameId, ply)}
        />
      ) : showDashboard ? (
        <DashboardView
          refreshKey={historyRefresh}
          onBack={() => setShowDashboard(false)}
          onOpenGame={(gameId) => loadSavedGame(gameId)}
          onJumpToRetryMove={(gameId, ply) => loadSavedGame(gameId, ply)}
          onOpenImport={() => {
            setShowDashboard(false);
            setImportOpen(true);
          }}
        />
      ) : (
      <main className="flex-1 max-w-[1260px] w-full mx-auto p-2 sm:p-3 lg:py-2.5 lg:px-4 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_410px] gap-3 lg:gap-4 items-start">
        {/* LEFT COLUMN: Eval Bar + Board + Player Bars + Controls — fits cleanly in one frame! */}
        <div className="flex flex-col items-center w-full">
          <div className="w-full max-w-[min(100%,540px)] lg:max-w-[min(100%,calc(100vh-145px),600px)] flex gap-1.5 sm:gap-2">
            {/* Eval Bar aligned with board height */}
            <div className="flex flex-col">
              <div className="h-[40px] shrink-0" />
              <div className="flex-1 min-h-0 flex">
                <EvalBar score={activeEval} flipped={flipped} />
              </div>
              <div className="h-[40px] shrink-0" />
            </div>

            {/* Board Column */}
            <div className="flex-1 min-w-0 flex flex-col gap-0.5">
              {renderPlayerBar({
                name: topName,
                elo: topElo,
                acc: topAcc,
                caps: topCaps,
                matAdv: topMatAdv,
                clock: topClock,
                isWhite: topIsWhite,
              })}

              <ChessBoard
                fen={displayedFen}
                flipped={flipped}
                themeKey={themeKey}
                lastMove={lastMove}
                classificationBadge={classificationBadge}
                engineArrows={engineArrows}
                hintSquare={hintSquare}
                interactive={true}
                onMove={handleBoardMove}
              />

              {renderPlayerBar({
                name: botName,
                elo: botElo,
                acc: botAcc,
                caps: botCaps,
                matAdv: botMatAdv,
                clock: botClock,
                isWhite: !topIsWhite,
              })}
            </div>
          </div>

          {/* Transport / Action Controls */}
          <div className="w-full max-w-[min(100%,540px)] lg:max-w-[min(100%,calc(100vh-145px),600px)] mt-1 pl-6 sm:pl-9 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                onClick={() => goToPly(0)}
                disabled={!moves.length && !isOffLine}
                className="cc-btn-secondary p-2 rounded-md disabled:opacity-40"
                title="First move (Home)"
              >
                <ChevronFirst size={16} />
              </button>
              <button
                onClick={() => {
                  if (isOffLine && exploreHistory.length > 1) {
                    const nextHist = exploreHistory.slice(0, -1);
                    setExploreFen(exploreHistory[exploreHistory.length - 1].fenBefore);
                    setExploreHistory(nextHist);
                    setCustomCoach(null);
                  } else if (isOffLine) {
                    setExploreFen(null);
                    setExploreHistory([]);
                    setCustomCoach(null);
                    setRetryState(null);
                  } else {
                    goToPly(currentPly - 1);
                  }
                }}
                disabled={currentPly === 0 && !isOffLine}
                className="cc-btn-secondary p-2 rounded-md disabled:opacity-40"
                title="Previous move (Left arrow)"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                onClick={() => setIsPlaying((p) => !p)}
                disabled={!moves.length}
                className="cc-btn-secondary p-2 rounded-md disabled:opacity-40"
                title="Auto-play (Space)"
              >
                {isPlaying ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button
                onClick={() => goToPly(currentPly + 1)}
                disabled={!moves.length || currentPly >= moves.length}
                className="cc-btn-secondary p-2 rounded-md disabled:opacity-40"
                title="Next move (Right arrow)"
              >
                <ChevronRight size={16} />
              </button>
              <button
                onClick={() => goToPly(moves.length)}
                disabled={!moves.length || currentPly >= moves.length}
                className="cc-btn-secondary p-2 rounded-md disabled:opacity-40"
                title="Last move (End)"
              >
                <ChevronLast size={16} />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {isOffLine && !retryState?.active && (
                <button
                  onClick={() => {
                    setExploreFen(null);
                    setExploreHistory([]);
                    setCustomCoach(null);
                    setPvPreviewLabel('');
                    setPlayVsEngine(false);
                  }}
                  className="px-2.5 py-1.5 rounded-md bg-[#5c8bb0]/25 border border-[#5c8bb0]/50 text-[#cde3f5] text-xs font-semibold flex items-center gap-1 hover:bg-[#5c8bb0]/40 whitespace-nowrap"
                  title={pvPreviewLabel || 'Return to game line'}
                >
                  <Undo2 size={13} />
                  {pvPreviewLabel ? 'Exit preview' : 'Back to game'}
                </button>
              )}
              <button
                onClick={() => setShowBestArrow((v) => !v)}
                className={`cc-btn-secondary px-2.5 py-2 rounded-md text-xs flex items-center gap-1 ${
                  showBestArrow ? 'text-[#9dd463]' : 'text-[#a7a49e]'
                }`}
                title="Toggle best move arrow"
              >
                {showBestArrow ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
              <button
                onClick={() => setFlipped((v) => !v)}
                className="cc-btn-secondary p-2 rounded-md"
                title="Flip board (F)"
              >
                <FlipVertical2 size={16} />
              </button>
            </div>
          </div>

          {/* Quick empty-state prompt */}
          {!analysis && !analyzing && (
            <div className="w-full max-w-[min(100%,540px)] lg:max-w-[min(100%,calc(100vh-145px),600px)] mt-2.5 pl-6 sm:pl-9">
              <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-display font-bold text-sm text-white">
                    Try it instantly with a classic game
                  </div>
                  <div className="text-xs text-[#9b9892]">
                    Or import your own games from Chess.com, Lichess, or a PGN file.
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      startAnalysis({ pgn: SAMPLE_GAMES[0].pgn, source: 'sample' })
                    }
                    className="cc-btn-secondary px-3 py-1.5 rounded-md text-xs"
                  >
                    Opera Game
                  </button>
                  <button
                    onClick={() =>
                      startAnalysis({ pgn: SAMPLE_GAMES[2].pgn, source: 'sample' })
                    }
                    className="cc-btn-primary px-3 py-1.5 rounded-md text-xs"
                  >
                    Sample Blunders
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Chess.com-style full-height Game Review panel with pinned bottom controls */}
        <aside className="w-full rounded-xl bg-[#262421] border border-[#3d3a35] shadow-2xl overflow-hidden flex flex-col lg:h-[calc(100vh-20px)] lg:sticky lg:top-2.5">
          {/* Tabs */}
          <div className="grid grid-cols-5 bg-[#21201d] border-b border-[#3d3a35] shrink-0">
            {[
              { id: 'mygames', label: 'Games', icon: Gamepad2, badge: account?.newCount || 0 },
              { id: 'review', label: 'Review', icon: Award },
              { id: 'moves', label: 'Moves', icon: List },
              { id: 'engine', label: 'Engine', icon: Cpu },
              { id: 'history', label: 'History', icon: History },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`relative py-2.5 px-1 text-[11px] font-bold flex items-center justify-center gap-1 border-b-2 transition-colors ${
                  activeTab === t.id
                    ? 'border-[#81b64c] text-white bg-[#2a2825]'
                    : 'border-transparent text-[#9b9892] hover:text-white'
                }`}
              >
                <t.icon size={12} />
                <span className="truncate">{t.label}</span>
                {t.badge > 0 && (
                  <span className="px-1 rounded-full bg-[#81b64c] text-white text-[9px] font-extrabold leading-tight">
                    {t.badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Scrollable content area */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {/* Persistent Eval Graph when game loaded */}
            {analysis && activeTab !== 'history' && activeTab !== 'mygames' && (
              <EvalGraph
                startEval={analysis.startEval}
                moves={moves}
                currentPly={currentPly}
                phaseStarts={analysis.phaseStarts}
                onSelectPly={(p) => goToPly(p)}
              />
            )}

            {/* Coach explanation card on Moves / Engine / Retry */}
            {(activeTab === 'moves' || retryState?.active || customCoach) && activeTab !== 'mygames' && (
              <CoachCard
                moveData={currentMove}
                opening={analysis?.opening}
                termination={termination}
                isLastMove={isAtGameEnd}
                isAnalyzing={analyzing}
                customCoach={customCoach}
                retryState={retryState}
                showBestArrow={showBestArrow}
                onToggleBestArrow={() => setShowBestArrow((v) => !v)}
                onRetryMove={() => currentMove && startRetryAt(currentMove.ply)}
                onShowHint={() =>
                  setRetryState((prev) => (prev ? { ...prev, hintActive: true } : prev))
                }
                onApplyBestMove={handleRevealRetry}
                onNextMistake={handleNextRetry}
                onPreviewLine={() => setShowBestArrow(true)}
                onPreviewPvMove={handlePreviewPvSequence}
              />
            )}

            {/* Tab Content */}
            {activeTab === 'mygames' && (
              <MyGamesPanel
                account={account}
                games={myGames}
                loading={loadingMyGames}
                syncing={syncingNow || Boolean(account?.syncing)}
                batchStatus={batchStatus}
                onOpenConnect={() => setConnectOpen(true)}
                onSyncNow={handleManualSync}
                onAnalyzeGame={handleAnalyzeSyncedGame}
                onBatchReview={handleBatchReview}
                onOpenAnalyzedGame={handleOpenAnalyzedSyncedGame}
                onMarkAllSeen={handleMarkAllSeen}
              />
            )}

            {activeTab === 'review' && (
              <GameReviewPanel
                analysis={analysis}
                mistakeCount={mistakePlies.length}
                onJumpToClassification={handleJumpToClassification}
                onStartRetryAll={() =>
                  mistakePlies.length && startRetryAt(mistakePlies[0], mistakePlies)
                }
                onShareGame={handleShareGame}
                onDownloadPgn={handleDownloadPgn}
              />
            )}

            {activeTab === 'moves' && (
              <div className="rounded-lg overflow-hidden border border-[#3d3a35] bg-[#21201d]">
                <MoveList
                  moves={moves}
                  currentPly={currentPly}
                  termination={termination}
                  onSelectPly={(p) => goToPly(p)}
                />
              </div>
            )}

            {activeTab === 'engine' && (
              <div className="space-y-3">
                <EngineLines
                  lines={displayedLines}
                  depth={liveDepth}
                  onChangeDepth={setLiveDepth}
                  showThreat={showThreat}
                  onToggleThreat={() => setShowThreat((v) => !v)}
                  threat={liveResult.threat}
                  loading={liveResult.loading}
                  isOffLine={isOffLine}
                  engineName={engineInfo?.name || 'Stockfish 19'}
                  currentFen={displayedFen}
                  onHoverLine={setHoveredLine}
                  onPreviewPvSequence={handlePreviewPvSequence}
                  onClickMove={(uci) => {
                    const mv = uciToFromTo(uci);
                    if (mv) handleBoardMove(mv.from, mv.to, mv.promotion);
                  }}
                  canExplainCustom={exploreHistory.length > 0}
                  explainingCustom={explainingCustom}
                  onExplainCurrentMove={handleExplainCustomMove}
                  playVsEngine={playVsEngine}
                  playLevel={playLevel}
                  onTogglePlayVsEngine={() => setPlayVsEngine((v) => !v)}
                  onChangePlayLevel={setPlayLevel}
                />
                <OpeningExplorer
                  fen={displayedFen}
                  onPlayMove={(uci) => {
                    const mv = uciToFromTo(uci);
                    if (mv) handleBoardMove(mv.from, mv.to, mv.promotion);
                  }}
                />
              </div>
            )}

            {activeTab === 'history' && (
              <HistoryPanel
                activeGameId={analysis?.id}
                refreshKey={historyRefresh}
                onSelectGame={loadSavedGame}
              />
            )}
          </div>

          {/* Chess.com-style pinned bottom Game Review footer (desktop) */}
          {analysis && activeTab !== 'mygames' && activeTab !== 'history' && (
            <div className="hidden lg:flex items-center gap-1.5 p-2.5 bg-[#21201d] border-t border-[#3a3733] shrink-0">
              <button
                onClick={() => goToPly(currentPly - 1)}
                disabled={currentPly === 0}
                className="cc-btn-secondary py-2 px-3 rounded-lg disabled:opacity-40"
                title="Previous move"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                onClick={() => {
                  if (activeTab === 'review') setActiveTab('moves');
                  if (currentPly < moves.length) goToPly(currentPly + 1);
                  else goToPly(0);
                }}
                className="cc-btn-primary flex-1 py-2 rounded-lg text-sm flex items-center justify-center gap-1.5"
              >
                {currentPly === 0 ? 'Start Review' : currentPly < moves.length ? 'Next Move' : 'Replay Game'}
                <ChevronRight size={15} />
              </button>
              <button
                onClick={() => goToPly(moves.length)}
                disabled={currentPly >= moves.length}
                className="cc-btn-secondary py-2 px-3 rounded-lg disabled:opacity-40"
                title="Last move"
              >
                <ChevronLast size={16} />
              </button>
            </div>
          )}
        </aside>
      </main>
      )}
      </div>

      {/* ===== MOBILE CHESS.COM-STYLE FIXED BOTTOM NAVIGATION BAR ===== */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#21201d] border-t border-[#3a3733] grid grid-cols-5 select-none">
        {[
          { id: 'review', label: 'Review', icon: Award, color: '#81b64c' },
          { id: 'games', label: 'Games', icon: Gamepad2, color: '#e8e6e3', badge: account?.newCount || 0 },
          { id: 'puzzles', label: 'Puzzles', icon: Puzzle, color: '#9dd463', badge: duePuzzlesCount },
          { id: 'stats', label: 'Stats', icon: BarChart3, color: '#5c8bb0' },
          { id: 'daily', label: 'Daily', icon: Sun, color: '#f7c631' },
        ].map((item) => {
          const isActive = activeNav === item.id;
          return (
            <button
              key={item.id}
              onClick={() => selectNav(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors ${
                isActive ? 'text-white' : 'text-[#8d8a84]'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 left-3 right-3 h-[2px] rounded-b bg-[#81b64c]" />
              )}
              <item.icon size={19} style={{ color: isActive ? item.color : undefined }} />
              <span className="text-[10px] font-bold leading-none">{item.label}</span>
              {item.badge > 0 && (
                <span className="absolute top-1.5 right-[22%] min-w-[15px] h-3.5 px-1 rounded-full bg-[#81b64c] text-white text-[8px] font-extrabold flex items-center justify-center">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onAnalyze={startAnalysis}
        depth={reviewDepth}
        onChangeDepth={setReviewDepth}
      />

      <ConnectAccountModal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        account={account}
        onConnected={(data) => {
          setAccount(data);
          prevNewCountRef.current = data.newCount || 0;
          prevLastSyncedRef.current = data.lastSyncedAt;
          loadMyGames(false);
          setActiveTab('mygames');
          setToast({
            message: `Connected ${data.username} — ${data.totalCount} games synced!`,
          });
        }}
        onUpdated={(data) => {
          setAccount(data);
          setToast({ message: 'Auto-sync settings saved.' });
        }}
        onDisconnected={(data) => {
          setAccount(data);
          setMyGames([]);
          prevNewCountRef.current = 0;
          prevLastSyncedRef.current = null;
          setToast({ message: 'Disconnected Chess.com account.' });
        }}
      />

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        authUser={authUser}
        onAuthChange={(user) => {
          setAuthUser(user);
          setAnalysis(null);
          setMyGames([]);
          prevNewCountRef.current = 0;
          prevLastSyncedRef.current = null;
          setHistoryRefresh((n) => n + 1);
          refreshAccount(false);
          setToast({
            message: user
              ? `Signed in as ${user.displayName} — your data is synced!`
              : 'Signed out (local guest mode active).',
          });
        }}
      />

      <GameOverModal
        open={gameOverOpen}
        termination={termination}
        analysis={analysis}
        mistakeCount={mistakePlies.length}
        onClose={() => setGameOverOpen(false)}
        onOpenSummary={() => setActiveTab('review')}
        onRetryMistakes={() => {
          if (mistakePlies.length) startRetryAt(mistakePlies[0], mistakePlies);
        }}
      />

      {/* Live Sync Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-lg bg-[#21201d] border border-[#81b64c]/60 shadow-2xl text-xs text-white animate-fade-in-up">
          <span className="w-2 h-2 rounded-full bg-[#81b64c] shrink-0" />
          <span>{toast.message}</span>
          {toast.actionLabel && (
            <button
              onClick={toast.onAction}
              className="font-bold text-[#9dd463] hover:underline"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
