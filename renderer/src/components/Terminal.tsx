'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { X, Trash2, Terminal as TerminalIcon, Send, RotateCcw } from 'lucide-react';
import { Terminal as XTerm } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import { WebLinksAddon } from 'xterm-addon-web-links';
import { useUIStore, useProjectStore } from '@/lib/store';
import { cn } from '@/lib/utils';

export function Terminal() {
  const { terminalOpen, setTerminalOpen, setTerminalSize } = useUIStore();
  const { selectedProjectId } = useProjectStore();
  const terminalRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const [input, setInput] = useState('');

  const connectWebSocket = useCallback(() => {
    if (!selectedProjectId || !terminalOpen) return;

    // Clear any existing connection
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    setConnecting(true);

    const ws = new WebSocket(`ws://localhost:3001/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      setConnecting(false);
      ws.send(JSON.stringify({ type: 'subscribe', projectId: selectedProjectId }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'log' && xtermRef.current) {
          xtermRef.current.write(msg.data);
        }
      } catch {
        // Ignore parse errors
      }
    };

    ws.onclose = () => {
      setConnected(false);
      setConnecting(false);
      // Reconnect only if terminal is still open
      if (terminalOpen) {
        reconnectTimeoutRef.current = setTimeout(connectWebSocket, 3000);
      }
    };

    ws.onerror = () => {
      setConnecting(false);
    };
  }, [selectedProjectId, terminalOpen]);

  useEffect(() => {
    if (!terminalOpen) {
      // Cleanup on close
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    const term = new XTerm({
      cursorBlink: true,
      fontFamily: 'JetBrains Mono, monospace',
      fontSize: 13,
      lineHeight: 1.4,
      theme: {
        background: '#0a0a0a',
        foreground: '#f4f4f3',
        cursor: '#00d4aa',
        black: '#1a1a1a',
        red: '#ff4444',
        green: '#00d4aa',
        yellow: '#ffaa00',
        blue: '#3b82f6',
        magenta: '#a855f7',
        cyan: '#06b6d4',
        white: '#e4e4e7',
        brightBlack: '#3a3a3a',
        brightRed: '#ff6b6b',
        brightGreen: '#4ade80',
        brightYellow: '#facc15',
        brightBlue: '#60a5fa',
        brightMagenta: '#c084fc',
        brightCyan: '#22d3ee',
        brightWhite: '#fafafa'
      }
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(terminalRef.current!);
    fitAddon.fit();

    xtermRef.current = term;
    fitAddonRef.current = fitAddon;

    term.onResize(({ cols, rows }) => {
      setTerminalSize({ cols, rows });
      wsRef.current?.send(JSON.stringify({ type: 'terminal_resize', cols, rows }));
    });

    term.onData(data => {
      wsRef.current?.send(JSON.stringify({ type: 'terminal_input', data }));
    });

    connectWebSocket();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      wsRef.current?.close();
      wsRef.current = null;
      term.dispose();
      xtermRef.current = null;
      fitAddonRef.current = null;
    };
  }, [terminalOpen, setTerminalSize, connectWebSocket]);

  const handleSend = () => {
    if (input && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'terminal_input', data: input + '\r' }));
      setInput('');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSend();
  };

  const clearTerminal = () => {
    xtermRef.current?.clear();
  };

  const resetTerminal = () => {
    wsRef.current?.send(JSON.stringify({ type: 'terminal_reset' }));
    xtermRef.current?.clear();
    xtermRef.current?.write('\r\n$ ');
  };

  return (
    <div className={cn(
      'fixed bottom-0 left-0 right-0 border-t border-border-primary bg-bg-secondary transition-all duration-300 z-40 flex flex-col',
      terminalOpen ? 'h-[40%]' : 'h-0'
    )}>
      <div className="flex items-center justify-between px-4 py-2 border-b border-border-primary">
        <div className="flex items-center gap-2">
          <TerminalIcon className="size-4 text-text-muted" />
          <span className="text-sm font-medium text-text-primary">Terminal</span>
          {selectedProjectId && (
            <span className="px-2 py-0.5 text-xs rounded bg-bg-tertiary text-text-muted font-mono">
              {selectedProjectId.slice(0, 8)}
            </span>
          )}
          <span className={cn('w-2 h-2 rounded-full', connected ? 'bg-accent-primary' : connecting ? 'bg-warning-primary animate-pulse' : 'bg-text-muted')} />
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={clearTerminal}
            className="p-1.5 rounded hover:bg-bg-hover text-text-muted"
            title="Clear"
          >
            <Trash2 size={14} />
          </button>
          <button
            onClick={resetTerminal}
            className="p-1.5 rounded hover:bg-bg-hover text-text-muted"
            title="Reset"
          >
            <RotateCcw size={14} />
          </button>
          <button
            onClick={() => setTerminalOpen(false)}
            className="p-1.5 rounded hover:bg-bg-hover text-text-muted"
            title="Close"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="flex-1 relative min-h-0" ref={terminalRef} />

      <div className="flex items-center gap-2 px-4 py-2 border-t border-border-primary">
        <span className="text-text-muted text-sm font-mono flex-shrink-0">$</span>
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type command..."
          className="flex-1 bg-bg-tertiary border border-border-primary rounded px-3 py-1.5 text-text-primary placeholder-text-muted text-sm focus:border-accent-primary focus:outline-none font-mono"
          disabled={!connected}
        />
        <button
          onClick={handleSend}
          disabled={!input || !connected}
          className="p-2 rounded bg-accent-primary text-bg-primary hover:bg-accent-secondary disabled:opacity-50 disabled:cursor-not-allowed"
          title="Send"
        >
          <Send size={16} />
        </button>
      </div>
    </div>
  );
}