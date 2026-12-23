# ChessReview — Local Chess.com-Style Game Analyzer

A fast, offline-capable local chess game analyzer powered by **Stockfish 19**, **FastAPI**, **React**, and **SQLite**.

## Features
- **Full Game Review**: Move classifications (`!!` Brilliant, `!` Great, `★` Best, `✓` Excellent/Good, `B` Book, `→` Forced, `?!` Inaccuracy, `?` Mistake, `×` Miss, `??` Blunder), Chess.com-style Accuracy % (CAPS2 expected-points model), and Estimated Game Rating (Elo).
- **Why Is This Move Best / Better?**: Coach commentary explaining the tactical and positional reasoning behind every move (forks, pins, skewers, discovered attacks, hanging pieces, mate nets, sacrifices, center control, development, passed pawns, open files, king safety, and engine refutation lines).
- **Interactive Board & Eval**: Vertical evaluation bar, clickable evaluation graph with phase dividers, Multi-PV top 3 Stockfish 19 lines, Threat arrow toggle, right-click arrows/highlights, board themes, sound effects, and drag-and-drop / click-to-move.
- **Retry Mistakes Drill**: Practice finding better moves for every Mistake, Miss, and Blunder with hints and instant feedback.
- **Self-Analysis Exploration**: Play any candidate move on the board to see live Stockfish 19 lines and click **Explain** for Coach reasoning on your own move.
- **Direct Imports**: Fetch games from **Chess.com** or **Lichess** usernames, paste PGN, upload `.pgn` files, or open built-in classic samples.
- **Analysis History**: Every reviewed game is saved locally in SQLite (`backend/history.db`) for instant reopening.

## Quick Start (Windows)
Double-click **`start.bat`**! It opens `http://127.0.0.1:8000` in your browser automatically.

### Manual Development Mode
Backend:
```powershell
cd backend
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
Frontend (separate terminal):
```powershell
cd frontend
npm run dev
```

## Keyboard Shortcuts
- `←` / `→`: Previous / Next move
- `Home` / `End` (or `↑` / `↓`): Start / End of game
- `Space`: Auto-play / Pause
- `F`: Flip board
- **Right-click drag**: Draw arrow · **Right-click**: Highlight square

## Deploy as a Live Site (Render / Docker)
Because the analyzer runs a native **Stockfish** engine and **FastAPI** backend, deploy it as a Docker web service (static hosts like GitHub Pages cannot run Stockfish):
1. Push this repo to GitHub.
2. On [Render](https://render.com/), click **New → Blueprint** (or **New → Web Service → Docker**) and select this repository.
3. Render automatically detects `render.yaml` and `Dockerfile`, installs Linux Stockfish, builds the React frontend, and launches the live site!
