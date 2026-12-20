import Box from '@mui/material/Box';
import React, { useEffect, useRef } from 'react';
import { Compartment, EditorSelection, EditorState, type Extension, RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  lineNumbers,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { oneDark } from '@codemirror/theme-one-dark';
import { foldGutter, StreamLanguage, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { go as goMode } from '@codemirror/legacy-modes/mode/go';
import { c as cMode, java as javaMode, kotlin as kotlinMode } from '@codemirror/legacy-modes/mode/clike';
import { protobuf as protobufMode } from '@codemirror/legacy-modes/mode/protobuf';
import { shell as shellMode } from '@codemirror/legacy-modes/mode/shell';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';

export type CodeViewerLanguage =
  | 'json'
  | 'xml'
  | 'html'
  | 'js'
  | 'http'
  | 'text'
  | 'python'
  | 'go'
  | 'java'
  | 'kotlin'
  | 'c'
  | 'php'
  | 'shell'
  | 'proto'
  | 'kv';

interface CodeViewerProps {
  value: string;
  language?: CodeViewerLanguage;
  readOnly?: boolean;
  wrap?: boolean;
  /** Enable Codemirror find panel (⌘F / toolbar). */
  searchable?: boolean;
  themeMode: 'dark' | 'light' | 'system';
  onChange?: (next: string) => void;
  /** 1-based line/column of the primary cursor. */
  onCursorChange?: (line: number, col: number) => void;
  /** Place the primary cursor at the end of the document when the editor mounts. */
  cursorAtEnd?: boolean;
  /** Receive the live EditorView for host toolbars (search, etc.). */
  onViewReady?: (view: EditorView | null) => void;
}

export { openSearchPanel };

function cursorPos(state: EditorState): { line: number; col: number } {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  return { line: line.number, col: head - line.from + 1 };
}

function buildHttpDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  let inBody = false;

  for (let ln = 1; ln <= doc.lines; ln++) {
    const line = doc.line(ln);
    const text = line.text.replace(/\r$/, '');
    if (ln === 1) {
      // Response start line: e.g. `h2 200 OK` or `HTTP/1.1 200 OK`
      const respMatch = /^(HTTP\/[\d.]+|h2|h3)\s+(\d{3})(.*)$/i.exec(text);
      if (respMatch) {
        const protoLen = respMatch[1].length;
        const codeStart = text.indexOf(respMatch[2], protoLen);
        const codeEnd = codeStart + respMatch[2].length;
        const codeNum = parseInt(respMatch[2], 10);
        const statusCls =
          codeNum < 300
            ? 'cm-http-status-2xx'
            : codeNum < 400
              ? 'cm-http-status-3xx'
              : codeNum < 500
                ? 'cm-http-status-4xx'
                : 'cm-http-status-5xx';
        builder.add(line.from, line.from + protoLen, Decoration.mark({ class: 'cm-http-proto' }));
        builder.add(line.from + codeStart, line.from + codeEnd, Decoration.mark({ class: statusCls }));
        continue;
      }

      // Request start line: e.g. `POST /upload HTTP/1.1`
      const reqMatch = /^([A-Z]+)\s+(\S+)\s+(HTTP\/[\d.]+|h2|h3)$/i.exec(text);
      if (reqMatch) {
        const methodLen = reqMatch[1].length;
        const pathStart = text.indexOf(reqMatch[2], methodLen);
        const pathEnd = pathStart + reqMatch[2].length;
        const protoStart = text.lastIndexOf(reqMatch[3]);
        builder.add(line.from, line.from + methodLen, Decoration.mark({ class: 'cm-http-method' }));
        builder.add(line.from + pathStart, line.from + pathEnd, Decoration.mark({ class: 'cm-http-path' }));
        builder.add(line.from + protoStart, line.from + text.length, Decoration.mark({ class: 'cm-http-proto' }));
        continue;
      }
    }

    if (!inBody) {
      if (text.trim() === '') {
        inBody = true;
        continue;
      }
      const colonIdx = text.indexOf(':');
      if (colonIdx > 0) {
        builder.add(
          line.from,
          line.from + colonIdx + 1,
          Decoration.mark({ class: 'cm-http-header-key' })
        );
      }
    }
  }

  return builder.finish();
}

const httpHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildHttpDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) {
        this.decorations = buildHttpDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations }
);

/** `Key: Value` lines (gRPC metadata / header text mode). */
function buildKvDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  for (let ln = 1; ln <= doc.lines; ln++) {
    const line = doc.line(ln);
    let text = line.text.replace(/\r$/, '');
    let from = line.from;
    const trimmed = text.trimStart();
    if (!trimmed) continue;
    if (trimmed.startsWith('//')) {
      builder.add(from, line.to, Decoration.mark({ class: 'cm-kv-comment' }));
      continue;
    }
    const lead = text.length - trimmed.length;
    from += lead;
    text = trimmed;
    const colonIdx = text.indexOf(':');
    if (colonIdx <= 0) {
      builder.add(from, line.to, Decoration.mark({ class: 'cm-kv-key' }));
      continue;
    }
    builder.add(from, from + colonIdx, Decoration.mark({ class: 'cm-kv-key' }));
    const valueStart = from + colonIdx + 1;
    if (valueStart < line.to) {
      builder.add(valueStart, line.to, Decoration.mark({ class: 'cm-kv-value' }));
    }
  }
  return builder.finish();
}

const kvHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildKvDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) {
        this.decorations = buildKvDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations }
);

function isDarkTheme(themeMode: 'dark' | 'light' | 'system'): boolean {
  return themeMode === 'system'
    ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
    : themeMode === 'dark';
}

function buildLanguageExtensions(language: CodeViewerLanguage, isDark: boolean): Extension[] {
  const isCodeLang = language !== 'text' && language !== 'http' && language !== 'kv';
  const ext: Extension[] = [];
  if (isCodeLang) {
    ext.push(foldGutter());
    ext.push(isDark ? oneDark : syntaxHighlighting(defaultHighlightStyle));
  }
  if (language === 'json') ext.push(json());
  else if (language === 'xml') ext.push(xml());
  else if (language === 'html') ext.push(html());
  else if (language === 'js' || language === 'php') ext.push(javascript());
  else if (language === 'python') ext.push(python());
  else if (language === 'go') ext.push(StreamLanguage.define(goMode));
  else if (language === 'java') ext.push(StreamLanguage.define(javaMode));
  else if (language === 'kotlin') ext.push(StreamLanguage.define(kotlinMode));
  else if (language === 'c') ext.push(StreamLanguage.define(cMode));
  else if (language === 'shell') ext.push(StreamLanguage.define(shellMode));
  else if (language === 'proto') ext.push(StreamLanguage.define(protobufMode));
  else if (language === 'http') ext.push(httpHighlighter);
  else if (language === 'kv') ext.push(kvHighlighter);
  return ext;
}

export const CodeViewer: React.FC<CodeViewerProps> = ({
  value,
  language = 'text',
  readOnly = true,
  wrap = true,
  searchable = false,
  themeMode,
  onChange,
  onCursorChange,
  cursorAtEnd = false,
  onViewReady,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const langCompartmentRef = useRef(new Compartment());
  const wrapCompartmentRef = useRef(new Compartment());
  const languageRef = useRef(language);
  const wrapRef = useRef(wrap);
  languageRef.current = language;
  wrapRef.current = wrap;
  const onChangeRef = useRef(onChange);
  const onCursorChangeRef = useRef(onCursorChange);
  const onViewReadyRef = useRef(onViewReady);
  onChangeRef.current = onChange;
  onCursorChangeRef.current = onCursorChange;
  onViewReadyRef.current = onViewReady;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const isDark = isDarkTheme(themeMode);
    const extensions: Extension[] = [
      lineNumbers(),
      EditorView.editable.of(!readOnly),
      EditorState.readOnly.of(readOnly),
      langCompartmentRef.current.of(buildLanguageExtensions(languageRef.current, isDark)),
      wrapCompartmentRef.current.of(wrapRef.current ? EditorView.lineWrapping : []),
    ];

    if (searchable) {
      extensions.push(search(), highlightSelectionMatches(), keymap.of(searchKeymap));
    }

    extensions.push(
      EditorView.theme(
        {
          '&': {
            height: '100%',
            fontSize: 'var(--fs-base)',
            fontFamily: 'var(--font-mono)',
            backgroundColor: 'var(--bg-panel) !important',
            color: 'var(--text-primary)',
          },
          '.cm-scroller': {
            overflow: 'auto',
            fontFamily: 'var(--font-mono)',
            lineHeight: '1.55',
            backgroundColor: 'var(--bg-panel) !important',
          },
          '.cm-content': {
            padding: '6px 0',
            caretColor: 'var(--text-primary)',
          },
          '.cm-line': {
            padding: '0 10px 0 6px',
          },
          '.cm-gutters': {
            backgroundColor: 'var(--bg-panel) !important',
            color: 'var(--text-muted)',
            borderRight: 'none !important',
            minWidth: '32px',
          },
          '.cm-lineNumbers .cm-gutterElement': {
            padding: '0 10px 0 8px',
            minWidth: '28px',
            fontSize: 'var(--fs-sm)',
          },
          '.cm-activeLine': {
            backgroundColor: readOnly
              ? 'transparent !important'
              : isDark
                ? 'rgba(255,255,255,0.035)'
                : 'rgba(0,0,0,0.03)',
          },
          '.cm-activeLineGutter': {
            backgroundColor: 'transparent !important',
            color: 'var(--text-muted)',
          },
          '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
            backgroundColor: isDark ? 'rgba(234, 178, 66, 0.25) !important' : 'rgba(59, 130, 246, 0.2) !important',
          },
          '.cm-http-proto': {
            color: isDark ? '#4eb5f5' : '#0369a1',
          },
          '.cm-http-method': {
            color: isDark ? '#eab242' : '#d97706',
          },
          '.cm-http-path': {
            color: isDark ? '#4eb5f5' : '#2563eb',
          },
          '.cm-http-status-2xx': {
            color: isDark ? '#6ac26e' : '#16a34a',
          },
          '.cm-http-status-3xx': {
            color: isDark ? '#4eb5f5' : '#2563eb',
          },
          '.cm-http-status-4xx': {
            color: isDark ? '#eab242' : '#d97706',
          },
          '.cm-http-status-5xx': {
            color: isDark ? '#ef5b78' : '#dc2626',
          },
          '.cm-http-header-key': {
            color: isDark ? '#74c476' : '#15803d',
          },
          '.cm-kv-key': {
            color: isDark ? '#e06c75' : '#c0264b',
          },
          '.cm-kv-value': {
            color: isDark ? '#98c379' : '#15803d',
          },
          '.cm-kv-comment': {
            color: 'var(--text-muted)',
          },
        },
        { dark: isDark }
      )
    );

    extensions.push(
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !readOnly && onChangeRef.current) {
          onChangeRef.current(update.state.doc.toString());
        }
        if ((update.selectionSet || update.docChanged) && onCursorChangeRef.current) {
          const { line, col } = cursorPos(update.state);
          onCursorChangeRef.current(line, col);
        }
      })
    );

    const doc = value || '';
    const state = EditorState.create({
      doc,
      selection: cursorAtEnd
        ? EditorSelection.cursor(doc.length)
        : EditorSelection.cursor(0),
      extensions,
    });

    const view = new EditorView({ state, parent: el });
    viewRef.current = view;
    onViewReadyRef.current?.(view);
    if (onCursorChangeRef.current) {
      const { line, col } = cursorPos(view.state);
      onCursorChangeRef.current(line, col);
    }

    return () => {
      view.destroy();
      viewRef.current = null;
      onViewReadyRef.current?.(null);
    };
  }, [readOnly, searchable, themeMode, cursorAtEnd]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const isDark = isDarkTheme(themeMode);
    view.dispatch({
      effects: [
        langCompartmentRef.current.reconfigure(buildLanguageExtensions(language, isDark)),
        wrapCompartmentRef.current.reconfigure(wrap ? EditorView.lineWrapping : []),
      ],
    });
  }, [language, wrap, themeMode]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== (value || '')) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value || '' },
      });
    }
  }, [value]);

  return (
    <Box
      ref={hostRef}
      sx={{ userSelect: 'text' , width: '100%', height: '100%', minHeight: 0, overflow: 'hidden' }} />
  );
};
