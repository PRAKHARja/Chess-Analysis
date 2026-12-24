import React, { useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { BOARD_THEMES, pieceKey, START_FEN } from '../utils';
import ClassificationBadge from './ClassificationBadge';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function sqToCoords(sq, flipped) {
  const fileIdx = FILES.indexOf(sq[0]);
  const rankIdx = RANKS.indexOf(sq[1]);
  const col = flipped ? 7 - fileIdx : fileIdx;
  const row = flipped ? 7 - rankIdx : rankIdx;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

function buildArrowPath(from, to, flipped) {
  const a = sqToCoords(from, flipped);
  const b = sqToCoords(to, flipped);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return null;
  const ux = dx / dist;
  const uy = dy / dist;
  const startOffset = 20;
  const headLen = 30;
  const headHalf = 19;
  const bodyHalf = 8.5;

  const sx = a.x + ux * startOffset;
  const sy = a.y + uy * startOffset;
  const ex = b.x - ux * 12;
  const ey = b.y - uy * 12;
  const bx = ex - ux * headLen;
  const by = ey - uy * headLen;
  const px = -uy;
  const py = ux;

  return `M ${(sx + px * bodyHalf).toFixed(1)} ${(sy + py * bodyHalf).toFixed(1)}
          L ${(bx + px * bodyHalf).toFixed(1)} ${(by + py * bodyHalf).toFixed(1)}
          L ${(bx + px * headHalf).toFixed(1)} ${(by + py * headHalf).toFixed(1)}
          L ${ex.toFixed(1)} ${ey.toFixed(1)}
          L ${(bx - px * headHalf).toFixed(1)} ${(by - py * headHalf).toFixed(1)}
          L ${(bx - px * bodyHalf).toFixed(1)} ${(by - py * bodyHalf).toFixed(1)}
          L ${(sx - px * bodyHalf).toFixed(1)} ${(sy - py * bodyHalf).toFixed(1)} Z`;
}

export default function ChessBoard({
  fen = START_FEN,
  flipped = false,
  themeKey = 'green',
  lastMove = null, // { from, to }
  classificationBadge = null, // { square, type }
  engineArrows = [], // [{ from, to, color, opacity }]
  hintSquare = null,
  interactive = true,
  onMove = null, // (from, to, promotion) => bool
  showCoords = true,
}) {
  const theme = BOARD_THEMES[themeKey] || BOARD_THEMES.green;
  const boardRef = useRef(null);

  const [selectedSq, setSelectedSq] = useState(null);
  const [dragState, setDragState] = useState(null); // { from, pieceKey, x, y }
  const [pendingPromo, setPendingPromo] = useState(null); // { from, to, color }
  const [userArrows, setUserArrows] = useState([]); // [{ from, to }]
  const [userHighlights, setUserHighlights] = useState([]); // [sq]
  const rightDragStart = useRef(null);

  const chess = useMemo(() => {
    try {
      return new Chess(fen || START_FEN);
    } catch {
      return new Chess(START_FEN);
    }
  }, [fen]);

  const boardMatrix = useMemo(() => chess.board(), [chess]);

  const checkSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = boardMatrix[r][c];
        if (p && p.type === 'k' && p.color === turn) {
          return `${FILES[c]}${RANKS[r]}`;
        }
      }
    }
    return null;
  }, [chess, boardMatrix]);

  const legalMovesForSelected = useMemo(() => {
    if (!selectedSq || !interactive) return [];
    try {
      return chess.moves({ square: selectedSq, verbose: true });
    } catch {
      return [];
    }
  }, [chess, selectedSq, interactive]);

  const legalTargets = useMemo(() => {
    const map = new Map();
    legalMovesForSelected.forEach((m) => {
      map.set(m.to, m);
    });
    return map;
  }, [legalMovesForSelected]);

  const clearUserAnnotations = () => {
    if (userArrows.length) setUserArrows([]);
    if (userHighlights.length) setUserHighlights([]);
  };

  const getSquareFromPoint = (clientX, clientY) => {
    if (!boardRef.current) return null;
    const rect = boardRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
    const col = Math.floor((x / rect.width) * 8);
    const row = Math.floor((y / rect.height) * 8);
    const file = flipped ? FILES[7 - col] : FILES[col];
    const rank = flipped ? RANKS[7 - row] : RANKS[row];
    return `${file}${rank}`;
  };

  const attemptMove = (from, to) => {
    if (!onMove || !interactive) return false;
    const moves = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (!moves.length) return false;
    if (moves.some((m) => m.promotion)) {
      const piece = chess.get(from);
      setPendingPromo({ from, to, color: piece?.color || 'w' });
      setSelectedSq(null);
      return true;
    }
    const ok = onMove(from, to, undefined);
    setSelectedSq(null);
    return ok;
  };

  const handlePointerDown = (e, sq, piece) => {
    if (e.button === 2) {
      rightDragStart.current = sq;
      return;
    }
    if (e.button !== 0) return;
    clearUserAnnotations();
    if (!interactive) return;

    // If clicking a legal target of already-selected piece
    if (selectedSq && legalTargets.has(sq)) {
      attemptMove(selectedSq, sq);
      return;
    }

    if (piece && piece.color === chess.turn()) {
      setSelectedSq(sq);
      const rect = boardRef.current.getBoundingClientRect();
      setDragState({
        from: sq,
        piece: pieceKey(piece),
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });

      const onWindowMove = (ev) => {
        if (!boardRef.current) return;
        const r = boardRef.current.getBoundingClientRect();
        setDragState((prev) =>
          prev ? { ...prev, x: ev.clientX - r.left, y: ev.clientY - r.top } : null
        );
      };

      const onWindowUp = (ev) => {
        window.removeEventListener('pointermove', onWindowMove);
        window.removeEventListener('pointerup', onWindowUp);
        const dropSq = getSquareFromPoint(ev.clientX, ev.clientY);
        setDragState(null);
        if (dropSq && dropSq !== sq) {
          attemptMove(sq, dropSq);
        }
      };

      window.addEventListener('pointermove', onWindowMove);
      window.addEventListener('pointerup', onWindowUp);
    } else {
      setSelectedSq(null);
    }
  };

  const handlePointerUpRight = (e, sq) => {
    if (e.button !== 2) return;
    const start = rightDragStart.current;
    rightDragStart.current = null;
    if (!start) return;
    if (start === sq) {
      setUserHighlights((prev) =>
        prev.includes(sq) ? prev.filter((s) => s !== sq) : [...prev, sq]
      );
    } else {
      setUserArrows((prev) => {
        const exists = prev.some((a) => a.from === start && a.to === sq);
        return exists
          ? prev.filter((a) => !(a.from === start && a.to === sq))
          : [...prev, { from: start, to: sq, color: '#f7a42c', opacity: 0.85 }];
      });
    }
  };

  const displayedRanks = flipped ? [...RANKS].reverse() : RANKS;
  const displayedFiles = flipped ? [...FILES].reverse() : FILES;

  const allArrows = [
    ...engineArrows.filter((a) => a && a.from && a.to),
    ...userArrows,
  ];

  return (
    <div
      ref={boardRef}
      onContextMenu={(e) => e.preventDefault()}
      className="relative aspect-square w-full select-none rounded-[4px] overflow-hidden shadow-2xl border border-[#1d1c19]"
    >
      {/* 8x8 Grid */}
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayedRanks.map((rank, rIdx) =>
          displayedFiles.map((file, cIdx) => {
            const sq = `${file}${rank}`;
            const boardRow = RANKS.indexOf(rank);
            const boardCol = FILES.indexOf(file);
            const piece = boardMatrix[boardRow]?.[boardCol] || null;
            const isLight = (boardRow + boardCol) % 2 === 0;
            const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq);
            const isSelected = selectedSq === sq;
            const isUserHighlight = userHighlights.includes(sq);
            const isHint = hintSquare === sq;
            const isInCheck = checkSquare === sq;
            const targetMove = legalTargets.get(sq);
            const isBeingDragged = dragState && dragState.from === sq;
            const showBadge = classificationBadge && classificationBadge.square === sq;

            let overlayBg = null;
            if (isSelected) overlayBg = theme.select;
            else if (isLast) overlayBg = theme.highlight;
            if (isUserHighlight) overlayBg = 'rgba(235, 97, 80, 0.58)';

            const coordColor = isLight ? theme.dark : theme.light;

            return (
              <div
                key={sq}
                onPointerDown={(e) => handlePointerDown(e, sq, piece)}
                onPointerUp={(e) => handlePointerUpRight(e, sq)}
                style={{ backgroundColor: isLight ? theme.light : theme.dark }}
                className="relative flex items-center justify-center cursor-pointer"
              >
                {overlayBg && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: overlayBg }}
                  />
                )}
                {isInCheck && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(255,40,40,0.92) 0%, rgba(200,0,0,0.45) 55%, rgba(200,0,0,0) 80%)',
                    }}
                  />
                )}
                {isHint && (
                  <div className="absolute inset-1 rounded-full ring-4 ring-[#81b64c] animate-pulse pointer-events-none z-10" />
                )}

                {/* Coordinates inside border squares */}
                {showCoords && cIdx === 0 && (
                  <span
                    style={{ color: coordColor }}
                    className="absolute top-[2px] left-[3px] text-[10px] sm:text-[11px] font-bold leading-none pointer-events-none"
                  >
                    {rank}
                  </span>
                )}
                {showCoords && rIdx === 7 && (
                  <span
                    style={{ color: coordColor }}
                    className="absolute bottom-[2px] right-[3px] text-[10px] sm:text-[11px] font-bold leading-none pointer-events-none"
                  >
                    {file}
                  </span>
                )}

                {/* Legal Move Indicators */}
                {targetMove && !piece && (
                  <div className="w-[30%] h-[30%] rounded-full bg-black/20 pointer-events-none z-10" />
                )}
                {targetMove && piece && (
                  <div className="absolute inset-[5%] rounded-full border-[5px] border-black/20 pointer-events-none z-10" />
                )}

                {/* Piece SVG */}
                {piece && !isBeingDragged && (
                  <img
                    src={`/pieces/${pieceKey(piece)}.svg`}
                    alt={pieceKey(piece)}
                    draggable={false}
                    className="chess-piece-img w-[88%] h-[88%] relative z-10"
                  />
                )}

                {showBadge && classificationBadge.type === 'brilliant' && (
                  <div className="absolute inset-0 pointer-events-none z-10 brilliant-square-glow" />
                )}

                {/* Classification badge on destination square */}
                {showBadge && (
                  <div className="absolute -top-[4%] -right-[4%] z-30 pointer-events-none animate-badge-pop">
                    <ClassificationBadge
                      type={classificationBadge.type}
                      size="md"
                      showTooltip
                    />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* SVG Arrows overlay */}
      {allArrows.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="absolute inset-0 w-full h-full pointer-events-none z-20"
        >
          {allArrows.map((a, idx) => {
            const d = buildArrowPath(a.from, a.to, flipped);
            if (!d) return null;
            return (
              <path
                key={`${a.from}-${a.to}-${idx}`}
                d={d}
                fill={a.color || '#81b64c'}
                opacity={a.opacity ?? 0.85}
              />
            );
          })}
        </svg>
      )}

      {/* Floating dragged piece */}
      {dragState && (
        <img
          src={`/pieces/${dragState.piece}.svg`}
          alt=""
          draggable={false}
          style={{
            left: dragState.x,
            top: dragState.y,
            width: '13%',
            height: '13%',
            transform: 'translate(-50%, -50%)',
          }}
          className="chess-piece-img absolute pointer-events-none z-40"
        />
      )}

      {/* Promotion Picker Modal */}
      {pendingPromo && (
        <div
          className="absolute inset-0 bg-black/55 z-50 flex items-center justify-center"
          onClick={() => setPendingPromo(null)}
        >
          <div
            className="bg-[#262421] border border-[#4a4742] rounded-xl p-3 flex gap-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {['q', 'r', 'b', 'n'].map((pt) => (
              <button
                key={pt}
                onClick={() => {
                  onMove?.(pendingPromo.from, pendingPromo.to, pt);
                  setPendingPromo(null);
                }}
                className="w-14 h-14 rounded-lg bg-[#383531] hover:bg-[#81b64c] transition-colors flex items-center justify-center p-1.5"
              >
                <img
                  src={`/pieces/${pendingPromo.color}${pt.toUpperCase()}.svg`}
                  alt={pt}
                  className="w-full h-full chess-piece-img"
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
