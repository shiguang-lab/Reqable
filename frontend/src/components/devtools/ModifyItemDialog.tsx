import { ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowDownUp, Eye } from 'lucide-react';
import { useAppStore } from '../../store/appStore';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui';
import { CodeViewer } from './CodeViewer';
import type { RewriteModifyItem, RewriteModifyType } from '../../types/models';
import { Scrollbar } from '../ui/scrollbar';

interface ModifyTypeMeta {
  type: number;
  label: string;
}

export const MODIFY_TYPES: ModifyTypeMeta[] = [
  { type: 0, label: '修改数据' },
  { type: 1, label: '新增参数' },
  { type: 2, label: '修改参数' },
  { type: 3, label: '删除参数' },
  { type: 4, label: '新增头部' },
  { type: 5, label: '修改头部' },
  { type: 6, label: '删除头部' },
];

export const modifyTypeLabel = (type: number) => MODIFY_TYPES.find((m) => m.type === type)?.label ?? '修改数据';

const hasMatchPair = (type: number) => type === 0 || type === 2 || type === 5;
const hasNameValue = (type: number) => type === 1 || type === 4;
const hasRemovePair = (type: number) => type === 3 || type === 6;

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function applyMatchText(source: string, pattern: string, replacement: string, regex: boolean, caseSensitive: boolean) {
  if (!pattern) return source;
  if (regex) {
    try {
      return source.replace(new RegExp(pattern, caseSensitive ? 'g' : 'gi'), replacement);
    } catch {
      return '正则表达式无效';
    }
  }
  if (caseSensitive) return source.split(pattern).join(replacement);
  return source.replace(new RegExp(escapeRegExp(pattern), 'gi'), replacement);
}

const ToggleChip: React.FC<{ active: boolean; label: string; title: string; onClick: () => void }> = ({
  active,
  label,
  title,
  onClick,
}) => (
  <ButtonBase
    type="button"
    title={title}
    onClick={onClick}
    sx={[{ cursor: 'pointer', borderRadius: '3px', px: '0.25rem', py: '1px', fontSize: 'var(--fs-sm)', fontWeight: 600, transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, active ? { backgroundColor: 'var(--accent)', color: '#ffffff' } : { color: 'var(--warn-yellow)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }]}
  >
    {label}
  </ButtonBase>
);

export const ModifyItemDialog: React.FC<{
  open: boolean;
  initial: RewriteModifyItem | null;
  onClose: () => void;
  onDone: (item: RewriteModifyItem) => void;
}> = ({ open, initial, onClose, onDone }) => {
  const prefs = useAppStore((s) => s.prefs);
  const [type, setType] = useState(0);
  const [pattern, setPattern] = useState('');
  const [replacement, setReplacement] = useState('');
  const [regex, setRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [pattern1, setPattern1] = useState('');
  const [regex1, setRegex1] = useState(false);
  const [caseSensitive1, setCaseSensitive1] = useState(false);
  const [pattern2, setPattern2] = useState('');
  const [regex2, setRegex2] = useState(false);
  const [caseSensitive2, setCaseSensitive2] = useState(false);
  const [sample, setSample] = useState('');

  useEffect(() => {
    if (!open) return;
    const m = initial?.modify;
    setType(initial?.type ?? 0);
    setPattern(m?.pattern ?? '');
    setReplacement(m?.replacement ?? '');
    setRegex(Boolean(m?.regex));
    setCaseSensitive(Boolean(m?.caseSensitive));
    setName(m?.name ?? '');
    setValue(m?.value ?? '');
    setPattern1(m?.pattern1 ?? '');
    setRegex1(Boolean(m?.regex1));
    setCaseSensitive1(Boolean(m?.caseSensitive1));
    setPattern2(m?.pattern2 ?? '');
    setRegex2(Boolean(m?.regex2));
    setCaseSensitive2(Boolean(m?.caseSensitive2));
    setSample('');
  }, [open, initial]);

  const valid = useMemo(() => {
    if (hasMatchPair(type)) return pattern.trim().length > 0;
    if (hasNameValue(type)) return name.trim().length > 0;
    return pattern1.trim().length > 0 || pattern2.trim().length > 0;
  }, [type, pattern, name, pattern1, pattern2]);

  const preview = useMemo(() => {
    if (!hasMatchPair(type) || !sample) return '';
    return applyMatchText(sample, pattern, replacement, regex, caseSensitive);
  }, [type, sample, pattern, replacement, regex, caseSensitive]);

  if (!open) return null;

  const submit = () => {
    if (!valid) return;
    onDone({
      id: initial?.id ?? `mod_${Date.now()}`,
      type: type as RewriteModifyType,
      isEnabled: initial?.isEnabled ?? true,
      modify: {
        name,
        value,
        pattern,
        replacement,
        regex,
        caseSensitive,
        pattern1,
        regex1,
        caseSensitive1,
        pattern2,
        regex2,
        caseSensitive2,
      },
    });
  };

  const matchBlock = (
    label: string,
    placeholder: string,
    val: string,
    setVal: (v: string) => void,
    isRegex: boolean,
    setIsRegex: (v: boolean) => void,
    isCase: boolean,
    setIsCase: (v: boolean) => void,
    required: boolean
  ) => (
    <Box>
      <Box sx={{ mb: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
          {label} {required && <Box component="span" sx={{ color: '#f87171' }}>*</Box>}
        </Box>
        <Box component="span" sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>正则{isRegex ? '已启用' : '已禁用'}</Box>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'stretch', gap: '0.375rem' }}>
        <Input value={val} onChange={(e) => setVal(e.target.value)} placeholder={placeholder} sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', minWidth: 0, flex: '1 1 0%' }} />
        <Box sx={{ display: 'flex', flexShrink: 0, alignItems: 'center', gap: '0.125rem', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.25rem' }}>
          <ToggleChip active={isCase} label="Aa" title="区分大小写" onClick={() => setIsCase(!isCase)} />
          <ToggleChip active={isRegex} label=".*" title="启用正则表达式" onClick={() => setIsRegex(!isRegex)} />
        </Box>
      </Box>
    </Box>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent hideClose sx={{ height: 'min(560px,86vh)', width: 'min(620px,92vw)' }}>
        <DialogHeader sx={{ justifyContent: 'center' }}>
          <DialogTitle>添加规则</DialogTitle>
        </DialogHeader>

        <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column', gap: '0.75rem', px: '1rem', py: '0.75rem' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Box component="span" sx={{ width: '28px', flexShrink: 0, fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>类型</Box>
            <Select value={String(type)} onValueChange={(v) => setType(Number(v))}>
              <SelectTrigger sx={{ height: '1.75rem', width: '160px' }}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODIFY_TYPES.map((m) => (
                  <SelectItem key={m.type} value={String(m.type)}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Box>

          {hasMatchPair(type) &&
            matchBlock('匹配', type === 2 ? 'abc=123' : 'foo', pattern, setPattern, regex, setRegex, caseSensitive, setCaseSensitive, true)}

          {hasMatchPair(type) && (
            <Box>
              <Box sx={{ mb: '0.25rem', display: 'block', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>替换为</Box>
              <Input value={replacement} onChange={(e) => setReplacement(e.target.value)} placeholder="替换值" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }} />
            </Box>
          )}

          {hasNameValue(type) &&
            matchBlock('名称', type === 4 ? 'Content-Type' : 'foo', name, setName, false, () => {}, false, () => {}, true)}

          {hasNameValue(type) && (
            <Box>
              <Box sx={{ mb: '0.25rem', display: 'block', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>值</Box>
              <Input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={type === 4 ? 'application/json' : 'bar'}
                sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}
              />
            </Box>
          )}

          {hasRemovePair(type) && (
            <>
              {matchBlock('名称匹配', '空输入表示匹配全部', pattern1, setPattern1, regex1, setRegex1, caseSensitive1, setCaseSensitive1, false)}
              {matchBlock('值匹配', '空输入表示匹配全部', pattern2, setPattern2, regex2, setRegex2, caseSensitive2, setCaseSensitive2, false)}
            </>
          )}

          <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column' }}>
            <Box sx={{ mb: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>{hasMatchPair(type) ? '测试数据' : '预览'}</Box>
              {hasMatchPair(type) && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <Button variant="ghost" size="icon-sm" title="排序" onClick={() => setSample((t) => t.split('\n').sort().join('\n'))}>
                    <ArrowDownUp size={ICON_SM} style={{ color: 'var(--warn-yellow)' }} />
                  </Button>
                  <Button variant="ghost" size="icon-sm" title="预览" onClick={() => setSample((t) => t)}>
                    <Eye size={ICON_SM} />
                  </Button>
                </Box>
              )}
            </Box>
            <Box sx={{ position: 'relative', display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column', overflow: 'hidden', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }}>
              {hasMatchPair(type) ? (
                <>
                  <CodeViewer value={sample} language="text" readOnly={false} themeMode={prefs.themeMode} onChange={setSample} />
                  {!sample && (
                    <Box component="span" sx={{ pointerEvents: 'none', position: 'absolute', left: '34px', top: '3px', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>
                      输入待匹配数据
                    </Box>
                  )}
                </>
              ) : (
                <Box sx={{ display: 'flex', flex: '1 1 0%', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>预览不可用</Box>
              )}
            </Box>
            {preview && (
              <Scrollbar defer={false} sx={{ mt: '0.25rem', maxHeight: '70px', flexShrink: 0, borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.5rem', py: '0.25rem' }}>
                <Box component="span" sx={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>预览结果</Box>
                <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'pre-wrap', fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}>{preview}</Box>
              </Scrollbar>
            )}
          </Box>
        </Box>

        <Box sx={{ display: 'flex', height: '44px', flexShrink: 0, alignItems: 'center', gap: '0.5rem', borderTop: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', px: '1rem' }}>
          {!valid && (
            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: 'var(--fs-sm)', color: '#f87171' }}>
              <AlertCircle size={ICON_SM} />
              无效配置
            </Box>
          )}
          <Box sx={{ flex: '1 1 0%' }} />
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button disabled={!valid} onClick={submit}>
            完成
          </Button>
        </Box>
      </DialogContent>
    </Dialog>
  );
};
