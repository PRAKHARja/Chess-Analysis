from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

import chess

from classifier import PIECE_VALUES, net_material

CENTER_SQUARES = {chess.D4, chess.E4, chess.D5, chess.E5}
EXTENDED_CENTER = {
    chess.C3, chess.D3, chess.E3, chess.F3,
    chess.C4, chess.D4, chess.E4, chess.F4,
    chess.C5, chess.D5, chess.E5, chess.F5,
    chess.C6, chess.D6, chess.E6, chess.F6,
}

PIECE_LABEL = {
    chess.PAWN: "pawn",
    chess.KNIGHT: "knight",
    chess.BISHOP: "bishop",
    chess.ROOK: "rook",
    chess.QUEEN: "queen",
    chess.KING: "king",
}


def _sq_name(sq: int) -> str:
    return chess.square_name(sq)


def _piece_desc(piece: chess.Piece, sq: int) -> str:
    return f"{PIECE_LABEL[piece.piece_type]} on {_sq_name(sq)}"


def _piece_attacks_value_targets(
    board: chess.Board, from_sq: int, color: chess.Color
) -> List[Tuple[int, chess.Piece]]:
    opp = not color
    targets: List[Tuple[int, chess.Piece]] = []
    attacker = board.piece_at(from_sq)
    if not attacker:
        return targets
    att_val = PIECE_VALUES[attacker.piece_type]
    for sq in board.attacks(from_sq):
        p = board.piece_at(sq)
        if not p or p.color != opp:
            continue
        p_val = PIECE_VALUES[p.piece_type]
        defended = bool(board.attackers(opp, sq))
        if p.piece_type == chess.KING or p_val > att_val or (not defended and p_val >= 1):
            targets.append((sq, p))
    return targets


def _detect_fork(board_after: chess.Board, move: chess.Move, mover: chess.Color) -> Optional[str]:
    targets = _piece_attacks_value_targets(board_after, move.to_square, mover)
    valuable = [t for t in targets if t[1].piece_type != chess.PAWN or not board_after.attackers(not mover, t[0])]
    if len(valuable) >= 2:
        # Sort King first, then highest value
        valuable.sort(key=lambda x: (1 if x[1].piece_type == chess.KING else 0, PIECE_VALUES[x[1].piece_type]), reverse=True)
        t1 = _piece_desc(valuable[0][1], valuable[0][0])
        t2 = _piece_desc(valuable[1][1], valuable[1][0])
        mover_p = board_after.piece_at(move.to_square)
        m_name = PIECE_LABEL[mover_p.piece_type] if mover_p else "piece"
        return f"Creates a fork with the {m_name}, attacking both the {t1} and the {t2}."
    return None


def _detect_pin_or_skewer(board_after: chess.Board, move: chess.Move, mover: chess.Color) -> Tuple[Optional[str], Optional[str]]:
    opp = not mover
    piece = board_after.piece_at(move.to_square)
    if not piece or piece.piece_type not in (chess.BISHOP, chess.ROOK, chess.QUEEN):
        return None, None

    directions = []
    if piece.piece_type in (chess.BISHOP, chess.QUEEN):
        directions += [(1, 1), (1, -1), (-1, 1), (-1, -1)]
    if piece.piece_type in (chess.ROOK, chess.QUEEN):
        directions += [(1, 0), (-1, 0), (0, 1), (0, -1)]

    mf = chess.square_file(move.to_square)
    mr = chess.square_rank(move.to_square)
    for df, dr in directions:
        first: Optional[Tuple[int, chess.Piece]] = None
        f, r = mf + df, mr + dr
        while 0 <= f <= 7 and 0 <= r <= 7:
            sq = chess.square(f, r)
            p = board_after.piece_at(sq)
            if p:
                if first is None:
                    if p.color != opp:
                        break
                    first = (sq, p)
                else:
                    if p.color == opp:
                        v1 = 100 if first[1].piece_type == chess.KING else PIECE_VALUES[first[1].piece_type]
                        v2 = 100 if p.piece_type == chess.KING else PIECE_VALUES[p.piece_type]
                        if v2 > v1 and v1 >= 1 and v2 >= 5:
                            if p.piece_type == chess.KING:
                                return (
                                    f"Pins the {_piece_desc(first[1], first[0])} to the king, restricting its movement.",
                                    None,
                                )
                            if v2 >= 9 or (v2 == 5 and v1 <= 3):
                                return (
                                    f"Pins the {_piece_desc(first[1], first[0])} against the more valuable {_piece_desc(p, sq)}.",
                                    None,
                                )
                        elif v1 > v2 and v1 >= 5 and v2 >= 3:
                            return (
                                None,
                                f"Skewers the {_piece_desc(first[1], first[0])}, exposing the {_piece_desc(p, sq)} behind it.",
                            )
                    break
            f += df
            r += dr
    return None, None


def _detect_discovered_attack(
    board_before: chess.Board, board_after: chess.Board, move: chess.Move, mover: chess.Color
) -> Optional[str]:
    opp = not mover
    # If the move itself gave check from a DIFFERENT piece than the moved piece -> discovered check
    if board_after.is_check():
        checkers = board_after.checkers()
        for c_sq in checkers:
            if c_sq != move.to_square:
                p = board_after.piece_at(c_sq)
                if p:
                    return f"Unleashes a discovered check from the {_piece_desc(p, c_sq)}!"

    # Check if a sliding piece of mover now attacks a valuable undefended/higher piece it didn't before
    for sq in chess.SQUARES:
        if sq == move.to_square:
            continue
        p = board_after.piece_at(sq)
        if not p or p.color != mover or p.piece_type not in (chess.BISHOP, chess.ROOK, chess.QUEEN):
            continue
        new_attacks = board_after.attacks(sq) - board_before.attacks(sq)
        for t_sq in new_attacks:
            tp = board_after.piece_at(t_sq)
            if not tp or tp.color != opp:
                continue
            if tp.piece_type in (chess.QUEEN, chess.ROOK) and (
                PIECE_VALUES[tp.piece_type] > PIECE_VALUES[p.piece_type]
                or not board_after.attackers(opp, t_sq)
            ):
                return f"Opens a discovered attack from the {_piece_desc(p, sq)} onto the {_piece_desc(tp, t_sq)}."
    return None


def _find_hanging_pieces(board: chess.Board, color: chess.Color) -> List[Tuple[int, chess.Piece]]:
    opp = not color
    hanging: List[Tuple[int, chess.Piece]] = []
    for sq in chess.SQUARES:
        p = board.piece_at(sq)
        if not p or p.color != color or p.piece_type == chess.KING:
            continue
        attackers = board.attackers(opp, sq)
        if not attackers:
            continue
        defenders = board.attackers(color, sq)
        p_val = PIECE_VALUES[p.piece_type]
        cheapest_att = min(
            PIECE_VALUES[board.piece_at(a).piece_type]
            for a in attackers
            if board.piece_at(a) is not None
        )
        if (not defenders and p_val >= 3) or (cheapest_att < p_val and p_val >= 3):
            hanging.append((sq, p))
    hanging.sort(key=lambda x: PIECE_VALUES[x[1].piece_type], reverse=True)
    return hanging


def _simulate_pv_material(board: chess.Board, pv_uci: List[str], mover: chess.Color, plies: int = 5) -> Tuple[int, List[str]]:
    sim = board.copy(stack=False)
    start_mat = net_material(sim, mover)
    captured_names: List[str] = []
    sans: List[str] = []
    for uci in pv_uci[:plies]:
        try:
            mv = chess.Move.from_uci(uci)
        except ValueError:
            break
        if mv not in sim.legal_moves:
            break
        if sim.is_capture(mv):
            cap = sim.piece_at(mv.to_square)
            if cap:
                captured_names.append(PIECE_LABEL[cap.piece_type])
            elif sim.is_en_passant(mv):
                captured_names.append("pawn")
        sans.append(sim.san(mv))
        sim.push(mv)
    delta = net_material(sim, mover) - start_mat
    return delta, sans


def _positional_reasons(
    board_before: chess.Board,
    board_after: chess.Board,
    move: chess.Move,
    mover: chess.Color,
    ply: int,
) -> Tuple[List[str], List[str]]:
    reasons: List[str] = []
    tags: List[str] = []
    piece = board_before.piece_at(move.from_square)
    if not piece:
        return reasons, tags

    # Castling
    if board_before.is_castling(move):
        side = "kingside" if chess.square_file(move.to_square) == 6 else "queenside"
        reasons.append(f"Castles {side}, tucking the king away safely and activating the rook.")
        tags.append("King Safety")
        return reasons, tags

    # Promotion
    if move.promotion:
        promo_name = PIECE_LABEL.get(move.promotion, "queen")
        reasons.append(f"Promotes the pawn to a {promo_name}, gaining decisive material.")
        tags.append("Promotion")

    # Center control
    if piece.piece_type == chess.PAWN and move.to_square in CENTER_SQUARES and ply <= 16:
        reasons.append(f"Stakes a strong claim in the center on {_sq_name(move.to_square)}.")
        tags.append("Center Control")
    elif piece.piece_type in (chess.KNIGHT, chess.BISHOP) and move.to_square in EXTENDED_CENTER:
        from_rank = chess.square_rank(move.from_square)
        home_rank = 0 if mover == chess.WHITE else 7
        if from_rank == home_rank and ply <= 20:
            reasons.append(f"Develops the {PIECE_LABEL[piece.piece_type]} actively toward the center.")
            tags.append("Development")

    # Rook to open / semi-open file
    if piece.piece_type == chess.ROOK:
        f = chess.square_file(move.to_square)
        my_pawns = [sq for sq in board_after.pieces(chess.PAWN, mover) if chess.square_file(sq) == f]
        opp_pawns = [sq for sq in board_after.pieces(chess.PAWN, not mover) if chess.square_file(sq) == f]
        file_char = "abcdefgh"[f]
        if not my_pawns and not opp_pawns:
            reasons.append(f"Places the rook on the open {file_char}-file to control key squares.")
            tags.append("Open File")
        elif not my_pawns:
            reasons.append(f"Activates the rook on the semi-open {file_char}-file, pressuring enemy pawns.")
            tags.append("File Pressure")

    # Passed pawn creation / push
    if piece.piece_type == chess.PAWN:
        f = chess.square_file(move.to_square)
        r = chess.square_rank(move.to_square)
        opp_blocking = False
        for opp_sq in board_after.pieces(chess.PAWN, not mover):
            of, orank = chess.square_file(opp_sq), chess.square_rank(opp_sq)
            if abs(of - f) <= 1:
                if (mover == chess.WHITE and orank > r) or (mover == chess.BLACK and orank < r):
                    opp_blocking = True
                    break
        if not opp_blocking and ((mover == chess.WHITE and r >= 4) or (mover == chess.BLACK and r <= 3)):
            reasons.append(f"Advances a dangerous passed pawn on {_sq_name(move.to_square)}.")
            tags.append("Passed Pawn")

    # Activity / mobility change
    try:
        mob_before = len(list(board_before.attacks(move.from_square)))
        mob_after = len(list(board_after.attacks(move.to_square)))
        if piece.piece_type in (chess.KNIGHT, chess.BISHOP, chess.QUEEN) and mob_after - mob_before >= 4 and ply > 10:
            reasons.append(f"Improves the {PIECE_LABEL[piece.piece_type]}'s activity and scope across the board.")
            if "Activity" not in tags:
                tags.append("Activity")
    except Exception:
        pass

    return reasons, tags


def explain_move(
    board_before: chess.Board,
    move: chess.Move,
    san: str,
    best_move_uci: Optional[str],
    best_move_san: Optional[str],
    classification: str,
    score_before: Dict[str, Any],
    score_after: Dict[str, Any],
    best_pv_uci: List[str],
    after_pv_uci: List[str],
    win_loss: float,
    is_sacrifice: bool,
    sacrificed_piece: Optional[str],
    ply: int,
    opening_name: str,
    threat_san: Optional[str] = None,
    sacrifice_type: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Generate rich Chess.com Coach-style commentary explaining:
    1) What happened with the played move.
    2) WHY the best move is best (or better than the played move).
    """
    mover = board_before.turn
    mover_is_white = mover == chess.WHITE
    side_name = "White" if mover_is_white else "Black"
    opp_name = "Black" if mover_is_white else "White"

    board_after = board_before.copy(stack=False)
    board_after.push(move)
    is_best_played = best_move_uci is not None and move.uci() == best_move_uci

    reasons: List[str] = []
    tags: List[str] = []

    # --- Analyze tactical motifs of the PLAYED move ---
    played_fork = _detect_fork(board_after, move, mover)
    played_pin, played_skewer = _detect_pin_or_skewer(board_after, move, mover)
    played_disc = _detect_discovered_attack(board_before, board_after, move, mover)
    played_pos_reasons, played_pos_tags = _positional_reasons(board_before, board_after, move, mover, ply)

    # Check if played move hangs a piece
    hanging_before = {sq for sq, _ in _find_hanging_pieces(board_before, mover)}
    hanging_after_list = _find_hanging_pieces(board_after, mover)
    newly_hanging = [(sq, p) for sq, p in hanging_after_list if sq not in hanging_before or sq == move.to_square]

    # Mate info
    mate_delivered = board_after.is_checkmate()
    mate_allowed = (
        score_after["type"] == "mate"
        and score_after["mate"] is not None
        and ((mover_is_white and score_after["mate"] < 0) or (not mover_is_white and score_after["mate"] > 0))
    )
    mate_missed = (
        score_before["type"] == "mate"
        and score_before["mate"] is not None
        and ((mover_is_white and score_before["mate"] > 0) or (not mover_is_white and score_before["mate"] < 0))
    )

    # Refutation simulation (what opponent plays after the played move)
    ref_mat_delta, ref_sans = _simulate_pv_material(board_after, after_pv_uci, not mover, plies=4)

    # --- Analyze the BEST move (if different from played) ---
    best_reasons: List[str] = []
    best_tags: List[str] = []
    best_mat_delta = 0
    best_pv_sans: List[str] = []
    if best_move_uci:
        try:
            bm = chess.Move.from_uci(best_move_uci)
            if bm in board_before.legal_moves:
                board_best = board_before.copy(stack=False)
                board_best.push(bm)
                best_mat_delta, best_pv_sans = _simulate_pv_material(board_before, best_pv_uci, mover, plies=5)

                b_fork = _detect_fork(board_best, bm, mover)
                b_pin, b_skewer = _detect_pin_or_skewer(board_best, bm, mover)
                b_disc = _detect_discovered_attack(board_before, board_best, bm, mover)
                b_pos, b_pos_tags = _positional_reasons(board_before, board_best, bm, mover, ply)

                if board_best.is_checkmate():
                    best_reasons.append(f"{best_move_san} delivers immediate checkmate!")
                    best_tags.append("Checkmate")
                elif b_disc:
                    best_reasons.append(b_disc)
                    best_tags.append("Discovered Attack")
                if b_fork:
                    best_reasons.append(b_fork)
                    best_tags.append("Fork")
                if b_pin:
                    best_reasons.append(b_pin)
                    best_tags.append("Pin")
                if b_skewer:
                    best_reasons.append(b_skewer)
                    best_tags.append("Skewer")

                if board_before.is_capture(bm):
                    cap = board_before.piece_at(bm.to_square)
                    if cap:
                        cap_val = PIECE_VALUES[cap.piece_type]
                        moved_p = board_before.piece_at(bm.from_square)
                        if best_mat_delta >= 2:
                            best_reasons.append(
                                f"Captures the {PIECE_LABEL[cap.piece_type]} on {_sq_name(bm.to_square)} and wins clear material."
                            )
                            best_tags.append("Wins Material")
                        elif moved_p and cap_val > PIECE_VALUES[moved_p.piece_type]:
                            best_reasons.append(
                                f"Trades up by winning the {_piece_desc(cap, bm.to_square)} for a lower-value piece."
                            )
                            best_tags.append("Wins Material")

                # Check if best move saves a hanging piece
                best_hanging_after = {sq for sq, _ in _find_hanging_pieces(board_best, mover)}
                saved = [
                    (sq, p) for sq, p in _find_hanging_pieces(board_before, mover)
                    if sq not in best_hanging_after
                ]
                if saved and not is_best_played:
                    sq_s, p_s = saved[0]
                    best_reasons.append(
                        f"Protects or moves the vulnerable {_piece_desc(p_s, sq_s)} out of danger."
                    )
                    best_tags.append("Saves Piece")

                # Check if best move gives check to seize tempo
                if board_best.is_check() and not board_best.is_checkmate():
                    best_reasons.append(f"Forces the {opp_name} king to respond to check, seizing the initiative.")
                    if "Check" not in best_tags:
                        best_tags.append("Check")

                # Add positional reasons
                for r in b_pos[:2]:
                    if r not in best_reasons:
                        best_reasons.append(r)
                for t in b_pos_tags[:2]:
                    if t not in best_tags:
                        best_tags.append(t)

                # If best line wins material in PV
                if best_mat_delta >= 2 and not any("material" in r.lower() for r in best_reasons):
                    line_preview = " ".join(best_pv_sans[:4])
                    best_reasons.append(
                        f"Leads to a forcing tactical sequence ({line_preview}) winning ~{best_mat_delta} pawns of material."
                    )
                    best_tags.append("Tactic")
        except ValueError:
            pass

    # --- Build Coach Headline, Summary, and "Why Best" ---
    eval_after_disp = score_after["display"]
    eval_before_disp = score_before["display"]

    if mate_delivered:
        clean_san = san.rstrip("#")
        headline = f"{clean_san}# — Checkmate!"
        summary = f"Game over! {side_name} delivers checkmate."
        reasons.append("The enemy king has no legal escapes and no piece can block or capture the checking piece.")
        tags = ["Checkmate"]
        why_best = f"{clean_san}# ends the game immediately with checkmate."
    elif classification == "book":
        headline = f"{san} is a book move"
        summary = f"Standard theory in the {opening_name}." if opening_name else "A well-known opening move."
        reasons.extend(played_pos_reasons[:2])
        if not reasons:
            reasons.append("Follows established grandmaster opening theory, maintaining a balanced position.")
        tags = ["Book"] + played_pos_tags[:2]
        why_best = (
            f"{san} stays in main-line opening theory for the {opening_name}, keeping piece coordination and development smooth."
            if opening_name
            else f"{san} follows proven opening principles."
        )
    elif classification == "forced":
        headline = f"{san} is forced"
        summary = f"That was {side_name}'s only legal move."
        reasons.append("Every other move was illegal due to check or lack of mobility.")
        tags = ["Forced"]
        why_best = f"{san} was the only legal move available on the board."
    elif classification == "brilliant":
        sac_txt = sacrificed_piece or "a piece"
        sac_labels = {
            "mate_sacrifice": ("Mate Sacrifice", f"Incredible! {side_name} sacrifices the {sac_txt} to force checkmate!"),
            "queen_sacrifice": ("Queen Sacrifice", f"Stunning! {side_name} sacrifices the queen for a crushing attack!"),
            "greek_gift": ("King Attack Sacrifice", f"Classic Greek Gift! {side_name} sacrifices the {sac_txt} to rip open the enemy king!"),
            "exchange_sacrifice": ("Exchange Sacrifice", f"Bravely sacrifices the exchange ({sac_txt} for a minor piece) for overwhelming compensation!"),
            "deflection": ("Deflection Sacrifice", f"Tactical gem! {side_name} offers the {sac_txt} to deflect the opponent's defender!"),
        }
        sac_tag, sac_summary = sac_labels.get(
            sacrifice_type or "",
            ("Sacrifice", f"What a find! {side_name} sacrifices the {sac_txt} for a winning attack or huge compensation."),
        )
        headline = f"{san}!! — Brilliant move!"
        summary = sac_summary
        tags.append("Brilliant")
        tags.append(sac_tag)
        if played_fork:
            reasons.append(played_fork)
            tags.append("Fork")
        if played_disc:
            reasons.append(played_disc)
            tags.append("Discovered Attack")
        if played_pin:
            reasons.append(played_pin)
            tags.append("Pin")
        if played_skewer:
            reasons.append(played_skewer)
            tags.append("Skewer")
        if sacrifice_type == "mate_sacrifice" and score_after.get("mate"):
            m_n = abs(score_after["mate"])
            reasons.append(f"If accepted, {side_name} forces checkmate in {m_n} move{'s' if m_n != 1 else ''}!")
        else:
            reasons.append(f"Although it offers up the {sac_txt}, Stockfish confirms {side_name} keeps a strong position ({eval_after_disp}).")
        pv_preview = " ".join(best_pv_sans[:5])
        why_best = (
            f"{san} sacrifices material to break open the position and seize a decisive initiative"
            + (f" — the engine follow-up is {pv_preview}." if pv_preview else ".")
        )
    elif classification == "great":
        headline = f"{san}! — Great move!"
        summary = f"Clutch! {san} was the only move that keeps {side_name} on top or saves the position."
        tags.append("Only Move")
        if played_fork:
            reasons.append(played_fork)
            tags.append("Fork")
        if played_disc:
            reasons.append(played_disc)
            tags.append("Discovered Attack")
        if played_pin:
            reasons.append(played_pin)
            tags.append("Pin")
        if played_skewer:
            reasons.append(played_skewer)
            tags.append("Skewer")
        reasons.extend(played_pos_reasons[:2])
        tags.extend(played_pos_tags[:2])
        if not reasons:
            reasons.append(f"Every alternative drops significant advantage compared to {san} ({eval_after_disp}).")
        why_best = (
            f"{san} is uniquely strong here — other moves let {opp_name} off the hook or worsen the evaluation drastically. "
            + (reasons[0] if reasons else "")
        )
    elif classification == "best":
        headline = f"{san} is the best move"
        summary = f"Spot on! {side_name} found Stockfish's top choice ({eval_after_disp})."
        if played_disc:
            reasons.append(played_disc)
            tags.append("Discovered Attack")
        if played_fork:
            reasons.append(played_fork)
            tags.append("Fork")
        if played_pin:
            reasons.append(played_pin)
            tags.append("Pin")
        if played_skewer:
            reasons.append(played_skewer)
            tags.append("Skewer")
        if not reasons:
            reasons.extend(best_reasons[:3] or played_pos_reasons[:2])
            tags.extend(best_tags[:2] or played_pos_tags[:2])
        mate_found = (
            score_after["type"] == "mate"
            and score_after["mate"] is not None
            and ((mover_is_white and score_after["mate"] > 0) or (not mover_is_white and score_after["mate"] < 0))
        )
        if mate_found:
            m_num = abs(score_after["mate"])
            reasons.insert(0, f"Forces checkmate in {m_num} move{'s' if m_num != 1 else ''}!")
            if "Checkmate" not in tags:
                tags.insert(0, "Forced Mate")
        if not reasons:
            reasons.append(f"Maintains maximum piece coordination and keeps the evaluation at {eval_after_disp}.")
        first_r = reasons[0]
        if first_r.startswith(("Creates ", "Pins ", "Skewers ", "Unleashes ", "Opens ", "Forces ", "Captures ", "Advances ", "Places ", "Activates ", "Improves ", "Castles ", "Stakes ", "Develops ", "Promotes ", "Maintains ", "Protects ", "Leads ", "Trades ")):
            why_best = f"{san} is the engine's #1 choice because it {first_r[0].lower()}{first_r[1:]}"
        else:
            why_best = f"{san} is the engine's #1 choice — {first_r}"
    elif classification in ("excellent", "good"):
        headline = f"{san} is {'an excellent' if classification == 'excellent' else 'a good'} move"
        if best_move_san and not is_best_played:
            summary = f"Solid move ({eval_after_disp}). {best_move_san} was slightly more precise."
        else:
            summary = f"Solid choice maintaining a strong position ({eval_after_disp})."
        reasons.extend(played_pos_reasons[:2])
        tags.extend(played_pos_tags[:2])
        if best_reasons and not is_best_played:
            why_best = f"{best_move_san} is slightly better than {san}: {best_reasons[0]}"
        elif best_move_san and not is_best_played:
            why_best = f"{san} keeps things close, though {best_move_san} fights slightly harder for initiative ({eval_before_disp} vs {eval_after_disp})."
        else:
            why_best = f"{san} improves the position while keeping risks low."
    else:
        # Inaccuracy / Mistake / Miss / Blunder
        if classification == "miss":
            headline = f"{san} is a miss"
            summary = (
                f"{side_name} missed a golden opportunity with {best_move_san}!"
                if best_move_san
                else f"{side_name} missed a strong tactic here."
            )
            tags.append("Missed Chance")
        elif classification == "blunder":
            headline = f"{san}?? is a blunder"
            summary = f"Ouch! {san} sharply swings the evaluation ({eval_before_disp} → {eval_after_disp})."
        elif classification == "mistake":
            headline = f"{san}? is a mistake"
            summary = f"This loses significant ground ({eval_before_disp} → {eval_after_disp})."
        else:
            headline = f"{san}?! is an inaccuracy"
            summary = f"Not the most accurate — {best_move_san} was better." if best_move_san else "A slight slip in accuracy."

        # Explain WHAT went wrong with the played move
        if mate_allowed:
            m = abs(score_after["mate"]) if score_after.get("mate") is not None else 1
            reasons.append(f"Allows a forced checkmate in {m} move{'s' if m != 1 else ''} for {opp_name}!")
            tags.append("Allows Mate")
        elif mate_missed:
            m = abs(score_before["mate"]) if score_before.get("mate") is not None else 1
            reasons.append(f"Missed a forced checkmate in {m} move{'s' if m != 1 else ''} starting with {best_move_san}!")
            tags.append("Missed Mate")

        if newly_hanging and not mate_allowed:
            h_sq, h_piece = newly_hanging[0]
            reasons.append(f"Leaves the {_piece_desc(h_piece, h_sq)} undefended or vulnerable to capture.")
            tags.append(f"Hangs {PIECE_LABEL[h_piece.piece_type].title()}")

        if ref_mat_delta >= 2 and ref_sans and not mate_allowed:
            first_ref = ref_sans[0]
            reasons.append(
                f"{opp_name} can punish this with {first_ref} (line: {' '.join(ref_sans[:4])}), winning ~{ref_mat_delta} pawns of material."
            )
            if "Loses Material" not in tags:
                tags.append("Loses Material")
        elif ref_sans and classification in ("blunder", "mistake") and not mate_allowed and not reasons:
            reasons.append(f"{opp_name} gains a strong reply starting with {ref_sans[0]} ({' '.join(ref_sans[:4])}).")

        if threat_san and classification in ("blunder", "mistake") and not mate_allowed:
            if not any(threat_san in r for r in reasons):
                reasons.append(f"Ignored {opp_name}'s threat ({threat_san}).")

        # Explain WHY the best move was better
        if best_move_san:
            if best_reasons:
                why_best = (
                    f"{best_move_san} was much better than {san} ({eval_before_disp} vs {eval_after_disp}): "
                    + " ".join(best_reasons[:2])
                )
            elif best_pv_sans:
                why_best = (
                    f"{best_move_san} keeps the evaluation at {eval_before_disp} (instead of {eval_after_disp}) "
                    f"with the continuation {' '.join(best_pv_sans[:4])}."
                )
            else:
                why_best = f"{best_move_san} avoids the drawbacks of {san} and keeps the evaluation at {eval_before_disp}."
            for t in best_tags[:2]:
                if t not in tags:
                    tags.append(t)
        else:
            why_best = f"Looking for a safer square or stronger counterplay would have preserved {eval_before_disp}."

    # Deduplicate tags & preserve order
    dedup_tags: List[str] = []
    for t in tags:
        if t and t not in dedup_tags:
            dedup_tags.append(t)

    return {
        "headline": headline,
        "summary": summary,
        "reasons": reasons[:4],
        "whyBest": why_best,
        "tags": dedup_tags[:4],
        "bestLineSan": best_pv_sans[:6],
        "refutationSan": ref_sans[:5] if classification in ("inaccuracy", "mistake", "miss", "blunder") else [],
    }
