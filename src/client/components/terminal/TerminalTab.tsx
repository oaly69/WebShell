import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import type { TerminalSession } from '../../store/useSessionStore';
import { useSessionStore } from '../../store/useSessionStore';
import { useThemeStore } from '../../store/useThemeStore';
import { encodePtyData, encodeControlMsg } from '@shared/ws-protocol';
import {
  RefreshCw,
  AlertCircle,
  Eraser,
  Zap,
  Copy,
  ClipboardPaste,
  Search,
  Settings,
  ArrowDown,
  Maximize2,
  Minimize2,
  Check,
  X,
  ChevronUp,
  ChevronDown,
  Radio,
  FolderInput,
  FileText,
} from 'lucide-react';

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

interface TerminalTabProps {
  session: TerminalSession;
  isVisible?: boolean;
}

const getXtermTheme = (mode: 'dark' | 'light') => {
  if (mode === 'light') {
    return {
      background: '#ffffff',
      foreground: '#24292e',
      cursor: '#2563eb',
      selectionBackground: '#c8e1ff',
      black: '#24292e',
      red: '#cf222e',
      green: '#116329',
      yellow: '#b08800',
      blue: '#0969da',
      magenta: '#8250df',
      cyan: '#1b7c83',
      white: '#6e7781',
      brightBlack: '#57606a',
      brightRed: '#a40e26',
      brightGreen: '#1a7f37',
      brightYellow: '#633c01',
      brightBlue: '#0550ae',
      brightMagenta: '#6639ba',
      brightCyan: '#3192aa',
      brightWhite: '#24292e',
    };
  }
  return {
    background: '#181a1f',
    foreground: '#abb2bf',
    cursor: '#528bff',
    selectionBackground: '#3e4451',
    black: '#1e2127',
    red: '#e06c75',
    green: '#98c379',
    yellow: '#d19a66',
    blue: '#61afef',
    magenta: '#c678dd',
    cyan: '#56b6c2',
    white: '#abb2bf',
    brightBlack: '#5c6370',
    brightRed: '#e06c75',
    brightGreen: '#98c379',
    brightYellow: '#d19a66',
    brightBlue: '#61afef',
    brightMagenta: '#c678dd',
    brightCyan: '#56b6c2',
    brightWhite: '#ffffff',
  };
};

export const TerminalTab: React.FC<TerminalTabProps> = ({ session, isVisible = true }) => {
  const {
    closeSession,
    openSession,
    disconnectSession,
    reconnectSession,
    toggleSftp,
    isBroadcastMode,
    setBroadcastMode,
  } = useSessionStore();
  const { theme } = useThemeStore();

  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const cmdInputRef = useRef<HTMLInputElement>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const isVisibleRef = useRef(isVisible);
  isVisibleRef.current = isVisible;

  const focusTerminal = useCallback(() => {
    if (cmdInputRef.current === document.activeElement) {
      cmdInputRef.current?.blur();
    }
    termRef.current?.focus();
  }, []);

  // FinalShell style: Double-Ctrl toggles focus between terminal log area and command input bar
  const lastCtrlPressRef = useRef<number>(0);
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Control') {
        const now = Date.now();
        if (now - lastCtrlPressRef.current < 400) {
          e.preventDefault();
          if (document.activeElement === cmdInputRef.current) {
            focusTerminal();
          } else {
            cmdInputRef.current?.focus();
            cmdInputRef.current?.select();
          }
          lastCtrlPressRef.current = 0;
        } else {
          lastCtrlPressRef.current = now;
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [focusTerminal]);

  // Command Bar & Action States
  const [cmdInput, setCmdInput] = useState('');
  const [history, setHistory] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('fs_cmd_history') || '[]');
    } catch {
      return [];
    }
  });
  const [historyIndex, setHistoryIndex] = useState(-1);

  // Tool Menus
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedTip, setCopiedTip] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectBufferText, setSelectBufferText] = useState('');
  const [selectModeHasSelection, setSelectModeHasSelection] = useState(false);
  const [copiedModeLabel, setCopiedModeLabel] = useState<string | null>(null);
  const cachedSelectModeTextRef = useRef('');
  const selectPreRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (!isSelectMode) {
      setSelectModeHasSelection(false);
      setCopiedModeLabel(null);
      cachedSelectModeTextRef.current = '';
      return;
    }
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || !selectPreRef.current) return;
      const anchorInPre = selectPreRef.current.contains(sel.anchorNode);
      const focusInPre = selectPreRef.current.contains(sel.focusNode);
      if (anchorInPre || focusInPre) {
        const text = sel.toString();
        cachedSelectModeTextRef.current = text;
        setSelectModeHasSelection(text.length > 0);
      }
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, [isSelectMode]);

  // Options
  const [autoEnter, setAutoEnter] = useState(() => localStorage.getItem('fs_opt_auto_enter') !== 'false');
  const [clearAfterSend, setClearAfterSend] = useState(() => localStorage.getItem('fs_opt_clear_send') !== 'false');
  const [copyOnSelect, setCopyOnSelect] = useState(() => localStorage.getItem('fs_opt_copy_on_select') === 'true');
  const copyOnSelectRef = useRef(copyOnSelect);
  copyOnSelectRef.current = copyOnSelect;
  const [fontSize, setFontSize] = useState<number>(() => {
    const s = localStorage.getItem('fs_terminal_fontsize');
    return s ? parseInt(s, 10) : 13;
  });
  const [isImeOpen, setIsImeOpen] = useState(false);
  const isImeOpenRef = useRef(isImeOpen);
  isImeOpenRef.current = isImeOpen;

  // Detect mobile soft keyboard (IME) via visualViewport
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const checkIme = () => {
      const keyboardHeight = window.innerHeight - vv.height;
      const open = keyboardHeight > 120;
      setIsImeOpen((prev) => {
        if (prev !== open) {
          requestAnimationFrame(() => {
            window.dispatchEvent(new Event('terminal-refit'));
          });
        }
        return open;
      });
    };
    checkIme();
    vv.addEventListener('resize', checkIme);
    return () => vv.removeEventListener('resize', checkIme);
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    containerRef.current.innerHTML = '';

    // Initialize Xterm
    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'block',
      fontSize,
      fontFamily: 'JetBrains Mono, Menlo, Monaco, Consolas, monospace',
      theme: getXtermTheme(theme),
      scrollback: 10000,
      rightClickSelectsWord: true,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);

    const searchAddon = new SearchAddon();
    term.loadAddon(searchAddon);

    term.open(containerRef.current);

    // Support Ctrl+Shift+C / Ctrl+C (when text is selected) for copying, and Ctrl+Shift+V for pasting
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true;
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (isCtrlOrMeta && e.shiftKey && key === 'c') {
        const sel = term.getSelection();
        if (sel) {
          copyTextToClipboard(sel).then((ok) => {
            if (ok) {
              setCopiedTip(true);
              setTimeout(() => setCopiedTip(false), 1500);
            }
          });
        }
        return false;
      }

      if (isCtrlOrMeta && !e.shiftKey && key === 'c' && term.hasSelection()) {
        const sel = term.getSelection();
        if (sel) {
          copyTextToClipboard(sel).then((ok) => {
            if (ok) {
              setCopiedTip(true);
              setTimeout(() => setCopiedTip(false), 1500);
            }
          });
          term.clearSelection();
        }
        return false;
      }

      if (isCtrlOrMeta && e.shiftKey && key === 'v') {
        handlePaste();
        return false;
      }

      return true;
    });

    let copyTimer: ReturnType<typeof setTimeout> | null = null;
    const onSelectionDisposable = term.onSelectionChange(() => {
      const hasSel = term.hasSelection();
      setHasSelection(hasSel);
      if (hasSel && copyOnSelectRef.current) {
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          const sel = term.getSelection();
          if (sel) {
            copyTextToClipboard(sel).then((ok) => {
              if (ok) {
                setCopiedTip(true);
                setTimeout(() => setCopiedTip(false), 1500);
              }
            });
          }
        }, 220);
      }
    });

    // Replay any existing pty logs for this session so history is never lost
    if (session.ptyLogs && session.ptyLogs.length > 0) {
      for (const chunk of session.ptyLogs) {
        try {
          term.write(chunk);
        } catch {}
      }
    }

    // Fit safely after layout paint and focus terminal
    requestAnimationFrame(() => {
      try {
        const el = containerRef.current;
        if (!el || el.offsetParent === null || el.clientWidth < 80 || el.clientHeight < 40) return;
        fitAddon.fit();
        const cols = term.cols;
        const rows = term.rows;
        const ws = useSessionStore.getState().sessions.find((s) => s.sessionId === session.sessionId)?.ws || sessionRef.current.ws;
        if (cols >= 20 && rows >= 4 && ws && ws.readyState === WebSocket.OPEN) {
          ws.send(encodeControlMsg({ type: 'resize', cols, rows }));
        }
        if (isVisibleRef.current) {
          cmdInputRef.current?.focus();
        }
      } catch {}
    });

    termRef.current = term;
    fitAddonRef.current = fitAddon;
    searchAddonRef.current = searchAddon;
    session.term = term;
    session.fitAddon = fitAddon;

    // Handle Resize / Refit with strict visibility and dimension guards
    const handleRefit = () => {
      if (!fitAddonRef.current || !termRef.current || !containerRef.current) return;
      const el = containerRef.current;
      if (el.offsetParent === null || el.clientWidth < 80 || el.clientHeight < 40) {
        return;
      }
      try {
        const buf = termRef.current.buffer.active;
        const wasNearBottom = buf.baseY - buf.viewportY <= 2;
        fitAddonRef.current.fit();
        if (isImeOpenRef.current || wasNearBottom) {
          termRef.current.scrollToBottom();
        }
        const cols = termRef.current.cols;
        const rows = termRef.current.rows;
        const ws = useSessionStore.getState().sessions.find((s) => s.sessionId === session.sessionId)?.ws || sessionRef.current.ws;
        if (cols >= 20 && rows >= 4 && ws && ws.readyState === WebSocket.OPEN) {
          ws.send(encodeControlMsg({ type: 'resize', cols, rows }));
        }
      } catch {}
    };

    window.addEventListener('resize', handleRefit);
    window.addEventListener('terminal-refit', handleRefit);

    // Auto-scroll terminal when dragging mouse selection outside the xterm screen box
    let isDraggingSelection = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let autoScrollTimer: ReturnType<typeof setInterval> | null = null;
    const termEl = containerRef.current;

    const stopAutoScroll = () => {
      isDraggingSelection = false;
      if (autoScrollTimer) {
        clearInterval(autoScrollTimer);
        autoScrollTimer = null;
      }
    };

    const handleDragMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      isDraggingSelection = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      if (!autoScrollTimer) {
        autoScrollTimer = setInterval(() => {
          if (!isDraggingSelection || !containerRef.current || !termRef.current) return;
          const screenEl =
            (containerRef.current.querySelector('.xterm-screen') as HTMLElement | null) ||
            containerRef.current;
          const rect = screenEl.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;

          let scrollDelta = 0;
          let targetY = lastPointerY;
          if (lastPointerY < rect.top) {
            scrollDelta = -Math.min(6, Math.max(1, Math.ceil((rect.top - lastPointerY) / 16)));
            targetY = rect.top + 3;
          } else if (lastPointerY > rect.bottom) {
            scrollDelta = Math.min(6, Math.max(1, Math.ceil((lastPointerY - rect.bottom) / 16)));
            targetY = rect.bottom - 3;
          }

          if (scrollDelta !== 0) {
            termRef.current.scrollLines(scrollDelta);
            const clampedX = Math.max(rect.left + 2, Math.min(rect.right - 2, lastPointerX));
            screenEl.dispatchEvent(
              new MouseEvent('mousemove', {
                bubbles: true,
                cancelable: true,
                clientX: clampedX,
                clientY: targetY,
                buttons: 1,
              })
            );
          }
        }, 45);
      }
    };

    const handleDragMouseMove = (e: MouseEvent) => {
      if (!isDraggingSelection || !e.isTrusted) return;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    };

    termEl.addEventListener('mousedown', handleDragMouseDown, true);
    window.addEventListener('mousemove', handleDragMouseMove, true);
    window.addEventListener('mouseup', stopAutoScroll, true);
    window.addEventListener('blur', stopAutoScroll);

    // Register incoming PTY callback
    const onPtyData = (data: Uint8Array) => {
      if (termRef.current) {
        try {
          termRef.current.write(data);
        } catch {}
      }
    };
    session.onPtyDataCallbacks.add(onPtyData);

    // User input directly in terminal canvas (always uses live session WebSocket)
    const onDataDisposable = term.onData((data) => {
      const { sessions, isBroadcastMode } = useSessionStore.getState();
      const currentSession = sessions.find((s) => s.sessionId === session.sessionId) || sessionRef.current;
      const targetWs = currentSession?.ws;

      if (targetWs && targetWs.readyState === WebSocket.OPEN) {
        const payload = new TextEncoder().encode(data);
        const frame = encodePtyData(payload);

        if (isBroadcastMode) {
          for (const s of sessions) {
            if (s.ws && s.ws.readyState === WebSocket.OPEN) {
              s.ws.send(frame);
            }
          }
        } else {
          targetWs.send(frame);
        }
      }
    });

    return () => {
      if (copyTimer) clearTimeout(copyTimer);
      stopAutoScroll();
      termEl.removeEventListener('mousedown', handleDragMouseDown, true);
      window.removeEventListener('mousemove', handleDragMouseMove, true);
      window.removeEventListener('mouseup', stopAutoScroll, true);
      window.removeEventListener('blur', stopAutoScroll);
      window.removeEventListener('resize', handleRefit);
      window.removeEventListener('terminal-refit', handleRefit);
      onDataDisposable.dispose();
      onSelectionDisposable.dispose();
      session.onPtyDataCallbacks.delete(onPtyData);
      try {
        term.dispose();
      } catch {}
      termRef.current = null;
      fitAddonRef.current = null;
      searchAddonRef.current = null;
    };
  }, [session.sessionId]);

  // Sync theme changes to xterm dynamically
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = getXtermTheme(theme);
    }
  }, [theme]);

  // Sync font size changes
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.fontSize = fontSize;
      localStorage.setItem('fs_terminal_fontsize', String(fontSize));
      fitAddonRef.current?.fit();
    }
  }, [fontSize]);

  // Sync terminal dimensions once SSH connection is established
  useEffect(() => {
    if (session.status === 'connected' && fitAddonRef.current && termRef.current && containerRef.current) {
      const el = containerRef.current;
      if (el.offsetParent === null || el.clientWidth < 80 || el.clientHeight < 40) return;
      requestAnimationFrame(() => {
        try {
          fitAddonRef.current?.fit();
          const cols = termRef.current?.cols || 80;
          const rows = termRef.current?.rows || 24;
          if (cols >= 20 && rows >= 4 && session.ws && session.ws.readyState === WebSocket.OPEN) {
            session.ws.send(encodeControlMsg({ type: 'resize', cols, rows }));
          }
          if (isVisibleRef.current) {
            cmdInputRef.current?.focus();
          }
        } catch {}
      });
    }
  }, [session.status]);

  // Auto-focus SSH command input line whenever this SSH page is opened / switched to
  useEffect(() => {
    if (!isVisible) return;
    const timer = setTimeout(() => {
      cmdInputRef.current?.focus();
    }, 30);
    return () => clearTimeout(timer);
  }, [isVisible]);

  const handleReconnect = () => {
    reconnectSession(session.sessionId);
  };

  const handleToggleConnection = () => {
    if (session.status === 'connected' || session.status === 'connecting') {
      disconnectSession(session.sessionId);
    } else {
      reconnectSession(session.sessionId);
    }
  };

  // Send Command from bottom input bar
  const handleSendCommand = (textToSend?: string) => {
    const text = (textToSend !== undefined ? textToSend : cmdInput).trim();
    if (!text) return;

    const { sessions, isBroadcastMode } = useSessionStore.getState();
    const currentSession = sessions.find((s) => s.sessionId === session.sessionId) || sessionRef.current;
    const targetWs = currentSession?.ws;

    if (targetWs && targetWs.readyState === WebSocket.OPEN) {
      const full = autoEnter ? `${text}\r` : text;
      const frame = encodePtyData(new TextEncoder().encode(full));

      if (isBroadcastMode) {
        for (const s of sessions) {
          if (s.ws && s.ws.readyState === WebSocket.OPEN) {
            s.ws.send(frame);
          }
        }
      } else {
        targetWs.send(frame);
      }
    }

    // Save to history
    const nextHistory = [text, ...history.filter((h) => h !== text)].slice(0, 50);
    setHistory(nextHistory);
    localStorage.setItem('fs_cmd_history', JSON.stringify(nextHistory));
    setHistoryIndex(-1);

    if (clearAfterSend) {
      setCmdInput('');
    }
  };

  // Push current SFTP file directory into SSH terminal (cd)
  const handlePushSftpDir = () => {
    const targetPath = sessionRef.current.sftpPath || '/';
    const { sessions } = useSessionStore.getState();
    const currentSession = sessions.find((s) => s.sessionId === session.sessionId) || sessionRef.current;
    const targetWs = currentSession?.ws;
    if (!targetWs || targetWs.readyState !== WebSocket.OPEN) return;

    const escapedPath = targetPath.replace(/'/g, "'\\''");
    const frame = encodePtyData(new TextEncoder().encode(`cd '${escapedPath}'\r`));
    targetWs.send(frame);
    cmdInputRef.current?.focus();
  };

  // Keyboard navigation for bottom input
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSendCommand();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length > 0) {
        const nextIdx = Math.min(history.length - 1, historyIndex + 1);
        setHistoryIndex(nextIdx);
        setCmdInput(history[nextIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIndex > 0) {
        const nextIdx = historyIndex - 1;
        setHistoryIndex(nextIdx);
        setCmdInput(history[nextIdx]);
      } else if (historyIndex === 0) {
        setHistoryIndex(-1);
        setCmdInput('');
      }
    } else if (e.key === 'Escape') {
      focusTerminal();
      setIsHistoryOpen(false);
      setIsOptionsOpen(false);
      setIsSettingsOpen(false);
    }
  };

  // Copy selected terminal text
  const handleCopy = () => {
    const sel = termRef.current?.getSelection() || cmdInput;
    if (sel) {
      copyTextToClipboard(sel).then((ok) => {
        if (ok) {
          setCopiedTip(true);
          setTimeout(() => setCopiedTip(false), 1500);
        }
      });
    }
  };

  // Extract terminal buffer text for native text-selection mode (especially helpful on mobile)
  const openSelectMode = () => {
    const term = termRef.current;
    if (!term) return;
    const buffer = term.buffer.active;
    const maxLines = 1200;
    const startIdx = Math.max(0, buffer.length - maxLines);
    const lines: string[] = [];

    for (let i = startIdx; i < buffer.length; i++) {
      const line = buffer.getLine(i);
      if (!line) continue;
      const text = line.translateToString(true);
      if (line.isWrapped && lines.length > 0) {
        lines[lines.length - 1] += line.translateToString(false);
      } else {
        lines.push(text);
      }
    }

    // Trim trailing empty lines
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
      lines.pop();
    }

    setSelectBufferText(lines.join('\n') || '（当前终端暂无可选择内容）');
    setIsSelectMode(true);
    requestAnimationFrame(() => {
      if (selectPreRef.current) {
        selectPreRef.current.scrollTop = selectPreRef.current.scrollHeight;
      }
    });
  };

  // Paste from clipboard
  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      const { sessions, isBroadcastMode } = useSessionStore.getState();
      const currentSession = sessions.find((s) => s.sessionId === session.sessionId) || sessionRef.current;
      const targetWs = currentSession?.ws;

      if (targetWs && targetWs.readyState === WebSocket.OPEN) {
        const frame = encodePtyData(new TextEncoder().encode(text));
        if (isBroadcastMode) {
          for (const s of sessions) {
            if (s.ws && s.ws.readyState === WebSocket.OPEN) {
              s.ws.send(frame);
            }
          }
        } else {
          targetWs.send(frame);
        }
      }
      focusTerminal();
    } catch {}
  };

  // Search Next / Prev
  const handleSearch = (direction: 'next' | 'prev') => {
    if (!searchQuery || !searchAddonRef.current) return;
    if (direction === 'next') {
      searchAddonRef.current.findNext(searchQuery);
    } else {
      searchAddonRef.current.findPrevious(searchQuery);
    }
  };

  return (
    <div className="relative flex-1 flex flex-col h-full w-full bg-fs-bg overflow-hidden select-none">
      {/* 1. FinalShell Style Sub-Header Strip */}
      <div className="flex h-7 items-center justify-between border-b border-fs-border bg-fs-surface/80 px-3 text-[11px] text-fs-textMuted shrink-0 z-10">
        <div className="flex items-center space-x-2 truncate">
          <div
            className={`w-2 h-2 rounded-full shrink-0 ${
              session.status === 'connected'
                ? 'bg-fs-accent'
                : session.status === 'connecting'
                ? 'bg-fs-warning animate-pulse'
                : 'bg-fs-danger'
            }`}
          />
          <span className="font-mono text-fs-text truncate font-medium">
            {session.host.username}@{session.host.hostname}:{session.host.port}
          </span>
          <span className="rounded bg-fs-hover px-1.5 py-0.5 text-[10px] text-fs-textMuted border border-fs-border/60">
            UTF-8
          </span>
          {isBroadcastMode && (
            <span className="flex items-center space-x-1 rounded bg-fs-danger/15 text-fs-danger px-1.5 py-0.5 text-[10px] font-medium border border-fs-danger/30">
              <Radio className="w-2.5 h-2.5 animate-pulse" />
              <span>广播中</span>
            </span>
          )}
        </div>

        <div className="flex items-center space-x-1.5 shrink-0">
          <button
            type="button"
            onClick={() => (isSelectMode ? setIsSelectMode(false) : openSelectMode())}
            title="文本选择模式 (方便手机/触屏长按选择复制)"
            className={`flex items-center space-x-1 rounded px-2 py-0.5 transition-colors ${
              isSelectMode
                ? 'bg-fs-primary text-white'
                : 'hover:bg-fs-hover text-fs-textMuted hover:text-fs-text'
            }`}
          >
            <FileText className="w-3 h-3" />
            <span>{isSelectMode ? '返回终端' : '选择复制'}</span>
          </button>
          <button
            type="button"
            onClick={() => termRef.current?.clear()}
            title="清空当前终端屏幕"
            className="flex items-center space-x-1 rounded px-2 py-0.5 hover:bg-fs-hover text-fs-textMuted hover:text-fs-text transition-colors"
          >
            <Eraser className="w-3 h-3" />
            <span>清屏</span>
          </button>
        </div>
      </div>

      {/* Floating Search Bar (if search is opened) */}
      {isSearchOpen && (
        <div className="absolute top-9 right-4 z-30 flex items-center space-x-1.5 rounded-xl border border-fs-border bg-fs-surface/95 backdrop-blur-md p-1.5 shadow-xl text-xs">
          <input
            type="text"
            autoFocus
            placeholder="搜索终端内容..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              searchAddonRef.current?.findNext(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSearch(e.shiftKey ? 'prev' : 'next');
              if (e.key === 'Escape') {
                searchAddonRef.current?.clearDecorations();
                setIsSearchOpen(false);
              }
            }}
            className="rounded-lg bg-fs-bg border border-fs-border px-2.5 py-1 text-xs text-fs-text placeholder-fs-textMuted focus:outline-none focus:border-fs-primary w-44"
          />
          <button
            onClick={() => handleSearch('prev')}
            title="上一个 (Shift+Enter)"
            className="p-1 rounded hover:bg-fs-hover text-fs-textMuted hover:text-fs-text"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => handleSearch('next')}
            title="下一个 (Enter)"
            className="p-1 rounded hover:bg-fs-hover text-fs-textMuted hover:text-fs-text"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              searchAddonRef.current?.clearDecorations();
              setIsSearchOpen(false);
            }}
            title="关闭搜索 (Esc)"
            className="p-1 rounded hover:bg-fs-hover text-fs-textMuted hover:text-fs-text"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. Terminal Canvas Container */}
      <div
        className="relative flex-1 min-h-0 w-full overflow-hidden cursor-text select-text pt-2 px-2 transition-[padding] duration-150"
        style={{
          backgroundColor: getXtermTheme(theme).background,
          paddingBottom: isImeOpen ? '16px' : 'clamp(64px, 24dvh, 220px)',
        }}
        onClick={focusTerminal}
      >
        <div
          ref={containerRef}
          className="h-full w-full select-text"
          onClick={focusTerminal}
        />

        {/* Floating Copy Pill when xterm has an active selection */}
        {hasSelection && !isSelectMode && (
          <div className="absolute top-3 right-4 z-20 flex items-center space-x-1.5 rounded-lg border border-fs-border bg-fs-surface/95 backdrop-blur-md px-2.5 py-1 shadow-lg text-xs">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleCopy();
              }}
              className="flex items-center space-x-1 text-fs-accent hover:text-fs-text font-medium"
            >
              {copiedTip ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedTip ? '已复制' : '复制选中'}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                termRef.current?.clearSelection();
                setHasSelection(false);
              }}
              aria-label="取消选择"
              className="p-0.5 rounded hover:bg-fs-hover text-fs-textMuted"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Native Text Selection Mode Overlay (for mobile long-press / easy copy) */}
        {isSelectMode && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 flex flex-col bg-fs-bg"
            style={{ backgroundColor: getXtermTheme(theme).background }}
          >
            <div className="flex items-center justify-between border-b border-fs-border bg-fs-surface/95 px-3 py-1.5 text-xs shrink-0">
              <span className="text-fs-textMuted text-[11px] truncate mr-2">
                {selectModeHasSelection ? '已选中部分文本，点击右侧复制' : '长按或拖动可自由选择文本'}
              </span>
              <div className="flex items-center space-x-1.5 shrink-0">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const winSel = window.getSelection()?.toString() || '';
                    const selected = winSel.length > 0 ? winSel : cachedSelectModeTextRef.current;
                    const isPartial = selected.length > 0;
                    const targetText = isPartial ? selected : selectBufferText;
                    copyTextToClipboard(targetText).then((ok) => {
                      if (ok) {
                        setCopiedModeLabel(isPartial ? '已复制选中' : '已复制全部');
                        setTimeout(() => setCopiedModeLabel(null), 1500);
                      }
                    });
                  }}
                  className="flex items-center space-x-1 rounded-md bg-fs-primary hover:bg-fs-primaryHover px-2.5 py-1 text-[11px] font-medium text-white transition-colors whitespace-nowrap"
                >
                  {copiedModeLabel ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>
                    {copiedModeLabel || (selectModeHasSelection ? '复制选中' : '复制全部')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsSelectMode(false)}
                  className="flex items-center space-x-1 rounded-md bg-fs-hover hover:bg-fs-active px-2 py-1 text-[11px] text-fs-text transition-colors whitespace-nowrap"
                >
                  <X className="w-3 h-3" />
                  <span>退出</span>
                </button>
              </div>
            </div>
            <pre
              ref={selectPreRef}
              style={{
                userSelect: 'text',
                WebkitUserSelect: 'text',
                fontSize: `${fontSize}px`,
                color: getXtermTheme(theme).foreground,
              }}
              className="flex-1 overflow-auto p-3 m-0 font-mono whitespace-pre-wrap break-all select-text leading-relaxed"
            >
              {selectBufferText}
            </pre>
          </div>
        )}

        {/* Disconnected / Error Overlay */}
        {session.status !== 'connected' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/60 backdrop-blur-xs text-white px-4 text-center">
            {session.status === 'connecting' ? (
              <div className="flex items-center space-x-2 text-sm text-fs-info">
                <RefreshCw className="w-5 h-5 animate-spin" />
                <span>正在连接 {session.host.hostname}:{session.host.port}...</span>
              </div>
            ) : (
              <div className="flex flex-col items-center max-w-lg space-y-3.5 text-sm bg-fs-surface/95 border border-fs-border/80 p-5 rounded-2xl shadow-2xl text-fs-text">
                <div className="flex items-start space-x-3 text-left">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-fs-danger" />
                  <div className="flex flex-col space-y-1">
                    <span className="font-semibold text-fs-text">连接未建立或已中断</span>
                    <p className="text-xs text-fs-text whitespace-pre-wrap leading-relaxed">
                      {session.errorMessage || '会话已结束'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleReconnect}
                  className="flex items-center space-x-1.5 rounded-lg bg-fs-primary hover:bg-fs-primaryHover px-4 py-2 text-xs font-medium text-white transition-colors shadow"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>重新连接</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. FinalShell Signature Bottom Action / Command Bar (图2 复刻条) */}
      <div className="relative flex h-8 items-center border-t border-fs-border bg-fs-surface px-1.5 sm:px-2 text-xs shrink-0 select-none z-20 gap-1 sm:gap-2">
        {/* Left Command Input Field */}
        <div className="relative flex-1 min-w-[72px] flex items-center">
          <input
            ref={cmdInputRef}
            type="text"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="输入命令..."
            title="命令输入 ( 双击Ctrl切换,Alt历史,Tab路径/命令,Esc关闭窗口 )"
            className="w-full rounded-md bg-fs-bg/80 border border-fs-border/80 hover:border-fs-border focus:border-fs-primary px-2 sm:px-2.5 py-0.5 sm:py-1 text-[11px] sm:text-xs text-fs-text placeholder-fs-textMuted/60 focus:outline-none transition-colors font-mono"
          />
        </div>

        {/* Right Toolbar Buttons */}
        <div className="flex items-center space-x-0.5 sm:space-x-1 text-fs-textMuted shrink-0">
          {/* Push Current SFTP Directory to SSH */}
          <button
            onClick={handlePushSftpDir}
            disabled={session.status !== 'connected'}
            title={`将当前文件目录 (${session.sftpPath || '/'}) 推送到 SSH 命令目录 (cd)`}
            className={`flex items-center space-x-1 px-1.5 sm:px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
              session.status === 'connected'
                ? 'bg-fs-bg/60 border-fs-border hover:bg-fs-hover hover:text-fs-text'
                : 'bg-fs-bg/30 border-fs-border/50 text-fs-textMuted/50 cursor-not-allowed'
            }`}
          >
            <FolderInput className="w-3 h-3 shrink-0" />
            <span className="hidden sm:inline">同步目录</span>
          </button>

          {/* History Button */}
          <div className="relative">
            <button
              onClick={() => {
                setIsHistoryOpen(!isHistoryOpen);
                setIsOptionsOpen(false);
                setIsSettingsOpen(false);
              }}
              title="查看执行历史"
              className={`px-1.5 sm:px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
                isHistoryOpen
                  ? 'bg-fs-primary text-white border-fs-primary'
                  : 'bg-fs-bg/60 border-fs-border hover:bg-fs-hover hover:text-fs-text'
              }`}
            >
              历史
            </button>
            {isHistoryOpen && (
              <div className="absolute bottom-8 right-0 w-64 max-h-56 overflow-y-auto rounded-xl border border-fs-border bg-fs-surface shadow-2xl p-1.5 text-xs z-30">
                <div className="flex items-center justify-between border-b border-fs-border pb-1 px-1 mb-1 text-[10px] text-fs-textMuted">
                  <span>最近命令 ({history.length})</span>
                  <button
                    onClick={() => {
                      setHistory([]);
                      localStorage.removeItem('fs_cmd_history');
                    }}
                    className="hover:text-fs-danger"
                  >
                    清空
                  </button>
                </div>
                {history.length === 0 ? (
                  <div className="text-center py-4 text-fs-textMuted text-[11px]">暂无命令历史</div>
                ) : (
                  history.map((cmd, i) => (
                    <div
                      key={i}
                      onClick={() => {
                        handleSendCommand(cmd);
                        setIsHistoryOpen(false);
                      }}
                      className="truncate px-2 py-1 rounded hover:bg-fs-hover cursor-pointer font-mono text-[11px] text-fs-text"
                      title={cmd}
                    >
                      {cmd}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Options Button */}
          <div className="relative">
            <button
              onClick={() => {
                setIsOptionsOpen(!isOptionsOpen);
                setIsHistoryOpen(false);
                setIsSettingsOpen(false);
              }}
              title="命令输入选项"
              className={`px-1.5 sm:px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
                isOptionsOpen
                  ? 'bg-fs-primary text-white border-fs-primary'
                  : 'bg-fs-bg/60 border-fs-border hover:bg-fs-hover hover:text-fs-text'
              }`}
            >
              选项
            </button>
            {isOptionsOpen && (
              <div className="absolute bottom-8 right-0 w-48 rounded-xl border border-fs-border bg-fs-surface shadow-2xl p-2 text-xs z-30 space-y-1.5">
                <label className="flex items-center space-x-2 cursor-pointer text-fs-text hover:text-fs-primary">
                  <input
                    type="checkbox"
                    checked={autoEnter}
                    onChange={(e) => {
                      setAutoEnter(e.target.checked);
                      localStorage.setItem('fs_opt_auto_enter', String(e.target.checked));
                    }}
                    className="rounded text-fs-primary"
                  />
                  <span>发送后自动回车</span>
                </label>
                <label className="flex items-center space-x-2 cursor-pointer text-fs-text hover:text-fs-primary">
                  <input
                    type="checkbox"
                    checked={clearAfterSend}
                    onChange={(e) => {
                      setClearAfterSend(e.target.checked);
                      localStorage.setItem('fs_opt_clear_send', String(e.target.checked));
                    }}
                    className="rounded text-fs-primary"
                  />
                  <span>发送后清空输入框</span>
                </label>
                <label className="flex items-center space-x-2 cursor-pointer text-fs-text hover:text-fs-primary">
                  <input
                    type="checkbox"
                    checked={copyOnSelect}
                    onChange={(e) => {
                      setCopyOnSelect(e.target.checked);
                      localStorage.setItem('fs_opt_copy_on_select', String(e.target.checked));
                    }}
                    className="rounded text-fs-primary"
                  />
                  <span>选中文本自动复制</span>
                </label>
                <div className="border-t border-fs-border pt-1">
                  <label className="flex items-center space-x-2 cursor-pointer text-fs-text hover:text-fs-primary">
                    <input
                      type="checkbox"
                      checked={isBroadcastMode}
                      onChange={(e) => setBroadcastMode(e.target.checked)}
                      className="rounded text-fs-danger"
                    />
                    <span className="text-fs-danger">广播到所有终端</span>
                  </label>
                </div>
                <div className="border-t border-fs-border pt-1">
                  <div className="text-[10px] text-fs-textMuted mb-1">终端字号</div>
                  <div className="flex items-center space-x-1">
                    {[12, 13, 14, 16].map((s) => (
                      <button
                        key={s}
                        onClick={() => setFontSize(s)}
                        className={`flex-1 py-0.5 rounded text-center font-mono ${
                          fontSize === s ? 'bg-fs-primary text-white font-bold' : 'bg-fs-bg text-fs-text hover:bg-fs-hover'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Lightning: Connect / Disconnect */}
          <button
            onClick={handleToggleConnection}
            title={
              session.status === 'connected'
                ? '断开服务器连接'
                : session.status === 'connecting'
                ? '正在连接中 (点击断开)'
                : '连接 / 重新连接服务器'
            }
            className={`p-1 rounded hover:bg-fs-hover transition-colors ${
              session.status === 'connected'
                ? 'text-fs-warning hover:text-fs-danger'
                : session.status === 'connecting'
                ? 'text-fs-info animate-pulse'
                : 'text-fs-textMuted hover:text-fs-accent'
            }`}
          >
            <Zap
              className={`w-3.5 h-3.5 ${
                session.status === 'connected' ? 'fill-fs-warning/20' : ''
              }`}
            />
          </button>

          {/* Copy Selected */}
          <button
            onClick={handleCopy}
            title={copiedTip ? '已复制！' : '复制选中文本'}
            className="p-1 rounded hover:bg-fs-hover hover:text-fs-text transition-colors relative"
          >
            {copiedTip ? <Check className="w-3.5 h-3.5 text-fs-accent" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          {/* Paste */}
          <button
            onClick={handlePaste}
            title="从剪贴板粘贴到终端"
            className="p-1 rounded hover:bg-fs-hover hover:text-fs-text transition-colors"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
          </button>

          {/* Search in Buffer */}
          <button
            onClick={() => {
              setIsSearchOpen(!isSearchOpen);
            }}
            title="在终端中查找"
            className={`p-1 rounded hover:bg-fs-hover hover:text-fs-text transition-colors ${
              isSearchOpen ? 'text-fs-primary bg-fs-primary/10' : ''
            }`}
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          {/* Server Connection Properties / Edit */}
          <button
            onClick={() => {
              window.dispatchEvent(new CustomEvent('open-edit-host', { detail: session.host }));
            }}
            title="编辑服务器连接信息"
            className="p-1 rounded hover:bg-fs-hover hover:text-fs-text transition-colors"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          {/* Scroll to Bottom */}
          <button
            onClick={() => termRef.current?.scrollToBottom()}
            title="滚动到底部"
            className="p-1 rounded hover:bg-fs-hover hover:text-fs-text transition-colors"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>

          {/* Toggle Maximize (Collapse/Expand SFTP Bottom Panel) */}
          <button
            onClick={() => {
              toggleSftp(session.sessionId);
              setTimeout(() => {
                fitAddonRef.current?.fit();
              }, 50);
            }}
            title={session.isSftpOpen ? '最大化终端 (隐藏下方面板)' : '还原下方面板'}
            className="hidden lg:inline-flex p-1 rounded hover:bg-fs-hover hover:text-fs-text transition-colors"
          >
            {session.isSftpOpen ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
};
