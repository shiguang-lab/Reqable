import Box from '@mui/material/Box';
import { Checkbox } from '../ui/checkbox';
import { TextArea, TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useState } from 'react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAppStore } from '../../store/appStore';
import { api } from '../../services/api';
import { AskableModal, AskableModalActionButton,
  Scrollbar,
} from '../ui';
import type { ScriptRule } from '../../types/models';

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
      <Scrollbar defer={false} sx={{ maxHeight: '360px' }}><Box component="pre" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'pre-wrap', fontSize: 'var(--fs-base)', lineHeight: '1.25rem', color: 'var(--text-primary)', m: 0 }}>
        {text}
      </Box></Scrollbar>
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

export const ScriptModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.scriptModalOpen);
  const draft = useWorkspaceStore((s) => s.scriptDraft);
  const close = useWorkspaceStore((s) => s.closeScriptModal);
  const openEditor = useWorkspaceStore((s) => s.openScriptModal);
  const scripts = useWorkspaceStore((s) => s.scripts);
  const saveScript = useWorkspaceStore((s) => s.saveScript);
  const deleteScript = useWorkspaceStore((s) => s.deleteScript);
  const enabled = useWorkspaceStore((s) => s.scriptEnabled);
  const setEnabled = useWorkspaceStore((s) => s.setScriptEnabled);
  const env = useWorkspaceStore((s) => s.scriptEnv);
  const showToast = useAppStore((s) => s.showToast);
  const [validation, setValidation] = useState('');

  useEffect(() => {
    if (open && !env) {
      void useWorkspaceStore.getState().loadWorkspace();
    }
  }, [open, env]);

  if (!open || !draft) return null;

  const patch = (p: Partial<ScriptRule>) => useWorkspaceStore.setState({ scriptDraft: { ...draft, ...p } });

  return (
    <AskableModal
      open
      onOpenChange={(v) => !v && close()}
      title="脚本环境"
      width={720}
      height={560}
      bodySx={{ p: 0 }}
      footerLeft={
        <Box sx={[{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.375rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', ml: '-5px' }, { accentColor: 'var(--accent)' }, { height: '1.75rem', cursor: 'pointer', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', px: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }]}>
          <Checkbox checked={enabled} onCheckedChange={(v) => void setEnabled(v)} sx={{ ml: 0 }} />
          启用脚本拦截
        </Box>
      }
      footerRight={
        <>
          <ButtonBase
            type="button"
            onClick={async () => {
              const res = await api.validateScript(draft.code);
              setValidation(res.message);
              showToast(res.ok ? '脚本语法检查通过' : '脚本语法检查失败');
            }}
            
          >
            检查语法
          </ButtonBase>
          <AskableModalActionButton onClick={() => void saveScript(draft)}>保存</AskableModalActionButton>
        </>
      }
    >
      <Box sx={{ display: 'flex', height: '100%', minHeight: 0 }}>
        <Scrollbar scrollX={false} defer={false} sx={{ width: '190px', flexShrink: 0, borderRight: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', p: '0.375rem' }}>
          <ButtonBase type="button" onClick={() => openEditor()} sx={{ mb: '0.25rem', width: '100%', cursor: 'pointer', borderRadius: '0.25rem', px: '0.5rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--accent)' }}>+ 新建脚本</ButtonBase>
          {scripts.map((rule) => (
            <Box key={rule.id} sx={{ display: 'flex', alignItems: 'center', borderRadius: '0.25rem', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}>
              <ButtonBase type="button" onClick={() => openEditor(rule)} sx={{ minWidth: 0, flex: '1 1 0%', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', px: '0.5rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)' }}>
                {rule.name}
              </ButtonBase>
              <ButtonBase type="button" onClick={() => void deleteScript(rule.id)} sx={{ cursor: 'pointer', px: '0.25rem', color: 'var(--text-muted)', opacity: 0.0, '.group:hover &': { opacity: 1.0 } }}>×</ButtonBase>
            </Box>
          ))}
          <Box sx={{ mt: '1rem', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', p: '0.5rem', fontSize: 'var(--fs-xs)', lineHeight: '1rem', color: 'var(--text-muted)' }}>
            <Box>{env?.available ? env.version : 'Python 3 不可用'}</Box>
            <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', wordBreak: 'break-all' }}>{env?.pythonPath}</Box>
            <Box sx={{ mt: '0.25rem' }}>{env?.message}</Box>
          </Box>
        </Scrollbar>
        <Box sx={{ display: 'flex', minWidth: 0, flex: '1 1 0%', flexDirection: 'column', gap: '0.5rem', p: '0.75rem' }}>
          <Box sx={{ display: 'flex', gap: '0.5rem' }}>
            <TextInput value={draft.name} onChange={(e) => patch({ name: e.target.value })} placeholder="规则名称" sx={{ height: '1.75rem', width: '160px', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.5rem', fontSize: 'var(--fs-base)', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }} />
            <TextInput value={draft.url} onChange={(e) => patch({ url: e.target.value })} placeholder="URL 匹配，* 表示全部" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', flex: '1 1 0%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.5rem', fontSize: 'var(--fs-base)', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }} />
          </Box>
          <Box sx={{ display: 'flex', gap: '0.75rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
            <Box sx={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', ml: '-5px' }}><Checkbox checked={draft.onRequest} onCheckedChange={(v) => patch({ onRequest: v })} sx={{ ml: 0 }} />请求阶段</Box>
            <Box sx={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', ml: '-5px' }}><Checkbox checked={draft.onResponse} onCheckedChange={(v) => patch({ onResponse: v })} sx={{ ml: 0 }} />响应阶段</Box>
            <Box sx={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', ml: '-5px' }}><Checkbox checked={draft.wildcard} onCheckedChange={(v) => patch({ wildcard: v })} sx={{ ml: 0 }} />通配符</Box>
            <Box sx={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', ml: '-5px' }}><Checkbox checked={draft.enabled} onCheckedChange={(v) => patch({ enabled: v })} sx={{ ml: 0 }} />启用</Box>
          </Box>
          <TextArea
            value={draft.code}
            onChange={(e) => patch({ code: e.target.value })}
            spellCheck={false}
            sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', minHeight: 0, flex: '1 1 0%', resize: 'none', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', p: '0.625rem', fontSize: 'var(--fs-base)', lineHeight: '1.25rem', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }}
          />
          {validation && <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>{validation}</Box>}
          <Box sx={{ fontSize: 'var(--fs-xs)', lineHeight: '1rem', color: 'var(--text-muted)' }}>
            脚本接收 JSON 上下文（stage/method/url/headers/body），可直接修改 ctx 或定义 handle(ctx) 返回修改后的上下文。body 使用 Base64 编码。
          </Box>
        </Box>
      </Box>
    </AskableModal>
  );
};
