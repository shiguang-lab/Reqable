import { ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import React, { useState } from 'react';
import { Plus, Send, Trash2 } from 'lucide-react';
import { useAppStore, type RestTabState } from '../../store/appStore';
import { formatBytes, ProtocolPill, StatusPill } from '../atoms/Badges';
import {
  Button,
  Input,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../ui';
import { CodeViewer } from './CodeViewer';

export const RestView: React.FC<{ tab: RestTabState }> = ({ tab }) => {
  const updateRestTab = useAppStore((s) => s.updateRestTab);
  const sendRestTab = useAppStore((s) => s.sendRestTab);
  const prefs = useAppStore((s) => s.prefs);

  const [reqSubTab, setReqSubTab] = useState('headers');
  const [respSubTab, setRespSubTab] = useState('body');

  const addHeader = () => {
    updateRestTab(tab.id, { headers: [...tab.headers, { key: '', value: '' }] });
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
      {/* URL Bar */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderBottom: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', px: '0.625rem', py: '0.5rem' }}>
        <Select value={tab.method} onValueChange={(m) => updateRestTab(tab.id, { method: m })}>
          <SelectTrigger sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '2rem', width: '104px', fontWeight: 700 }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'].map((m) => (
              <SelectItem key={m} value={m} sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Input
          value={tab.url}
          onChange={(e) => updateRestTab(tab.id, { url: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void sendRestTab(tab.id);
          }}
          placeholder="https://httpbin.org/get"
          sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '2rem', flex: '1 1 0%', fontSize: 'var(--fs-base)' }}
        />

        <Button
          size="lg"
          disabled={tab.loading}
          onClick={() => void sendRestTab(tab.id)}
        >
          <Send size={ICON_SM} />
          <Box component="span">{tab.loading ? '发送中...' : '发送'}</Box>
        </Button>
      </Box>

      {/* Request / Response Split */}
      <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
        <ResizablePanelGroup orientation="horizontal">
          <ResizablePanel defaultSize="48%" minSize={220}>
            <Tabs value={reqSubTab} onValueChange={setReqSubTab} sx={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
              <Box sx={{ display: 'flex', height: '2rem', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel-alt)', px: '0.625rem' }}>
                <TabsList>
                  <TabsTrigger value="headers">请求头({tab.headers.length})</TabsTrigger>
                  <TabsTrigger value="body">请求体</TabsTrigger>
                </TabsList>
                {reqSubTab === 'headers' && (
                  <Button
                    variant="ghost"
                    size="xs"
                    sx={{ color: 'var(--accent)', '&:hover': { color: 'var(--accent)' } }}
                    onClick={addHeader}
                  >
                    <Plus size={ICON_SM} /> 添加
                  </Button>
                )}
              </Box>

              <TabsContent value="headers" sx={{ overflowY: 'auto', p: '0.5rem' }}>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                  {tab.headers.map((h, i) => (
                    <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                      <Input
                        value={h.key}
                        onChange={(e) => {
                          const next = [...tab.headers];
                          next[i] = { ...next[i], key: e.target.value };
                          updateRestTab(tab.id, { headers: next });
                        }}
                        placeholder="Key"
                        sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '26px', flex: '1 1 0%' }}
                      />
                      <Input
                        value={h.value}
                        onChange={(e) => {
                          const next = [...tab.headers];
                          next[i] = { ...next[i], value: e.target.value };
                          updateRestTab(tab.id, { headers: next });
                        }}
                        placeholder="Value"
                        sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '26px', flex: '1 1 0%' }}
                      />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() =>
                          updateRestTab(tab.id, {
                            headers: tab.headers.filter((_, idx) => idx !== i),
                          })
                        }
                      >
                        <Trash2 size={ICON_SM} />
                      </Button>
                    </Box>
                  ))}
                </Box>
              </TabsContent>

              <TabsContent value="body">
                <CodeViewer
                  value={tab.body}
                  language="json"
                  readOnly={false}
                  themeMode={prefs.themeMode}
                  onChange={(body) => updateRestTab(tab.id, { body })}
                />
              </TabsContent>
            </Tabs>
          </ResizablePanel>

          <ResizableHandle orientation="horizontal" />

          <ResizablePanel defaultSize="52%" minSize={220}>
            <Tabs value={respSubTab} onValueChange={setRespSubTab} sx={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
              <Box sx={{ display: 'flex', height: '2rem', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel-alt)', px: '0.625rem' }}>
                <TabsList>
                  <TabsTrigger value="body">响应体</TabsTrigger>
                  <TabsTrigger value="headers">响应头({tab.response?.headers.length ?? 0})</TabsTrigger>
                </TabsList>
                {tab.response && (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                    <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>
                      {Math.round(tab.response.durationMs)} ms · {formatBytes(tab.response.sizeBytes)}
                    </Box>
                    <ProtocolPill protocol={tab.response.protocol} />
                    <StatusPill code={tab.response.statusCode} />
                  </Box>
                )}
              </Box>

              <TabsContent value="body">
                {!tab.response ? (
                  <Box sx={{ p: '1.25rem', color: 'var(--text-muted)' }}>点击「发送」发起请求</Box>
                ) : tab.response.error ? (
                  <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', p: '1rem', color: 'var(--status-5xx)' }}>{tab.response.error}</Box>
                ) : (
                  <CodeViewer
                    value={prettyIfJson(tab.response.bodyText, tab.response.contentType)}
                    language={tab.response.contentType.includes('json') ? 'json' : 'text'}
                    themeMode={prefs.themeMode}
                  />
                )}
              </TabsContent>

              <TabsContent value="headers" sx={{ overflowY: 'auto', p: '0.625rem' }}>
                {(tab.response?.headers ?? []).map((h, i) => (
                  <Box
                    key={i}
                    sx={{ display: 'flex', borderBottom: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', py: '0.25rem', fontSize: 'var(--fs-base)' }}
                  >
                    <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', width: '180px', color: 'var(--syn-key)' }}>{h.key}</Box>
                    <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', userSelect: 'text', flex: '1 1 0%', wordBreak: 'break-all' }}>{h.value}</Box>
                  </Box>
                ))}
              </TabsContent>
            </Tabs>
          </ResizablePanel>
        </ResizablePanelGroup>
      </Box>
    </Box>
  );
};

function prettyIfJson(text: string, ct: string): string {
  if (!text) return '';
  if (ct.includes('json') || text.trimStart().startsWith('{') || text.trimStart().startsWith('[')) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }
  return text;
}
