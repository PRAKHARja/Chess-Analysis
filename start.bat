@echo off
title Chess Analyzer (Stockfish 19)
cd /d "%~dp0"

echo Building frontend if needed...
if not exist "frontend\dist\index.html" (
    call npm --prefix frontend run build
)

echo Starting ChessReview local server at http://127.0.0.1:8000 ...
start "" http://127.0.0.1:8000
cd backend
python -m uvicorn main:app --host 127.0.0.1 --port 8000
pause
