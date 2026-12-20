import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React from 'react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAppStore } from '../../store/appStore';
import { AskableModal, AskableModalActionButton, Scrollbar } from '../ui';

export { ScriptManagerModal, ScriptModal } from './ScriptModals';

export const InfoModal: React.FC = () => {
  const info = useWorkspaceStore((s) => s.infoModal);
  const close = useWorkspaceStore((s) => s.closeInfo);
  const showToast = useAppStore((s) => s.showToast);
  if (!info) return null;
  const text = info.lines.join('\n');
  return (
    <AskableModal
      open
      onOpenChange={(v) => !v && close()}
      title={info.title}
      width={520}
      footerRight={<AskableModalActionButton onClick={close}>关闭</AskableModalActionButton>}
    >
      <Scrollbar defer={false} sx={{ maxHeight: '360px' }}>
        <Box
          component="pre"
          sx={{
            fontFamily: 'var(--font-mono)',
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'pre-wrap',
            fontSize: 'var(--fs-base)',
            lineHeight: '1.25rem',
            color: 'var(--text-primary)',
            m: 0,
          }}
        >
          {text}
        </Box>
      </Scrollbar>
      {info.copyable && (
        <ButtonBase
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(text);
            showToast('内容已复制');
          }}
          sx={{ mt: '0.5rem', cursor: 'pointer', fontSize: 'var(--fs-sm)', color: 'var(--accent)' }}
        >
          复制内容
        </ButtonBase>
      )}
    </AskableModal>
  );
};
