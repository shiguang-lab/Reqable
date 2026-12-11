import 'overlayscrollbars/overlayscrollbars.css';

import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';
import type { EventListener, OverlayScrollbars } from 'overlayscrollbars';
import {
  OverlayScrollbarsComponent,
  type OverlayScrollbarsComponentProps,
  type OverlayScrollbarsComponentRef,
} from 'overlayscrollbars-react';
import {
  forwardRef,
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';

type OsOptions = NonNullable<OverlayScrollbarsComponentProps['options']>;
type OsEvents = Exclude<OverlayScrollbarsComponentProps['events'], false | null | undefined>;

export interface ScrollbarProps
  extends Omit<OverlayScrollbarsComponentProps, 'ref' | 'options' | 'events' | 'children'> {
  children?: ReactNode;
  sx?: SxProps<Theme>;
  className?: string;
  style?: CSSProperties;
  scrollRef?: Ref<OverlayScrollbarsComponentRef | null>;
  scrollX?: boolean;
  scrollY?: boolean;
  options?: OsOptions;
  events?: OsEvents;
  defer?: boolean;
}

const DEFAULT_OPTIONS: OsOptions = {
  scrollbars: {
    autoHide: 'leave',
    autoHideDelay: 300,
    theme: 'os-theme-askable',
  },
};

function assignRef<T>(ref: Ref<T> | undefined, value: T) {
  if (typeof ref === 'function') {
    ref(value);
  } else if (ref) {
    (ref as { current: T }).current = value;
  }
}

/**
 * Custom scrollbar matching Plasmic / @shiguang2 Scrollbar (OverlayScrollbars).
 * `ref` points at the OS viewport element (useful for virtual lists).
 */
export const Scrollbar = forwardRef<HTMLElement, ScrollbarProps>(function Scrollbar(
  {
    children,
    events,
    options,
    scrollRef,
    scrollX = true,
    scrollY = true,
    defer = true,
    sx,
    className,
    style,
    ...rest
  },
  viewportRef
) {
  const componentRef = useRef<OverlayScrollbarsComponentRef | null>(null);

  const resolvedOptions = useMemo<OsOptions>(() => {
    const optionValues = options || {};
    return {
      ...DEFAULT_OPTIONS,
      ...optionValues,
      overflow: {
        x: scrollX ? 'scroll' : 'hidden',
        y: scrollY ? 'scroll' : 'hidden',
        ...optionValues.overflow,
      },
      scrollbars: {
        ...DEFAULT_OPTIONS.scrollbars,
        ...optionValues.scrollbars,
      },
    };
  }, [options, scrollX, scrollY]);

  const resolvedEvents = useMemo<OsEvents>(() => {
    const eventValues: OsEvents = { ...(events || {}) };
    const initialized = eventValues.initialized;
    const assignViewport: EventListener<'initialized'> = (instance: OverlayScrollbars) => {
      assignRef(viewportRef, instance.elements().viewport);
    };

    if (Array.isArray(initialized)) {
      eventValues.initialized = [...initialized, assignViewport];
    } else if (initialized) {
      eventValues.initialized = [initialized, assignViewport];
    } else {
      eventValues.initialized = assignViewport;
    }

    return eventValues;
  }, [events, viewportRef]);

  useEffect(() => {
    assignRef(scrollRef, componentRef.current);
    const viewport =
      componentRef.current?.osInstance()?.elements().viewport ?? null;
    assignRef(viewportRef, viewport);
    return () => {
      assignRef(scrollRef, null);
      assignRef(viewportRef, null);
    };
  }, [scrollRef, viewportRef]);

  return (
    <Box
      className={className}
      sx={[
        {
          minHeight: 0,
          minWidth: 0,
          '& > [data-overlayscrollbars-initialize]': {
            height: '100%',
            width: '100%',
          },
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
      style={style}
    >
      <OverlayScrollbarsComponent
        ref={componentRef}
        defer={defer}
        events={resolvedEvents}
        options={resolvedOptions}
        style={{ height: '100%', width: '100%' }}
        {...rest}
      >
        {children}
      </OverlayScrollbarsComponent>
    </Box>
  );
});

Scrollbar.displayName = 'Scrollbar';
export default Scrollbar;
