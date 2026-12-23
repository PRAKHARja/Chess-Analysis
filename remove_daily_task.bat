@echo off
title Remove Daily 8 AM Chess Report
schtasks /Delete /TN "ChessReview-Daily-8AM" /F
pause
