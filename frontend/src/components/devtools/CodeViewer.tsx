import Box from '@mui/material/Box';
import React, { useEffect, useRef } from 'react';
import { EditorState, RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  lineNumbers,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { foldGutter, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';

interface CodeViewerProps {
  value: string;
  language?: 'json' | 'xml' | 'html' | 'js' | 'http' | 'text';
  readOnly?: boolean;
  wrap?: boolean;
  themeMode: 'dark' | 'light';
  onChange?: (next: string) => void;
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

export const CodeViewer: React.FC<CodeViewerProps> = ({
  value,
  language = 'text',
  readOnly = true,
  wrap = true,
  themeMode,
  onChange,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const isDark = themeMode === 'dark';
    const isCodeLang = language !== 'text' && language !== 'http';
    const extensions = [
      lineNumbers(),
      ...(isCodeLang ? [foldGutter()] : []),
      EditorView.editable.of(!readOnly),
      EditorState.readOnly.of(readOnly),
    ];

    if (wrap) {
      extensions.push(EditorView.lineWrapping);
    }

    if (isCodeLang) {
      if (isDark) {
        extensions.push(oneDark);
      } else {
        extensions.push(syntaxHighlighting(defaultHighlightStyle));
      }
    }

    if (language === 'json') extensions.push(json());
    else if (language === 'xml') extensions.push(xml());
    else if (language === 'html') extensions.push(html());
    else if (language === 'js') extensions.push(javascript());
    else if (language === 'http') extensions.push(httpHighlighter);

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
        },
        { dark: isDark }
      )
    );

    if (!readOnly) {
      extensions.push(
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChangeRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        })
      );
    }

    const state = EditorState.create({
      doc: value || '',
      extensions,
    });

    const view = new EditorView({ state, parent: el });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [language, readOnly, wrap, themeMode]);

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
