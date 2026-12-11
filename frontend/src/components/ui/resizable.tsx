import * as React from 'react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import type { CSSProperties } from 'react';
import {
  CURSOR_COL_RESIZE,
  CURSOR_RESIZE_DOWN,
  CURSOR_RESIZE_LEFT,
  CURSOR_RESIZE_RIGHT,
  CURSOR_RESIZE_UP,
  CURSOR_ROW_RESIZE,
} from '../../lib/cursors';

export const ResizablePanelGroup: React.FC<React.ComponentProps<typeof Group>> = ({
  style,
  ...props
}) => (
  <Group
    disableCursor
    style={{
      display: 'flex',
      height: '100%',
      width: '100%',
      minHeight: 0,
      minWidth: 0,
      ...style,
    }}
    {...props}
  />
);

export const ResizablePanel = Panel;

function computeHandleCursor(
  el: HTMLElement | null,
  orientation: 'horizontal' | 'vertical'
): string {
  const fallback = orientation === 'vertical' ? CURSOR_ROW_RESIZE : CURSOR_COL_RESIZE;
  if (!el) return fallback;
  const now = Number(el.getAttribute('aria-valuenow'));
  const min = Number(el.getAttribute('aria-valuemin'));
  const max = Number(el.getAttribute('aria-valuemax'));
  if (!Number.isFinite(now) || !Number.isFinite(min) || !Number.isFinite(max)) {
    return fallback;
  }
  const atMin = now <= min + 0.5;
  const atMax = now >= max - 0.5;
  if (atMin && atMax) return 'default';
  if (orientation === 'vertical') {
    if (atMin) return CURSOR_RESIZE_DOWN;
    if (atMax) return CURSOR_RESIZE_UP;
    return CURSOR_ROW_RESIZE;
  }
  if (atMin) return CURSOR_RESIZE_RIGHT;
  if (atMax) return CURSOR_RESIZE_LEFT;
  return CURSOR_COL_RESIZE;
}

export const ResizableHandle: React.FC<
  React.ComponentProps<typeof Separator> & { orientation?: 'horizontal' | 'vertical' }
> = ({ className, orientation = 'horizontal', style, ...props }) => {
  const [cursor, setCursor] = React.useState<string>(() =>
    orientation === 'vertical' ? 'row-resize' : 'col-resize'
  );
  const draggingRef = React.useRef(false);
  const elRef = React.useRef<HTMLDivElement | null>(null);

  const syncCursor = React.useCallback(() => {
    const next = computeHandleCursor(elRef.current, orientation);
    setCursor(next);
    if (draggingRef.current) {
      document.body.style.setProperty('--active-resize-cursor', next);
    }
  }, [orientation]);

  React.useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    syncCursor();
    const observer = new MutationObserver(() => syncCursor());
    observer.observe(el, {
      attributes: true,
      attributeFilter: ['aria-valuenow', 'aria-valuemin', 'aria-valuemax'],
    });
    return () => {
      observer.disconnect();
      if (draggingRef.current) {
        document.body.classList.remove('force-resize-cursor');
        document.body.style.removeProperty('--active-resize-cursor');
      }
    };
  }, [syncCursor]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    const next = computeHandleCursor(elRef.current, orientation);
    document.body.style.setProperty('--active-resize-cursor', next);
    document.body.classList.add('force-resize-cursor');
    const onUp = () => {
      draggingRef.current = false;
      document.body.classList.remove('force-resize-cursor');
      document.body.style.removeProperty('--active-resize-cursor');
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    props.onPointerDown?.(e);
  };

  return (
    <Separator
      elementRef={elRef}
      onPointerEnter={syncCursor}
      onPointerDown={handlePointerDown}
      style={{ cursor, ...style }}
      className={
        orientation === 'vertical'
          ? 'askable-resizable-handle askable-resizable-handle--horizontal'
          : 'askable-resizable-handle askable-resizable-handle--vertical'
      }
      {...props}
    />
  );
};
