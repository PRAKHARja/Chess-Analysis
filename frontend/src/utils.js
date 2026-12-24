import { Chess } from 'chess.js';

export const BOARD_THEMES = {
  green: { name: 'Classic Green', light: '#eeeed2', dark: '#769656', highlight: 'rgba(245, 246, 130, 0.52)', select: 'rgba(245, 246, 130, 0.68)' },
  wood: { name: 'Walnut', light: '#f0d9b5', dark: '#b58863', highlight: 'rgba(247, 210, 92, 0.48)', select: 'rgba(247, 210, 92, 0.68)' },
  blue: { name: 'Tournament Blue', light: '#eae9d2', dark: '#4b7399', highlight: 'rgba(155, 200, 245, 0.50)', select: 'rgba(155, 200, 245, 0.72)' },
  slate: { name: 'Slate', light: '#d8dee9', dark: '#5e6b7c', highlight: 'rgba(163, 190, 140, 0.55)', select: 'rgba(163, 190, 140, 0.75)' },
};

export const CLASSIFICATION_META = {
  brilliant: { label: 'Brilliant', symbol: '!!', color: '#1baca6', order: 0 },
  great: { label: 'Great', symbol: '!', color: '#5c8bb0', order: 1 },
  best: { label: 'Best', symbol: '★', color: '#81b64c', order: 2 },
  excellent: { label: 'Excellent', symbol: '✓', color: '#96bc4b', order: 3 },
  good: { label: 'Good', symbol: '✓', color: '#96af8b', order: 4 },
  book: { label: 'Book', symbol: 'B', color: '#d5a47d', order: 5 },
  forced: { label: 'Forced', symbol: '→', color: '#96af8b', order: 6 },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', color: '#f7c631', order: 7 },
  mistake: { label: 'Mistake', symbol: '?', color: '#e58f2a', order: 8 },
  miss: { label: 'Miss', symbol: '×', color: '#ee6b5b', order: 9 },
  blunder: { label: 'Blunder', symbol: '??', color: '#ca3431', order: 10 },
};

export const SAMPLE_GAMES = [
  {
    id: 'opera-game',
    title: 'The Opera Game (1858)',
    subtitle: 'Paul Morphy vs Duke of Brunswick — Classic attack & queen sacrifice',
    pgn: `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[WhiteElo "2650"]
[BlackElo "1800"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`,
  },
  {
    id: 'immortal-game',
    title: 'The Immortal Game (1851)',
    subtitle: 'Adolf Anderssen vs Lionel Kieseritzky — Double rook & queen sacrifice',
    pgn: `[Event "London"]
[Site "London ENG"]
[Date "1851.06.21"]
[White "Adolf Anderssen"]
[Black "Lionel Kieseritzky"]
[Result "1-0"]

1. e4 e5 2. f4 exf4 3. Bc4 Qh4+ 4. Kf1 b5 5. Bxb5 Nf6 6. Nf3 Qh6 7. d3 Nh5 8. Nh4 Qg5 9. Nf5 c6 10. g4 Nf6 11. Rg1 cxb5 12. h4 Qg6 13. h5 Qg5 14. Qf3 Ng8 15. Bxf4 Qf6 16. Nc3 Bc5 17. Nd5 Qxb2 18. Bd6 Bxg1 19. e5 Qxa1+ 20. Ke2 Na6 21. Nxg7+ Kd8 22. Qf6+ Nxf6 23. Be7# 1-0`,
  },
  {
    id: 'club-thriller',
    title: 'Club Tactical Rollercoaster',
    subtitle: 'Great sample for testing Blunders, Misses & Retry Mistakes',
    pgn: `[Event "Live Chess"]
[Site "Local Sample"]
[Date "2026.05.10"]
[White "Alex"]
[Black "Jordan"]
[Result "1-0"]
[WhiteElo "1350"]
[BlackElo "1320"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 Nxe4 8. O-O Bxc3 9. d5 Ne5 10. bxc3 Nxc4 11. Qd4 Ncd6 12. Qxg7 Qf6 13. Qxf6 Nxf6 14. Re1+ Kf8 15. Bh6+ Kg8 16. Re5 Nde4 17. Re1 d6 18. Re8+ Nxe8 19. Rxe4 Nf6 20. Re7 Bd7 21. Ng5 Be8 22. Rxc7 Nxd5 23. Rxb7 Nxc3 24. h4 a5 25. f4 d5 26. f5 d4 27. Ne6 d3 28. Nf4 d2 29. Nh5 d1=Q+ 30. Kh2 Qxh5 1-0`,
  },
];

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function pieceKey(piece) {
  if (!piece) return null;
  return `${piece.color}${piece.type.toUpperCase()}`;
}

export function getCapturedAndMaterial(fen) {
  const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const values = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const counts = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };
  const boardPart = (fen || START_FEN).split(' ')[0];
  for (const ch of boardPart) {
    const low = ch.toLowerCase();
    if (low in start) {
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      counts[color][low] += 1;
    }
  }
  const whiteCaptured = [];
  const blackCaptured = [];
  let whiteMat = 0;
  let blackMat = 0;
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    whiteMat += counts.w[t] * values[t];
    blackMat += counts.b[t] * values[t];
    const missingBlack = Math.max(0, start[t] - counts.b[t]);
    const missingWhite = Math.max(0, start[t] - counts.w[t]);
    for (let i = 0; i < missingBlack; i++) whiteCaptured.push(`b${t.toUpperCase()}`);
    for (let i = 0; i < missingWhite; i++) blackCaptured.push(`w${t.toUpperCase()}`);
  }
  return {
    whiteCaptured,
    blackCaptured,
    diff: whiteMat - blackMat,
  };
}

export function parseFenBoard(fen) {
  const chess = new Chess(fen || START_FEN);
  return chess.board();
}

export function evalToBarPercent(score) {
  if (!score) return 50;
  if (score.type === 'mate') {
    const m = score.mate;
    if (m === 0) return score.cp > 0 ? 100 : 0;
    return m > 0 ? 100 : 0;
  }
  const cp = Math.max(-1000, Math.min(1000, Number(score.cp || 0)));
  // Smooth sigmoid visually matching Chess.com eval bar
  const pct = 50 + 50 * (2 / (1 + Math.exp(-0.0038 * cp)) - 1);
  return Math.max(3, Math.min(97, pct));
}

export function formatEvalShort(score) {
  if (!score) return '0.0';
  if (score.type === 'mate') {
    if (score.mate === 0) return '#';
    return `M${Math.abs(score.mate)}`;
  }
  const val = Number(score.cp || 0) / 100;
  if (Math.abs(val) >= 10) return val > 0 ? `+${Math.round(val)}` : `${Math.round(val)}`;
  return `${val >= 0 ? '+' : ''}${val.toFixed(1)}`;
}

export function formatTimeControl(tc) {
  if (!tc) return '';
  const m = String(tc).match(/^(\d+)(?:\+(\d+))?$/);
  if (!m) return tc;
  const secs = Number(m[1]);
  const inc = m[2] ? Number(m[2]) : 0;
  if (secs >= 60 && secs % 60 === 0) {
    return `${secs / 60}${inc ? `+${inc}` : ' min'}`;
  }
  return `${secs}${inc ? `+${inc}` : 's'}`;
}

export function formatClock(clk) {
  if (!clk) return null;
  const parts = String(clk).split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = parts[1];
    const s = parts[2].split('.')[0];
    return h > 0 ? `${h}:${m}:${s}` : `${Number(m)}:${s.padStart(2, '0')}`;
  }
  return clk;
}

export function uciToFromTo(uci) {
  if (!uci || uci.length < 4) return null;
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length >= 5 ? uci[4] : undefined,
  };
}

export function pvToArrowMoves(fen, pvUci) {
  if (!pvUci || !pvUci.length) return [];
  const res = [];
  const chess = new Chess(fen);
  for (const uci of pvUci) {
    const parsed = uciToFromTo(uci);
    if (!parsed) break;
    try {
      const mv = chess.move(parsed);
      if (!mv) break;
      res.push({ ...mv, uci, fenAfter: chess.fen() });
    } catch {
      break;
    }
  }
  return res;
}

export function buildAnnotatedPgn(analysis) {
  if (!analysis?.moves?.length) return analysis?.pgn || '';
  const meta = analysis.meta || {};
  const nagMap = {
    brilliant: '$3',
    great: '$1',
    inaccuracy: '$6',
    mistake: '$2',
    miss: '$4',
    blunder: '$4',
  };
  const headers = [
    `[Event "${meta.event || 'ChessReview Game'}"]`,
    `[Site "${meta.site || 'ChessReview'}"]`,
    `[Date "${meta.date || '????.??.??'}"]`,
    `[White "${meta.white || 'White'}"]`,
    `[Black "${meta.black || 'Black'}"]`,
    `[Result "${meta.result || '*'}"]`,
  ];
  if (meta.whiteElo) headers.push(`[WhiteElo "${meta.whiteElo}"]`);
  if (meta.blackElo) headers.push(`[BlackElo "${meta.blackElo}"]`);
  if (analysis.opening?.eco) headers.push(`[ECO "${analysis.opening.eco}"]`);
  if (analysis.opening?.name) headers.push(`[Opening "${analysis.opening.name}"]`);

  const tokens = [];
  for (const mv of analysis.moves) {
    const prefix = mv.color === 'white' ? `${mv.moveNumber}. ` : '';
    const nag = nagMap[mv.classification] ? ` ${nagMap[mv.classification]}` : '';
    const evalStr = mv.evalAfter?.display ? `[%eval ${mv.evalAfter.display}]` : '';
    const clkStr = mv.clock ? ` [%clk ${mv.clock}]` : '';
    const why = mv.coach?.whyBest ? ` ${mv.coach.whyBest.replace(/[{}]/g, '')}` : '';
    const comment = ` { ${evalStr}${clkStr}${why} }`;
    tokens.push(`${prefix}${mv.san}${nag}${comment}`);
  }
  return `${headers.join('\n')}\n\n${tokens.join(' ')} ${meta.result || '*'}\n`;
}

export function formatSecondsShort(sec) {
  if (sec == null) return '—';
  if (sec < 60) return `${Number(sec).toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}

export function getGameTermination(analysis) {
  if (!analysis) return null;
  if (analysis.termination?.summary) return analysis.termination;
  const meta = analysis.meta || {};
  const raw = String(meta.termination || '').trim();
  const low = raw.toLowerCase();
  const result = meta.result || '*';
  const lastMove = analysis.moves?.[analysis.moves.length - 1];
  const winner = result === '1-0' ? 'white' : result === '0-1' ? 'black' : null;
  const winnerName = winner === 'white' ? meta.white || 'White' : winner === 'black' ? meta.black || 'Black' : null;

  let reason = 'unknown';
  let label = 'Game Over';
  if (lastMove?.isCheckmate || low.includes('checkmate')) {
    reason = 'checkmate';
    label = 'Checkmate';
  } else if (low.includes('resign')) {
    reason = 'resignation';
    label = 'Resignation';
  } else if (low.includes('abandon')) {
    reason = 'abandonment';
    label = 'Abandonment';
  } else if (low.includes('time') && low.includes('insufficient')) {
    reason = 'insufficient';
    label = 'Timeout vs Insufficient Material';
  } else if (low.includes('on time') || low.includes('timeout') || low.includes('time forfeit')) {
    reason = 'timeout';
    label = 'Timeout';
  } else if (low.includes('stalemate')) {
    reason = 'stalemate';
    label = 'Stalemate';
  } else if (low.includes('repetition')) {
    reason = 'repetition';
    label = 'Threefold Repetition';
  } else if (low.includes('insufficient')) {
    reason = 'insufficient';
    label = 'Insufficient Material';
  } else if (low.includes('50') || low.includes('fifty')) {
    reason = 'fifty_move';
    label = '50-Move Rule';
  } else if (low.includes('agree')) {
    reason = 'agreement';
    label = 'Agreement';
  } else if (result === '1/2-1/2') {
    reason = 'draw';
    label = 'Draw';
  }

  let summary = raw;
  if (!summary) {
    if (winnerName && reason !== 'unknown') {
      summary = reason === 'abandonment'
        ? `${winnerName} won — game abandoned`
        : reason === 'timeout'
        ? `${winnerName} won on time`
        : `${winnerName} won by ${label.toLowerCase()}`;
    } else if (winnerName) {
      summary = `${winnerName} won`;
    } else if (result === '1/2-1/2') {
      summary = reason === 'draw' ? 'Game drawn' : `Draw by ${label.toLowerCase()}`;
    } else {
      return null;
    }
  }
  return { reason, label, winner, winnerName, result, summary, raw };
}
