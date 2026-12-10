# SheFix.ai Product Requirements

## Users and problem
Developers new to terminals need to understand a failed command without searching stack traces or risking destructive fixes.

## Core journey
Run a terminal command → SheFix detects failure → deterministic rule or Copilot draft diagnoses it → supervisor checks accuracy and simplicity → user receives at most three short steps → user explicitly copies or runs a validated command → optional SHAK Pal call can be stopped at any time.

## Product behavior
- Explain one action per step in plain language; define terms briefly.
- Show confidence and agent trace; state uncertainty directly.
- Never run a command without user action and safety checks.
- Preserve guides when AI, Tavus, or network services are unavailable.
- Ask for mic/camera only when their individual controls are clicked.

## Success measures
Correct first-step resolution, guide completion, successful verification, low unsafe-command rate, and successful call join/cleanup. Do not record raw terminal output for analytics.
