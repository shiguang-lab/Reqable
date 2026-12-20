import Box from '@mui/material/Box';
import React, { useEffect } from 'react';
import { useAppStore } from '../../store/appStore';
import { TrafficInspector } from './TrafficInspector';

/**
 * Native secondary-window shell for「查看 → 新窗口打开」.
 * Title bar matches the main window (30px chrome + centered title).
 */
export const DetailWindow: React.FC<{ recordId: string }> = ({ recordId }) => {
  const init = useAppStore((s) => s.init);
  const selectRecord = useAppStore((s) => s.selectRecord);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const initialized = useAppStore((s) => s.initialized);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (!initialized || !recordId) return;
    setInspectorOpen(true);
    void selectRecord(recordId, true);
  }, [initialized, recordId, selectRecord, setInspectorOpen]);

  return (
    <Box
      sx={{
        height: '100vh',
        width: '100vw',
        overflow: 'hidden',
        backgroundColor: 'var(--bg-chrome)',
        color: 'var(--text-primary)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* 30px macOS titlebar matching main window */}
      <Box
        className="askable-drag"
        sx={{
          cursor: 'default',
          display: 'flex',
          height: '30px',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          borderBottomWidth: '0.5px',
          borderBottomStyle: 'solid',
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-chrome)',
          fontSize: 'var(--fs-lg)',
          fontWeight: 500,
          color: 'var(--text-primary)',
        }}
      >
        <Box component="span" sx={{ pointerEvents: 'none' }}>
          Askable — 详情
        </Box>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, backgroundColor: 'var(--bg-panel)' }}>
        <TrafficInspector standalone />
      </Box>
    </Box>
  );
};
