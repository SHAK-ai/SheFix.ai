/**
 * Strips ANSI escape sequences, OSC shell-integration sequences, carriage returns,
 * and non-printable control characters from captured terminal output, then keeps
 * the relevant tail capped at `maxChars`.
 */
export function stripAnsi(input: string): string {
  if (!input) {
    return '';
  }

  return (
    input
      // OSC sequences (e.g., VS Code shell integration \x1b]633;...\x07 or ST)
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      // CSI sequences (colors, cursor movement, etc.)
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
      // Other 2-byte ESC sequences
      .replace(/\x1b[@-Z\\-_]/g, '')
      // Normalize CRLF and stray CR progress-bar overwrites
      .replace(/\r\n/g, '\n')
      .replace(/[^\n]*\r/g, '')
      // Strip remaining control chars except \n and \t
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
  );
}

export function capOutputTail(text: string, maxChars = 8000): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  const tail = trimmed.slice(-maxChars);
  const firstNewline = tail.indexOf('\n');
  if (firstNewline > 0 && firstNewline < 300) {
    return tail.slice(firstNewline + 1).trimStart();
  }
  return tail;
}

export function sanitizeTerminalOutput(rawOutput: string, maxChars = 8000): string {
  const clean = stripAnsi(rawOutput);
  return capOutputTail(clean, maxChars);
}
