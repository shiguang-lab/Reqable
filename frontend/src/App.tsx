import { ICON_SM, ICON_MD, ICON_LG } from './designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Slide from '@mui/material/Slide';
import Snackbar from '@mui/material/Snackbar';
import MuiTab from '@mui/material/Tab';
import MuiTabs from '@mui/material/Tabs';
import React, { useEffect, useRef, useState } from 'react';
import { Events } from '@wailsio/runtime';
import {
  Check,
  ChevronRight,
  FileCode2,
  Pause,
  Pin,
  Play,
  Plus,
  Repeat2,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { classifyClipboardImport } from './lib/clipboardImport';
import { isBuiltinHeaderKey } from './lib/restHeaders';
import { api } from './services/api';
import { DEFAULT_RAW_HTTP_MESSAGE, useAppStore } from './store/appStore';
import { formatBytes } from './components/atoms/Badges';
import {
  AskableGlyph,
  BellDotIcon,
  BreakpointStatusIcon,
  GatewayStatusIcon,
  GLYPH,
  HorizontalSplitIcon,
  MirrorStatusIcon,
  PencilIcon,
  TipsAndUpdatesIcon,
  VerticalSplitIcon,
} from './components/atoms/AskableIcons';
import { WorkbenchSidebar } from './components/devtools/WorkbenchSidebar';
import { FilterBar } from './components/devtools/FilterBar';
import { VirtualTrafficTable } from './components/devtools/VirtualTrafficTable';
import { TrafficInspector } from './components/devtools/TrafficInspector';
import { RewriteManagerModal } from './components/devtools/RewriteManagerModal';
import { RewriteRuleModal } from './components/devtools/RewriteRuleModal';
import { RestView } from './components/devtools/RestView';
import { RawHttpView } from './components/devtools/RawHttpView';
import { WebSocketView } from './components/devtools/WebSocketView';
import { GrpcView } from './components/devtools/GrpcView';
import { ProtoEditorView } from './components/devtools/ProtoEditorView';
import { CollectionView } from './components/devtools/CollectionView';
import { EnvironmentTabView } from './components/devtools/EnvironmentTabView';
import { ViewIpLookupModal } from './components/devtools/IpLookupModal';
import {
  CertModal,
  CommandPaletteModal,
  CommunityModal,
  CustomizeQuickbarModal,
  EditReplayModal,
  ReplayOptionsModal,
  KeyboardShortcutsModal,
  MCPClientsModal,
  AddBookmarkModal,
  BookmarkHostModal,
  NoteModal,
  SaveApiModal,
  SaveProtoModal,
  CollectionUnsavedCloseModal,
  EnvUnsavedCloseModal,
  AutoHighlightModal,
  PortModal,
  QUICKBAR_ITEMS_CATALOG,
  SaveSearchModal,
  SettingsModal,
  ViewCodegenModal,
  ViewQrModal,
  ViewUrlModal,
} from './components/devtools/Modals';
import { AccessTokenModal, ReportInboxModal, ReverseProxyModal } from './components/devtools/FeatureModals';
import { AccountModal } from './components/devtools/AccountModal';
import { UpgradeModal } from './components/devtools/UpgradeModal';
import { UpdateModal } from './components/devtools/UpdateModal';
import { AboutModal } from './components/devtools/AboutModal';
import { CompareModal } from './components/devtools/CompareModal';
import {
  EnvironmentMenuButton,
  NotificationPopover,
  TrafficPreviewGrid,
} from './components/devtools/WorkbenchPopups';
import { BreakpointManagerModal } from './components/devtools/BreakpointModals';
import { GatewayManagerModal } from './components/devtools/GatewayModals';
import { MirrorManagerModal } from './components/devtools/MirrorModals';
import { SSLProxyManagerModal } from './components/devtools/SSLProxyModals';
import { InterceptionModal } from './components/devtools/InterceptionModal';
import { ToolboxModal } from './components/devtools/ToolboxModal';
import { normalizeToolId } from './components/devtools/toolbox/toolCatalog';
import { InfoModal, ScriptManagerModal, ScriptModal } from './components/devtools/UtilityModals';
import { WorkspaceSidebarPanels } from './components/devtools/WorkspaceSidebarPanels';
import { downloadText, useWorkspaceStore } from './store/workspaceStore';
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './components/ui';

/** Status-bar tips — scoped by workspace tab so REST/collection never show capture copy. */
const STATUS_TIPS = {
  capture: [
    '调试列表的搜索条件可以保存为预设，方便下次使用。',
    '双击流量记录可快速重发请求。',
    '右键流量记录可添加高亮、断点或重写规则。',
  ],
  rest: [
    '按 ⌘S 可将当前请求保存到集合。',
    '开启「跟随调试」后，发送会走调试代理。',
    '可在「脚本」中用 Python 修改请求和响应。',
    '点击地址栏可展开编辑，右侧图标会在编辑时隐藏。',
  ],
  websocket: [
    '连接成功后可在「发送」面板编写并推送消息。',
    '开启「跟随调试」后，WebSocket 握手会走调试代理。',
    '按 ⌘S 可将当前 Socket 保存到集合。',
  ],
  grpc: [
    '在「定义」中导入 Proto 后，可从「选择方法」挑选 RPC。',
    '「元数据」对应 gRPC metadata（类似请求头）。',
    '按 ⌘S 可将当前 gRPC 请求保存到集合。',
  ],
  collection: [
    '集合目录可配置共享参数、请求头与脚本。',
    '点击目录中的 API 可打开独立编辑标签。',
    '目录级授权会作为子请求的默认鉴权。',
  ],
} as const;

export function App() {
  const init = useAppStore((s) => s.init);
  const activeNav = useAppStore((s) => s.activeNav);
  const setActiveNav = useAppStore((s) => s.setActiveNav);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openNewRestTab = useAppStore((s) => s.openNewRestTab);
  const openNewProtoTab = useAppStore((s) => s.openNewProtoTab);
  const migrateLiveToNewSession = useAppStore((s) => s.migrateLiveToNewSession);
  const activateSession = useAppStore((s) => s.activateSession);
  const closeTab = useAppStore((s) => s.closeTab);

  const proxyStatus = useAppStore((s) => s.proxyStatus);
  const prefs = useAppStore((s) => s.prefs);
  const totalCount = useAppStore((s) => s.totalCount);
  const filteredCount = useAppStore((s) => s.filteredCount);
  const selectedIds = useAppStore((s) => s.selectedIds);
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const inspectorMaximized = useAppStore((s) => s.inspectorMaximized);
  const setInspectorMaximized = useAppStore((s) => s.setInspectorMaximized);
  const zenMode = useAppStore((s) => s.zenMode);
  const toggleZenMode = useAppStore((s) => s.toggleZenMode);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const setMcpModalOpen = useAppStore((s) => s.setMcpModalOpen);
  const mcpClients = useAppStore((s) => s.mcpClients);
  const setPortModalOpen = useAppStore((s) => s.setPortModalOpen);
  const setQuickbarModalOpen = useAppStore((s) => s.setQuickbarModalOpen);
  const quickbarItems = useAppStore((s) => s.quickbarItems);
  const toolbarPinTipsDismissed = useAppStore((s) => s.toolbarPinTipsDismissed);
  const previewMode = useAppStore((s) => s.previewMode);
  const notificationPopoverOpen = useAppStore((s) => s.notificationPopoverOpen);
  const setNotificationPopoverOpen = useAppStore((s) => s.setNotificationPopoverOpen);
  const setCommunityModalOpen = useAppStore((s) => s.setCommunityModalOpen);
  const setShortcutsModalOpen = useAppStore((s) => s.setShortcutsModalOpen);
  const updateAvailable = useAppStore((s) => s.updateAvailable);
  const updateStatus = useAppStore((s) => s.updateStatus);
  const setUpdateModalOpen = useAppStore((s) => s.setUpdateModalOpen);
  const quickbarToggles = useAppStore((s) => s.quickbarToggles);
  const toggleQuickbarFeature = useAppStore((s) => s.toggleQuickbarFeature);
  const interceptionConfig = useAppStore((s) => s.interceptionConfig);
  const saveInterceptionConfig = useAppStore((s) => s.saveInterceptionConfig);
  const pendingBreakpoints = useAppStore((s) => s.pendingBreakpoints);
  const setInterceptionModalTab = useAppStore((s) => s.setInterceptionModalTab);
  const openBreakpointManager = useAppStore((s) => s.openBreakpointManager);
  const openGatewayManager = useAppStore((s) => s.openGatewayManager);
  const openMirrorManager = useAppStore((s) => s.openMirrorManager);
  const setDisplayHost = useAppStore((s) => s.setDisplayHost);
  const rewriteConfig = useAppStore((s) => s.rewriteConfig);
  const toast = useAppStore((s) => s.toast);

  const toggleProxy = useAppStore((s) => s.toggleProxy);
  const toggleSystemProxy = useAppStore((s) => s.toggleSystemProxy);
  const clearTraffic = useAppStore((s) => s.clearTraffic);
  const clearFavorites = useAppStore((s) => s.clearFavorites);
  const toggleGlobalRewrite = useAppStore((s) => s.toggleGlobalRewrite);
  const openRewriteManager = useAppStore((s) => s.openRewriteManager);
  const setCAModalOpen = useAppStore((s) => s.setCAModalOpen);
  const setSettingsModalOpen = useAppStore((s) => s.setSettingsModalOpen);
  const setAccountModalOpen = useAppStore((s) => s.setAccountModalOpen);
  const authState = useAppStore((s) => s.authState);
  const toggleWorkbenchVisible = useAppStore((s) => s.toggleWorkbenchVisible);
  const toggleSplitDirection = useAppStore((s) => s.toggleSplitDirection);
  const showToast = useAppStore((s) => s.showToast);

  const [ipMenuOpen, setIpMenuOpen] = useState(false);
  const [localIPs, setLocalIPs] = useState<string[]>([]);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [plusSpecOpen, setPlusSpecOpen] = useState(false);
  const [statusTipIndex, setStatusTipIndex] = useState(0);
  const [railAvatarFailed, setRailAvatarFailed] = useState(false);
  const lastToastRef = useRef<{ message: string; variant: 'default' | 'error' }>({
    message: '',
    variant: 'default',
  });
  if (toast) lastToastRef.current = toast;

  useEffect(() => {
    setRailAvatarFailed(false);
  }, [authState.user?.picture]);

  useEffect(() => {
    void init().then(() => void useWorkspaceStore.getState().loadWorkspace());
  }, [init]);

  useEffect(() => {
    void api
      .listLocalIPs()
      .then((ips) => {
        if (Array.isArray(ips)) {
          setLocalIPs(ips);
        }
      })
      .catch(() => {});
  }, [proxyStatus.host]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (meta && e.shiftKey && key === 'p') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if (meta && key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if (meta && e.shiftKey && key === 'r') {
        e.preventDefault();
        void clearTraffic();
      } else if (meta && key === 'f') {
        e.preventDefault();
        const st = useAppStore.getState();
        st.setAdvancedSearchOpen(!st.advancedSearchOpen);
      } else if (meta && key === ',') {
        e.preventDefault();
        setSettingsModalOpen(true);
      } else if (meta && e.shiftKey && e.key === '[') {
        e.preventDefault();
        void toggleWorkbenchVisible();
      } else if (meta && e.shiftKey && e.key === ']') {
        e.preventDefault();
        void toggleSplitDirection();
      } else if (meta && e.shiftKey && e.key === '\\') {
        e.preventDefault();
        toggleZenMode();
      } else if (e.key === 'F12') {
        e.preventDefault();
        void toggleSystemProxy();
      } else if (e.key === 'F1' || e.key === 'F2' || e.key === 'F3' || e.key === 'F4' || e.key === 'F5' || e.key === 'F6') {
        e.preventDefault();
        const navMap: Record<string, 'capture' | 'collections' | 'environments' | 'history' | 'mobile' | 'tools'> = {
          F1: 'capture',
          F2: 'collections',
          F3: 'environments',
          F4: 'history',
          F5: 'mobile',
          F6: 'tools',
        };
        const target = navMap[e.key];
        if (target) {
          const st = useAppStore.getState();
          st.setActiveNav(target);
          if (target === 'capture') st.setActiveTab('capture');
          if (!st.prefs.workbenchVisible) void st.toggleWorkbenchVisible();
        }
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [clearTraffic, setCommandPaletteOpen, setSettingsModalOpen, toggleSplitDirection, toggleSystemProxy, toggleWorkbenchVisible, toggleZenMode]);

  // 屏蔽 WebView 默认右键菜单（「重新加载」等），保留自定义右键菜单和可编辑输入框原生编辑菜单
  useEffect(() => {
    const nonTextInputTypes = new Set([
      'checkbox',
      'radio',
      'button',
      'submit',
      'reset',
      'range',
      'color',
      'file',
      'hidden',
    ]);
    const onGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target =
        e.target instanceof Element
          ? e.target
          : (e.target as Node | null)?.parentElement;
      if (target instanceof HTMLElement) {
        const input = target.closest('input, textarea') as
          | HTMLInputElement
          | HTMLTextAreaElement
          | null;
        if (input && !input.readOnly && !input.disabled) {
          const type = (input.getAttribute('type') || 'text').toLowerCase();
          if (input.tagName === 'TEXTAREA' || !nonTextInputTypes.has(type)) {
            return;
          }
        }
        if (target.isContentEditable) {
          return;
        }
      }
      e.preventDefault();
    };
    document.addEventListener('contextmenu', onGlobalContextMenu);
    return () => document.removeEventListener('contextmenu', onGlobalContextMenu);
  }, []);

  const menuActionRef = useRef<(payload: { id?: string; label?: string }) => void>(() => {});
  menuActionRef.current = (payload: { id?: string; label?: string }) => {
      const id = payload?.id || '';
      const label = payload?.label || id;
      void (async () => {
        const st = useAppStore.getState();
        const ws = useWorkspaceStore.getState();
        const proxyURL = `http://${st.proxyStatus.host}:${st.proxyStatus.port}`;
        const showInfo = (title: string, lines: string | string[]) => ws.showInfo(title, lines);
        const showCommands = async (title: string) => {
          const commands = await api.proxyCommands(proxyURL, st.proxyStatus.caPath);
          showInfo(title, commands.flatMap((cmd) => [`【${cmd.name}】`, cmd.command]));
        };
        const openTool = (toolId: string) => {
          void api.openToolWindow(normalizeToolId(toolId));
        };
        const setInterception = async (patch: Partial<typeof st.interceptionConfig>) => {
          await st.saveInterceptionConfig({ ...st.interceptionConfig, ...patch });
          st.showToast('调试规则已更新并即时生效');
        };
        const ensureProxy = async () => {
          if (!useAppStore.getState().proxyStatus.running) {
            await useAppStore.getState().toggleProxy();
          }
          return useAppStore.getState().proxyStatus;
        };
        const importSessionFile = () => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.json,.har,.chls';
          input.onchange = async () => {
            const file = input.files?.[0];
            if (!file) return;
            try {
              const count = await api.importSessionContent(await file.text());
              await useAppStore.getState().refreshTraffic();
              await useWorkspaceStore.getState().refreshRecentFiles();
              useAppStore.getState().showToast(`已导入 ${count} 条流量记录`);
            } catch (err: any) {
              useAppStore.getState().showToast(`导入失败：${err?.message ?? err}`);
            }
          };
          input.click();
        };

        switch (id) {
          case 'app.checkUpdate': {
            useAppStore.getState().applyUpdateStatus({
              phase: 'checking',
              current: useAppStore.getState().updateStatus.current,
              percent: 0,
              message: '正在检查更新。',
              canInstall: false,
              prompt: false,
            });
            useAppStore.getState().setUpdateModalOpen(true);
            const info = await api.checkUpdate();
            let status = await api.getUpdateStatus();
            if (info.updateAvailable && status.phase !== 'downloaded' && status.phase !== 'downloading') {
              status = await api.downloadUpdate();
            }
            useAppStore.getState().applyUpdateStatus({ ...status, prompt: true });
            break;
          }
          case 'app.about':
            st.setAboutModalOpen(true);
            break;
          case 'app.preferences':
            st.setSettingsModalOpen(true);
            break;
          case 'file.newHttp':
            st.openNewRestTab();
            break;
          case 'file.newHttpRaw':
            st.openNewRestTab({
              method: 'GET',
              url: '',
              apiKind: 'raw',
              bodyType: 'raw',
              body: DEFAULT_RAW_HTTP_MESSAGE,
            });
            break;
          case 'file.newWebSocket':
            st.openNewRestTab({
              method: 'GET',
              url: '',
              apiKind: 'websocket',
              bodyType: 'text',
              body: '',
              proxyMode: 'none',
              wsPingIntervalSec: 30,
            });
            break;
          case 'file.newGrpc':
            st.openNewRestTab({
              method: 'POST',
              url: '',
              apiKind: 'grpc',
              bodyType: 'json',
              body: '{}',
              proxyMode: 'none',
            });
            break;
          case 'file.openFile':
            importSessionFile();
            break;
          case 'file.openRecent':
            st.setActiveNav('history');
            if (!st.prefs.workbenchVisible) await st.toggleWorkbenchVisible();
            break;
          case 'file.openChrome':
          case 'file.openFirefox': {
            const status = await ensureProxy();
            await api.openBrowser(id === 'file.openChrome' ? 'chrome' : 'firefox', `http://${status.host}:${status.port}`);
            st.showToast('浏览器已按代理配置启动');
            break;
          }
          case 'file.openElectron': {
            const status = await ensureProxy();
            const path = window.prompt('Electron 应用可执行文件路径')?.trim();
            if (path) {
              await api.openElectron(path, `http://${status.host}:${status.port}`);
              st.showToast('Electron 应用已按代理配置启动');
            }
            break;
          }
          case 'file.openClipboard':
            await handleImportFromClipboard();
            break;
          case 'file.closeTab': {
            const cur = st.tabs.find((t) => t.id === st.activeTabId);
            if (cur && cur.kind !== 'capture') st.closeTab(cur.id);
            break;
          }
          case 'file.closeAllTabs':
            for (const tabItem of st.tabs) {
              if (tabItem.kind !== 'capture') useAppStore.getState().closeTab(tabItem.id);
            }
            break;

          case 'tools.commandPalette':
            st.setCommandPaletteOpen(true);
            break;
          case 'tools.proxyTerminal':
            await api.openTerminal(proxyURL, st.proxyStatus.caPath);
            break;
          case 'tools.scriptEnv': {
            const env = await api.scriptEnvironment();
            showInfo('脚本环境', [
              env.available ? 'Python 可用' : 'Python 不可用',
              env.pythonPath ? `路径：${env.pythonPath}` : '未找到 Python',
              env.version || env.message,
              env.message,
            ]);
            break;
          }
          case 'tools.mcp':
            st.setMcpModalOpen(true);
            break;
          case 'tools.curlOptions':
            await showCommands('cURL 选项');
            break;
          case 'tools.grpc':
            st.openNewRestTab({
              method: 'POST',
              url: '',
              apiKind: 'grpc',
              bodyType: 'json',
              body: '{}',
              proxyMode: 'none',
            });
            break;
          case 'tools.protobuf':
            st.openNewProtoTab();
            break;
          case 'tools.accessToken':
            st.setAccessTokenOpen(true);
            break;
          case 'tools.timestamp':
          case 'tools.uuid':
          case 'tools.regex':
          case 'tools.qrcode':
          case 'tools.ipLookup':
            openTool(id);
            break;
          case 'tools.viewer.JSON':
          case 'tools.viewer.XML':
          case 'tools.viewer.Hex':
          case 'tools.viewer.图片':
          case 'tools.viewer.色彩':
            openTool(id);
            break;

          case 'view.workbench':
            st.setActiveNav('capture');
            st.setActiveTab('capture');
            if (!st.prefs.workbenchVisible) await st.toggleWorkbenchVisible();
            break;
          case 'view.collections':
            st.setActiveNav('collections');
            if (!st.prefs.workbenchVisible) await st.toggleWorkbenchVisible();
            break;
          case 'view.environments':
            st.setActiveNav('environments');
            if (!st.prefs.workbenchVisible) await st.toggleWorkbenchVisible();
            break;
          case 'view.history':
            st.setActiveNav('history');
            if (!st.prefs.workbenchVisible) await st.toggleWorkbenchVisible();
            break;
          case 'view.devices':
            st.setActiveNav('mobile');
            if (!st.prefs.workbenchVisible) await st.toggleWorkbenchVisible();
            break;
          case 'view.toolbox':
            st.setActiveNav('tools');
            if (!st.prefs.workbenchVisible) await st.toggleWorkbenchVisible();
            break;
          case 'view.toggleSidebar':
            await st.toggleWorkbenchVisible();
            break;
          case 'view.toggleSplit':
            await st.toggleSplitDirection();
            break;
          case 'view.zenMode':
            st.toggleZenMode();
            break;
          case 'view.quickbar':
            st.setQuickbarModalOpen(true);
            break;

          case 'debug.toggleRun':
            await st.toggleProxy();
            break;
          case 'debug.sslProxy':
            st.openSSLProxyManager();
            break;
          case 'debug.mirror.enable':
            await setInterception({ mirrorEnabled: !st.interceptionConfig.mirrorEnabled });
            break;
          case 'debug.gateway.enable':
            await setInterception({ gatewayEnabled: !st.interceptionConfig.gatewayEnabled });
            break;
          case 'debug.breakpoint.enable':
            await setInterception({ breakpointEnabled: !st.interceptionConfig.breakpointEnabled });
            break;
          case 'debug.script.enable':
            await ws.setScriptEnabled(!ws.scriptEnabled);
            break;
          case 'debug.throttling.enable':
            await setInterception({ throttling: { ...st.interceptionConfig.throttling, enabled: !st.interceptionConfig.throttling.enabled } });
            break;
          case 'debug.turboMode':
            await setInterception({ turboMode: !st.interceptionConfig.turboMode });
            break;
          case 'debug.incognito':
            await setInterception({ incognitoMode: !st.interceptionConfig.incognitoMode });
            break;
          case 'debug.mirror.add':
            st.openMirrorCreate();
            break;
          case 'debug.reverseProxy.add':
          case 'debug.reverseProxy.manage':
            st.setReverseProxyModalOpen(true);
            break;
          case 'debug.mirror.manage':
            st.openMirrorManager();
            break;
          case 'debug.reverseProxy.enable': {
            const next = !st.prefs.reverseProxyEnabled;
            await api.setReverseProxyEnabled(next);
            const prefs = await api.getPrefs();
            useAppStore.setState({ prefs });
            st.showToast(next ? '已启用反向代理' : '已关闭反向代理');
            break;
          }
          case 'debug.gateway.add':
          case 'debug.accessControl.add':
            st.openGatewayTypePicker();
            break;
          case 'debug.gateway.manage':
          case 'debug.accessControl.manage':
            st.openGatewayManager();
            break;
          case 'debug.accessControl.enable':
            await setInterception({ gatewayEnabled: !st.interceptionConfig.gatewayEnabled });
            break;
          case 'debug.breakpoint.add':
            st.openBreakpointCreate();
            break;
          case 'debug.breakpoint.manage':
            st.openBreakpointManager();
            break;
          case 'debug.script.add':
            ws.openScriptModal();
            break;
          case 'debug.script.manage':
            ws.setScriptManagerOpen(true);
            break;
          case 'debug.rewrite.enable':
            await st.toggleGlobalRewrite();
            break;
          case 'debug.rewrite.add':
            st.openRewriteTypePicker();
            break;
          case 'debug.rewrite.manage':
            st.openRewriteManager();
            break;
          case 'debug.throttling.add':
          case 'debug.throttling.manage':
            st.setInterceptionModalTab('throttle');
            break;
          case 'debug.reportServer.enable': {
            const status = ws.reportStatus.running
              ? await api.stopReportServer()
              : await api.startReportServer(9091);
            ws.setReportStatus(status);
            st.showToast(status.running ? `报告服务器已启动 (${status.addr})` : '报告服务器已停止');
            break;
          }
          case 'debug.reportServer.add':
          case 'debug.reportServer.manage': {
            if (!ws.reportStatus.running) {
              const status = await api.startReportServer(9091);
              ws.setReportStatus(status);
            }
            st.setReportInboxOpen(true);
            break;
          }
          case 'debug.device.qrcode':
            st.setActiveNav('mobile');
            if (!st.prefs.workbenchVisible) await st.toggleWorkbenchVisible();
            st.setDeviceQrModalOpen(true);
            break;
          case 'debug.device.discovery': {
            const next = !st.prefs.deviceDiscovery;
            try {
              const prefs = await api.setDeviceDiscovery(next);
              useAppStore.setState({ prefs });
              st.showToast(next ? '已开启设备发现' : '已关闭设备发现');
            } catch (err: any) {
              st.showToast(err?.message ?? '无法切换设备发现');
            }
            break;
          }
          case 'debug.device.collab': {
            const next = !st.prefs.deviceCollab;
            try {
              const prefs = await api.setDeviceCollab(next);
              useAppStore.setState({ prefs });
              st.showToast(next ? '已开启协同控制' : '已关闭协同控制');
            } catch (err: any) {
              st.showToast(err?.message ?? '无法切换协同控制');
            }
            break;
          }
          case 'debug.dnsCache': {
            const nextDisabled = !st.interceptionConfig.dnsCacheDisabled;
            await setInterception({ dnsCacheDisabled: nextDisabled });
            st.showToast(nextDisabled ? '已关闭 DNS 缓存' : '已开启 DNS 缓存');
            break;
          }

          case 'proxy.systemProxy':
            await st.toggleSystemProxy();
            break;
          case 'proxy.autoEnable': {
            const next = !st.prefs.autoSystemProxy;
            await st.updatePrefs({ autoSystemProxy: next });
            st.showToast(next ? '已开启启动代理时自动接管系统代理' : '已关闭自动启用');
            break;
          }
          case 'proxy.editPort':
            st.setPortModalOpen(true);
            break;
          case 'proxy.http':
            showInfo('HTTP 代理', [`监听地址：${st.proxyStatus.listenAddr}`, `代理地址：${proxyURL}`, '同一端口同时支持 HTTP/HTTPS/SOCKS 协议。']);
            break;
          case 'proxy.https':
            showInfo('HTTPS 代理', [`监听地址：${st.proxyStatus.listenAddr}`, `CA 状态：${st.proxyStatus.caTrusted ? '已信任' : '未信任'}`, `CA 路径：${st.proxyStatus.caPath}`]);
            break;
          case 'proxy.socks':
            showInfo('SOCKS 代理', [`代理地址：${proxyURL}`, '支持 SOCKS4 / SOCKS4a / SOCKS5，客户端可直接使用同一端口。']);
            break;
          case 'proxy.secondary.enable': {
            const current = st.prefs.secondaryProxyUrl || '';
            if (current) {
              await st.setSecondaryProxy('');
              break;
            }
            const entered = window.prompt('二级代理地址（http://host:port 或 socks5://host:port）');
            if (entered === null) break;
            const next = entered.trim();
            if (!next) break;
            await st.setSecondaryProxy(next);
            break;
          }
          case 'proxy.secondary.add':
          case 'proxy.secondary.manage':
            st.setInterceptionModalTab('proxy_chain');
            break;
          case 'proxy.helper':
            await showCommands('代理辅助工具');
            break;

          case 'cert.viewCA':
          case 'cert.manageCA':
            st.setCAModalOpen(true);
            break;
          case 'cert.installLocal': {
            const next = await api.installCA();
            st.showToast(next.trusted ? 'CA 根证书已信任' : 'CA 证书已安装，请手动信任');
            break;
          }
          case 'cert.installAndroid':
            showInfo('安装 CA 到 Android', ['1. 导出 CA 公钥证书(.crt)。', '2. 将证书推送到设备并在系统设置中安装。', '3. Android 7+ 需将证书安装到系统证书目录或使用 Root/ADB。']);
            break;
          case 'cert.installIOS':
            showInfo('安装 CA 到 iOS', ['1. 导出 CA 公钥证书(.crt)。', '2. 通过邮件或 AirDrop 在设备打开并安装描述文件。', '3. 在「设置 → 通用 → 关于本机 → 证书信任设置」中开启完全信任。']);
            break;
          case 'cert.installFirefox':
            showInfo('安装 CA 到 Firefox', ['1. 导出 CA 公钥证书(.crt)。', '2. 打开 Firefox 设置 → 隐私与安全 → 查看证书。', '3. 在「证书颁发机构」中导入并信任该证书。']);
            break;
          case 'cert.installJava':
            showInfo('安装 CA 到 Java VM', ['1. 导出 CA 公钥证书(.crt)。', '2. 使用 keytool -importcert -alias askable -file askable-ca.crt -keystore $JAVA_HOME/lib/security/cacerts。', '3. 默认口令为 changeit。']);
            break;
          case 'cert.export.crt':
          case 'cert.export.pem':
          case 'cert.export.0':
          case 'cert.export.p12': {
            const format = id.split('.').pop() || 'crt';
            const cert = await api.exportCAData(format);
            downloadText(cert.content, cert.fileName, cert.mimeType, Boolean(cert.isBase64));
            st.showToast(`已导出 ${cert.fileName}`);
            break;
          }
          case 'cert.sslCerts': {
            const hosts = Array.from(new Set(st.items.map((item) => item.host).filter(Boolean))).slice(0, 50);
            showInfo('SSL 证书', hosts.length ? hosts.map((h) => `https://${h}`) : ['当前会话尚未捕获 HTTPS 站点。']);
            break;
          }

          case 'help.account':
            st.setAccountModalOpen(true);
            break;
          case 'help.shortcuts':
            st.setShortcutsModalOpen(true);
            break;
          case 'help.docs':
            showInfo('Askable 使用文档', [
              '1. 抓包调试：点击右上角「启动」代理后，可配置系统代理、浏览器或手机端安装 CA 证书。',
              '2. 规则拦截：支持 SSL Proxying、Rewrite 重写、Breakpoint 断点、Mirror 镜像、Gateway 网关与 Python 脚本。',
              '3. 接口测试：支持 REST、WebSocket、gRPC、Raw HTTP 多标签调试与环境/集合管理。',
              '4. 快捷操作：Cmd+K 打开命令面板，在命令面板或「帮助 → 快捷键」查看全部键盘快捷键。',
            ]);
            break;
          case 'help.website':
            await api.openExternalURL('https://shiguanglab.com/projects/askable');
            break;
          case 'help.github':
            await api.openExternalURL('https://github.com/shiguang-lab/Reqable');
            break;
          case 'help.feedback':
            await api.openExternalURL('https://github.com/shiguang-lab/Reqable/issues');
            break;
          case 'help.terms':
            await api.openExternalURL('https://shiguanglab.com/terms');
            break;
          case 'help.changelog':
            await api.openExternalURL('https://github.com/shiguang-lab/Reqable/releases');
            break;
          case 'help.recovery': {
            const count = await api.recoverSession();
            await st.refreshTraffic();
            st.showToast(`已恢复 ${count} 条流量记录`);
            break;
          }
          default:
            if (id.startsWith('tools.decode.') || id.startsWith('tools.encode.') || id.startsWith('tools.hash.') || id.startsWith('tools.hmac.') || id.startsWith('tools.encrypt.') || id.startsWith('tools.decrypt.')) {
              openTool(id);
            } else {
              st.showToast(`${label} 暂未实现`);
            }
        }
      })();
  };

  useEffect(() => {
    const unsub = api.onEvent('menu:action', (payload: { id?: string; label?: string }) => {
      menuActionRef.current(payload);
    });
    return () => unsub();
  }, []);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const activeRulesCount = rewriteConfig.rules.filter((r) => r.isEnabled).length;
  const statusTipKind =
    activeTab.kind === 'rest' ? 'rest' : activeTab.kind === 'collection' ? 'collection' : 'capture';

  useEffect(() => {
    setStatusTipIndex(0);
    const id = window.setInterval(() => setStatusTipIndex((i) => i + 1), 12000);
    return () => window.clearInterval(id);
  }, [statusTipKind]);

  const statusBarCenter = (() => {
    if (activeTab.kind === 'capture' || activeTab.kind === 'favorites' || activeTab.kind === 'session') {
      // Traffic views: prefer live count; fall back to capture tip when empty & idle.
      if (totalCount > 0 || selectedIds.length > 0) {
        return (
          <>
            {filteredCount !== totalCount ? `共 ${filteredCount}/${totalCount} 项` : `共 ${totalCount} 项`}
            {selectedIds.length > 0 ? `（选择 ${selectedIds.length} 项）` : ''}
          </>
        );
      }
      const tips = STATUS_TIPS.capture;
      const tip = tips[statusTipIndex % tips.length];
      return (
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', maxWidth: '100%' }}>
          <TipsAndUpdatesIcon size={14} style={{ flexShrink: 0, opacity: 0.85 }} />
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {tip}
          </Box>
        </Box>
      );
    }

    if (activeTab.kind === 'rest') {
      if (activeTab.apiKind !== 'websocket' && activeTab.apiKind !== 'grpc') {
        if (activeTab.loading) return '正在发送请求…';
        if (activeTab.response) {
          if (activeTab.response.error) {
            return (
              <Box component="span" sx={{ color: 'var(--status-5xx)' }}>
                {activeTab.response.error}
              </Box>
            );
          }
          return `${activeTab.response.statusCode} ${activeTab.response.statusText} · ${Math.round(activeTab.response.durationMs)} ms · ${formatBytes(activeTab.response.sizeBytes)}`;
        }
      }
      // Official: follow-debug on → fixed status copy (not rotating tips).
      if (activeTab.followDebug === true) {
        return (
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', maxWidth: '100%' }}>
            <AskableGlyph code={GLYPH.INFO_CIRCLE} size={14} sx={{ flexShrink: 0, opacity: 0.85 }} />
            <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              跟随调试模式：API流量将被拦截
            </Box>
          </Box>
        );
      }
      const tips =
        activeTab.apiKind === 'websocket'
          ? STATUS_TIPS.websocket
          : activeTab.apiKind === 'grpc'
            ? STATUS_TIPS.grpc
            : STATUS_TIPS.rest;
      const tip = tips[statusTipIndex % tips.length];
      return (
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', maxWidth: '100%' }}>
          <TipsAndUpdatesIcon size={14} style={{ flexShrink: 0, opacity: 0.85 }} />
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {tip}
          </Box>
        </Box>
      );
    }

    if (activeTab.kind === 'proto') {
      if (activeTab.dirty) return '规范文件有未保存的更改';
      return activeTab.folder ? `${activeTab.folder} / ${activeTab.title}` : activeTab.title;
    }

    if (activeTab.kind === 'collection') {
      if (activeTab.dirty) return '集合配置有未保存的更改';
      const tips = STATUS_TIPS.collection;
      const tip = tips[statusTipIndex % tips.length];
      return (
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', maxWidth: '100%' }}>
          <TipsAndUpdatesIcon size={14} style={{ flexShrink: 0, opacity: 0.85 }} />
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {tip}
          </Box>
        </Box>
      );
    }

    return null;
  })();

  const openIpMenu = async () => {
    if (ipMenuOpen) {
      setIpMenuOpen(false);
      return;
    }
    const ips = await api.listLocalIPs().catch(() => [proxyStatus.host]);
    setLocalIPs(ips.length > 0 ? ips : [proxyStatus.host]);
    setIpMenuOpen(true);
  };

  const handleImportFromClipboard = async () => {
    setPlusMenuOpen(false);
    try {
      const imported = classifyClipboardImport(await api.readClipboardText());
      if (imported.kind === 'empty') {
        openNewRestTab();
        return;
      }
      if (imported.kind === 'unrecognized') {
        showToast('剪贴板里什么也没有');
        return;
      }
      if (imported.kind === 'websocket') {
        openNewRestTab({
          method: 'GET',
          url: imported.url,
          title: imported.title,
          apiKind: 'websocket',
          bodyType: 'text',
          body: '',
          proxyMode: 'none',
          wsPingIntervalSec: 30,
          dirty: true,
        });
        return;
      }
      if (imported.kind === 'raw') {
        openNewRestTab({
          method: imported.method,
          url: imported.url,
          title: imported.title,
          apiKind: 'raw',
          bodyType: 'raw',
          body: imported.body,
          dirty: true,
        });
        return;
      }
      const hasImportedBuiltin = Boolean(
        imported.headers?.some((h) => isBuiltinHeaderKey(h.key))
      );
      openNewRestTab({
        method: imported.method,
        url: imported.url,
        title: imported.title,
        headers: imported.headers,
        hideDisabledHeaders: hasImportedBuiltin ? false : undefined,
        body: imported.body,
        bodyType: imported.bodyType,
        reqSubTab: imported.reqSubTab,
        dirty: true,
      });
    } catch {
      showToast('无法读取剪贴板，请手动创建请求');
    }
  };

  useEffect(() => {
    let rafId = 0;
    let lastSerialized = '';

    const toRect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.left * 10) / 10,
        y: Math.round(r.top * 10) / 10,
        width: Math.round(r.width * 10) / 10,
        height: Math.round(r.height * 10) / 10,
      };
    };

    const syncRegions = () => {
      rafId = 0;
      const hasOverlay =
        ipMenuOpen ||
        plusMenuOpen ||
        document.querySelector('[role="dialog"], [role="menu"]') !== null;

      if (hasOverlay) {
        const empty = '{"drag":[],"noDrag":[]}';
        if (empty !== lastSerialized) {
          lastSerialized = empty;
          void Events.Emit('askable:drag-regions', { drag: [], noDrag: [] }).catch(() => {});
        }
        return;
      }

      const dragEls = Array.from(document.querySelectorAll('.askable-drag'));
      const drag = dragEls
        .map(toRect)
        .filter((r) => r.width > 0 && r.height > 0);

      const noDragSet = new Set<Element>();
      for (const el of dragEls) {
        el.querySelectorAll('button, input, select, textarea, a, [role="button"], .askable-no-drag').forEach((child) => {
          noDragSet.add(child);
        });
      }
      const noDrag = Array.from(noDragSet)
        .map(toRect)
        .filter((r) => r.width > 0 && r.height > 0);

      const payload = { drag, noDrag };
      const serialized = JSON.stringify(payload);
      if (serialized !== lastSerialized) {
        lastSerialized = serialized;
        void Events.Emit('askable:drag-regions', payload).catch(() => {});
      }
    };

    const scheduleSync = () => {
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(syncRegions);
      }
    };

    scheduleSync();

    const dragNodes = Array.from(document.querySelectorAll('.askable-drag'));
    const ro = new ResizeObserver(() => scheduleSync());
    ro.observe(document.documentElement);
    dragNodes.forEach((el) => ro.observe(el));

    // Only watch direct children of body (dialog/menu portals) and drag regions,
    // avoiding subtree observations over large virtualized traffic/sidebar trees.
    const bodyObserver = new MutationObserver(() => scheduleSync());
    bodyObserver.observe(document.body, {
      childList: true,
      subtree: false,
    });

    const dragObserver = new MutationObserver(() => scheduleSync());
    dragNodes.forEach((el) =>
      dragObserver.observe(el, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
      })
    );

    window.addEventListener('resize', scheduleSync);
    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      ro.disconnect();
      bodyObserver.disconnect();
      dragObserver.disconnect();
      window.removeEventListener('resize', scheduleSync);
    };
  }, [ipMenuOpen, plusMenuOpen, zenMode, prefs.workbenchVisible, localIPs, quickbarItems, proxyStatus.host, proxyStatus.port]);

  return (
    <TooltipProvider delayDuration={350}>
      <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--bg-chrome)', color: 'var(--text-primary)' }}>
        {/* 30px macOS Titlebar matching real Askable (#393939) */}
        <Box
          className="askable-drag"
          sx={{ cursor: 'default', display: 'flex', height: '30px', flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-chrome)', fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}
        >
          <Box component="span" sx={{ pointerEvents: 'none' }}>Askable</Box>
        </Box>

        {/* Middle Workspace */}
        <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, overflow: 'hidden' }}>
          {/* 1. Leftmost Activity Rail — vertical Tabs; one shared amber bar slides between items */}
          <Box sx={{ display: 'flex', width: '40px', flexShrink: 0, flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-chrome)', pb: '0.75rem', pt: '0.375rem' }}>
            <MuiTabs
              orientation="vertical"
              value={prefs.workbenchVisible ? activeNav : false}
              onChange={(_, next: string) => {
                setActiveNav(next as typeof activeNav);
                if (next === 'capture') setActiveTab('capture');
                if (!prefs.workbenchVisible) void toggleWorkbenchVisible();
              }}
              slotProps={{
                indicator: {
                  sx: {
                    display: prefs.workbenchVisible ? 'block' : 'none',
                    left: 0,
                    right: 'auto',
                    width: 2,
                    borderRadius: 0,
                    backgroundColor: 'var(--accent)',
                  },
                },
              }}
              sx={{
                width: '100%',
                minHeight: 0,
                overflow: 'visible',
                '& .MuiTabs-flexContainer': {
                  gap: 0,
                  alignItems: 'stretch',
                },
                '& .MuiTabs-scroller': { overflow: 'visible !important' },
                '& .MuiTabs-indicator': {
                  left: 0,
                  right: 'auto',
                  width: 2,
                  borderRadius: 0,
                  backgroundColor: 'var(--accent)',
                },
              }}
            >
              {RAIL_NAV_ITEMS.map((item) => (
                <RailNavTab
                  key={item.id}
                  value={item.id}
                  tooltip={item.tooltip}
                  disableRipple
                  aria-label={item.tooltip}
                  icon={<AskableGlyph code={item.glyph} size={ICON_LG} />}
                  sx={{
                    minWidth: 40,
                    width: '100%',
                    // Full-height tab → indicator spans the whole row (longer than old 4px-inset bar)
                    minHeight: RAIL_ITEM_H,
                    height: RAIL_ITEM_H,
                    maxHeight: RAIL_ITEM_H,
                    padding: 0,
                    color: 'var(--text-secondary)',
                    opacity: 1,
                    transition: 'color 150ms',
                    '&:hover': { color: 'var(--text-primary)', backgroundColor: 'var(--bg-hover)' },
                    '&.Mui-selected': { color: 'var(--text-primary)' },
                    '& .MuiTab-icon': { marginBottom: '0 !important' },
                  }}
                />
              ))}
            </MuiTabs>

            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setAccountModalOpen(true);
                    }}
                    focusRipple={false}
                    sx={{
                      display: 'inline-flex',
                      height: '24px',
                      width: '24px',
                      cursor: 'pointer',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: '9999px',
                      overflow: 'hidden',
                      backgroundColor: authState.authenticated ? 'var(--accent)' : '#525255',
                      color: '#ffffff',
                      fontSize: '11px',
                      fontWeight: 700,
                      '&:hover': { filter: 'brightness(110%)' },
                    }}
                  >
                    {authState.authenticated && authState.user?.picture && !railAvatarFailed ? (
                      <Box
                        component="img"
                        src={authState.user.picture}
                        alt={authState.user.name || '账户'}
                        referrerPolicy="no-referrer"
                        onError={() => setRailAvatarFailed(true)}
                        sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : authState.authenticated && authState.user ? (
                      (authState.user.name || authState.user.preferredUsername || authState.user.email || authState.user.subject || 'U')
                        .trim()
                        .charAt(0)
                        .toUpperCase()
                    ) : (
                      <User size={ICON_SM} />
                    )}
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent side="right">
                  {authState.authenticated && authState.user
                    ? `账户 · ${authState.user.name || authState.user.preferredUsername || authState.user.email || authState.user.subject}`
                    : '账户（未登录）'}
                </TooltipContent>
              </Tooltip>
              <RailButton active={false} tooltip="设置 (⌘,)" onClick={() => setSettingsModalOpen(true)}>
                <AskableGlyph code={GLYPH.SETTINGS_GEAR} size={ICON_LG} />
              </RailButton>
            </Box>
          </Box>

          {/* 2. Resizable Workbench Sidebar + Main Area (#2F2F2F) */}
          <ResizablePanelGroup orientation="horizontal" style={{ flex: '1 1 0%', minWidth: 0, backgroundColor: 'var(--bg-canvas)' }}>
            {prefs.workbenchVisible && (
              <>
                <ResizablePanel defaultSize={280} minSize={200} maxSize={420}>
                  {activeNav === 'capture' ? <WorkbenchSidebar /> : <WorkspaceSidebarPanels />}
                </ResizablePanel>
                <ResizableHandle orientation="horizontal" />
              </>
            )}

            <ResizablePanel minSize={500}>
              <Box sx={{ display: 'flex', height: '100%', minWidth: 0, flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--bg-canvas)' }}>
                {/* Top Control Capsule Bar (15px top gap, 40px capsule, 15px bottom gap before tabs) */}
                {!zenMode && (
                <Box sx={{ cursor: 'default', display: 'flex', flexShrink: 0, alignItems: 'center', gap: '12px', px: '15px', pt: '15px', pb: '15px' }}>
                      <Box sx={{ cursor: 'default', position: 'relative', display: 'flex', height: '40px', minWidth: 0, flex: '1 1 0%', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', borderRadius: '6px', borderWidth: '0.5px', borderStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-pill)', pl: '1rem', pr: '8px' }}>
                        {/* Left Proxy Addr */}
                        <Box sx={{ display: 'flex', minWidth: 0, alignItems: 'center' }}>
                          <Box component="span"
                            sx={{ pointerEvents: 'none', mr: '0.625rem', height: '7.5px', width: '7.5px', flexShrink: 0, borderRadius: '9999px' , background: proxyStatus.running ? '#4ade80' : 'var(--text-muted)' }} />
                          <Box component="span"
                            onDoubleClick={() => {
                              void navigator.clipboard.writeText(`${proxyStatus.host}:${proxyStatus.port}`).catch(() => {});
                              showToast('已复制到剪贴板');
                            }}
                            sx={{ cursor: 'pointer', whiteSpace: 'nowrap', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)' }} className="askable-no-drag"
                          >
                            {proxyStatus.running ? 'Proxying on' : 'Ready on'} {proxyStatus.host}:{proxyStatus.port}
                          </Box>

                          <Box
                            sx={{
                              position: 'relative',
                              ml: '6px',
                              display: 'flex',
                              alignItems: 'center',
                              // Pull siblings 2px left so hit areas slightly overlap (tighter than gap:1)
                              '& > * + *': { ml: '-2px' },
                            }}
                            className="askable-no-drag"
                          >
                            {/* Button 1: Shown only when multiple IPs are detected */}
                            {localIPs.length > 1 && (
                              <>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <IconButton
                                      type="button"
                                      onClick={() => void openIpMenu()}
                                      sx={{ cursor: 'pointer', borderRadius: '50%', width: 24, height: 24, p: 0, color: 'var(--warn-yellow)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
                                    >
                                      <AskableGlyph code={GLYPH.INFO_CIRCLE} size={15} />
                                    </IconButton>
                                  </TooltipTrigger>
                                  <TooltipContent>检测到多个IP</TooltipContent>
                                </Tooltip>

                                {ipMenuOpen && (
                                  <Box
                                    onMouseLeave={() => setIpMenuOpen(false)}
                                    sx={{ position: 'absolute', left: '0px', top: '1.75rem', zIndex: '1200', minWidth: '152px', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)', p: '0.25rem', boxShadow: 'var(--shadow-popup)' }}
                                  >
                                    {localIPs.map((ip) => (
                                      <ButtonBase
                                        key={ip}
                                        type="button"
                                        onClick={() => {
                                          void setDisplayHost(ip);
                                          setIpMenuOpen(false);
                                        }}
                                        sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', justifyContent: 'space-between', borderRadius: '4px', px: '0.625rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', '&:hover': { backgroundColor: 'var(--accent)', color: '#ffffff' } }, ip === proxyStatus.host ? { fontWeight: 600, color: 'var(--accent)' } : { color: 'var(--text-primary)' }]}
                                      >
                                        <Box component="span">{ip}</Box>
                                        {ip === proxyStatus.host && <Check size={ICON_SM} />}
                                      </ButtonBase>
                                    ))}
                                  </Box>
                                )}
                              </>
                            )}

                            {/* Button 2 (middle): Edit port dialog */}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => {
                                    setIpMenuOpen(false);
                                    setPortModalOpen(true);
                                  }}
                                  sx={{ cursor: 'pointer', borderRadius: '50%', width: 24, height: 24, p: 0, color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
                                >
                                  <PencilIcon size={15} />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>修改端口号</TooltipContent>
                            </Tooltip>

                            {/* Button 3 (right): Customize quickbar onboarding pin (hidden once dismissed) */}
                            {!toolbarPinTipsDismissed && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <IconButton
                                    type="button"
                                    onClick={() => {
                                      setIpMenuOpen(false);
                                      setQuickbarModalOpen(true);
                                    }}
                                    sx={{ cursor: 'pointer', borderRadius: '50%', width: 24, height: 24, p: 0, color: 'var(--warn-yellow)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
                                  >
                                    <Pin size={15} />
                                  </IconButton>
                                </TooltipTrigger>
                                <TooltipContent>自定义快捷栏</TooltipContent>
                              </Tooltip>
                            )}
                          </Box>
                        </Box>

                        {/* Right Capsule Feature Icons (MCP shown dynamically when clients connected or pinned; 3 defaults pinned) */}
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }} className="askable-no-drag">
                          {(mcpClients.length > 0 || quickbarItems.includes('mcp')) && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => setMcpModalOpen(true)}
                                  sx={[{ display: 'inline-flex', height: '24px', width: '24px', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', '&:hover': { backgroundColor: 'var(--bg-hover)' } }, mcpClients.length > 0 ? { color: 'var(--askable-green)' } : { color: 'var(--text-secondary)' }]}
                                >
                                  <AskableGlyph code={GLYPH.MCP_LINK} size={15} />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>
                                {mcpClients.length > 0
                                  ? `${mcpClients.length} 个MCP服务器实例`
                                  : 'MCP 客户端'}
                              </TooltipContent>
                            </Tooltip>
                          )}

                          {quickbarItems.includes('rewrite') && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => void toggleGlobalRewrite()}
                                  onContextMenu={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    openRewriteManager();
                                  }}
                                  sx={[{ display: 'inline-flex', height: '24px', width: '24px', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', '&:hover': { backgroundColor: 'var(--bg-hover)' } }, rewriteConfig.globalEnabled ? { color: 'var(--askable-green)' } : { color: 'var(--text-muted)' }]}
                                >
                                  <AskableGlyph code={GLYPH.REWRITE_MAGIC} size={15} />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>
                                {rewriteConfig.globalEnabled
                                  ? `重写已启用（${activeRulesCount} 条）`
                                  : '重写已禁用'}
                              </TooltipContent>
                            </Tooltip>
                          )}

                          {/* Official order: 镜像 → 网关 → 断点; click disables when enabled. */}
                          {(quickbarItems.includes('mirror') ||
                            interceptionConfig.mirrorEnabled) && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => {
                                    if (interceptionConfig.mirrorEnabled) {
                                      void saveInterceptionConfig({
                                        ...interceptionConfig,
                                        mirrorEnabled: false,
                                      });
                                      showToast('已关闭镜像');
                                      return;
                                    }
                                    void saveInterceptionConfig({
                                      ...interceptionConfig,
                                      mirrorEnabled: true,
                                    });
                                    showToast('已启用镜像');
                                  }}
                                  onContextMenu={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    openMirrorManager();
                                  }}
                                  sx={[
                                    {
                                      display: 'inline-flex',
                                      height: '24px',
                                      width: '24px',
                                      cursor: 'pointer',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      borderRadius: '50%',
                                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                                    },
                                    interceptionConfig.mirrorEnabled
                                      ? { color: 'var(--askable-green)' }
                                      : {
                                          color: 'var(--text-secondary)',
                                          '&:hover': { color: 'var(--text-primary)' },
                                        },
                                  ]}
                                >
                                  <MirrorStatusIcon size={15} />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>
                                {interceptionConfig.mirrorEnabled ? '镜像已启用 (⇧⌘M)' : '镜像 (⇧⌘M)'}
                              </TooltipContent>
                            </Tooltip>
                          )}

                          {(quickbarItems.includes('reverse') || prefs.reverseProxyEnabled) && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => useAppStore.getState().setReverseProxyModalOpen(true)}
                                  onContextMenu={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    useAppStore.getState().setReverseProxyModalOpen(true);
                                  }}
                                  sx={[
                                    {
                                      display: 'inline-flex',
                                      height: '24px',
                                      width: '24px',
                                      cursor: 'pointer',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      borderRadius: '50%',
                                    },
                                    prefs.reverseProxyEnabled
                                      ? { color: 'var(--askable-green)' }
                                      : { color: 'var(--text-secondary)' },
                                  ]}
                                >
                                  <Repeat2 size={15} />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>
                                {prefs.reverseProxyEnabled ? '反向代理已启用' : '反向代理'}
                              </TooltipContent>
                            </Tooltip>
                          )}

                          {(quickbarItems.includes('gateway') ||
                            quickbarItems.includes('acl') ||
                            interceptionConfig.gatewayEnabled) && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => {
                                    if (interceptionConfig.gatewayEnabled) {
                                      void saveInterceptionConfig({
                                        ...interceptionConfig,
                                        gatewayEnabled: false,
                                      });
                                      showToast('已关闭网关');
                                      return;
                                    }
                                    void saveInterceptionConfig({
                                      ...interceptionConfig,
                                      gatewayEnabled: true,
                                    });
                                    showToast('已启用网关');
                                  }}
                                  onContextMenu={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    openGatewayManager();
                                  }}
                                  sx={[
                                    {
                                      display: 'inline-flex',
                                      height: '24px',
                                      width: '24px',
                                      cursor: 'pointer',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      borderRadius: '50%',
                                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                                    },
                                    interceptionConfig.gatewayEnabled
                                      ? { color: 'var(--askable-green)' }
                                      : {
                                          color: 'var(--text-secondary)',
                                          '&:hover': { color: 'var(--text-primary)' },
                                        },
                                  ]}
                                >
                                  <GatewayStatusIcon size={15} />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>
                                {interceptionConfig.gatewayEnabled ? '网关已启用 (⇧⌘G)' : '网关 (⇧⌘G)'}
                              </TooltipContent>
                            </Tooltip>
                          )}

                          {(quickbarItems.includes('breakpoint') || interceptionConfig.breakpointEnabled) && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => {
                                    if (interceptionConfig.breakpointEnabled) {
                                      void saveInterceptionConfig({
                                        ...interceptionConfig,
                                        breakpointEnabled: false,
                                      });
                                      showToast('已关闭断点');
                                      return;
                                    }
                                    void saveInterceptionConfig({
                                      ...interceptionConfig,
                                      breakpointEnabled: true,
                                    });
                                    showToast('已启用断点');
                                  }}
                                  onContextMenu={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    openBreakpointManager();
                                  }}
                                  sx={[
                                    {
                                      display: 'inline-flex',
                                      height: '24px',
                                      width: '24px',
                                      cursor: 'pointer',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      borderRadius: '50%',
                                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                                    },
                                    interceptionConfig.breakpointEnabled
                                      ? { color: 'var(--askable-green)' }
                                      : {
                                          color: 'var(--text-secondary)',
                                          '&:hover': { color: 'var(--text-primary)' },
                                        },
                                  ]}
                                >
                                  <BreakpointStatusIcon size={15} />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>
                                {interceptionConfig.breakpointEnabled ? '断点已启用 (⇧⌘B)' : '断点 (⇧⌘B)'}
                              </TooltipContent>
                            </Tooltip>
                          )}

                          {(quickbarItems.includes('script') || interceptionConfig.scriptEnabled) && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => {
                                    const next = !interceptionConfig.scriptEnabled;
                                    void useWorkspaceStore.getState().setScriptEnabled(next);
                                    showToast(next ? '已启用脚本' : '已关闭脚本');
                                  }}
                                  onContextMenu={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    useWorkspaceStore.getState().setScriptManagerOpen(true);
                                  }}
                                  sx={[
                                    {
                                      display: 'inline-flex',
                                      height: '24px',
                                      width: '24px',
                                      cursor: 'pointer',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      borderRadius: '50%',
                                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                                    },
                                    interceptionConfig.scriptEnabled
                                      ? { color: 'var(--askable-green)' }
                                      : {
                                          color: 'var(--text-secondary)',
                                          '&:hover': { color: 'var(--text-primary)' },
                                        },
                                  ]}
                                >
                                  <FileCode2 size={15} />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>
                                {interceptionConfig.scriptEnabled ? '脚本已启用 (右键管理)' : '脚本 (右键管理)'}
                              </TooltipContent>
                            </Tooltip>
                          )}

                          {quickbarItems
                            .filter(
                              (id) =>
                                ![
                                  'mcp',
                                  'rewrite',
                                  'breakpoint',
                                  'gateway',
                                  'acl',
                                  'mirror',
                                  'reverse',
                                  'script',
                                  'command',
                                  'sysproxy',
                                  'cert',
                                ].includes(id)
                            )
                            .map((id) => {
                              const def = QUICKBAR_ITEMS_CATALOG.find((c) => c.id === id);
                              if (!def) return null;
                              const active =
                                id === 'ssl'
                                  ? interceptionConfig.sslProxyingEnabled
                                  : id === 'turbo'
                                    ? interceptionConfig.turboMode
                                    : id === 'incognito'
                                      ? interceptionConfig.incognitoMode
                                      : id === 'throttle'
                                        ? interceptionConfig.throttling.enabled
                                        : id === 'proxy_chain'
                                          ? Boolean(prefs.secondaryProxyUrl) || Boolean(prefs.secondaryProxyRules?.some((rule) => rule.enabled))
                                          : Boolean(quickbarToggles[id]);
                              return (
                                <Tooltip key={id}>
                                  <TooltipTrigger asChild>
                                    <IconButton
                                      type="button"
                                      onClick={() => {
                                        if (id === 'qrcode') {
                                          setActiveNav('mobile');
                                          showToast('已切换到设备协同页面');
                                        } else if (id === 'terminal') {
                                          const cmd = `export http_proxy=http://127.0.0.1:${proxyStatus.port} https_proxy=http://127.0.0.1:${proxyStatus.port} ALL_PROXY=socks5://127.0.0.1:${proxyStatus.port}`;
                                          void navigator.clipboard.writeText(cmd);
                                          showToast('已复制代理终端环境变量命令');
                                        } else if (id === 'ssl') {
                                          const next = !interceptionConfig.sslProxyingEnabled;
                                          void saveInterceptionConfig({ ...interceptionConfig, sslProxyingEnabled: next });
                                          showToast(next ? '已开启 SSL 解密代理' : '已关闭 SSL 解密（HTTPS 仅透传隧道）');
                                        } else if (id === 'turbo') {
                                          const next = !interceptionConfig.turboMode;
                                          void saveInterceptionConfig({ ...interceptionConfig, turboMode: next });
                                          showToast(next ? '已开启极速模式' : '已关闭极速模式');
                                        } else if (id === 'incognito') {
                                          const next = !interceptionConfig.incognitoMode;
                                          void saveInterceptionConfig({ ...interceptionConfig, incognitoMode: next });
                                          showToast(next ? '已开启无痕模式（规则变更不落盘）' : '已关闭无痕模式');
                                        } else if (id === 'throttle') {
                                          setInterceptionModalTab('throttle');
                                        } else if (id === 'proxy_chain') {
                                          setInterceptionModalTab('proxy_chain');
                                        } else if (id === 'report') {
                                          void (async () => {
                                            const ws = useWorkspaceStore.getState();
                                            if (!ws.reportStatus.running) {
                                              try {
                                                const status = await api.startReportServer(9091);
                                                ws.setReportStatus(status);
                                              } catch (err) {
                                                showToast(String((err as Error)?.message || err));
                                                return;
                                              }
                                            }
                                            useAppStore.getState().setReportInboxOpen(true);
                                          })();
                                        } else {
                                          toggleQuickbarFeature(id, def.label);
                                        }
                                      }}
                                      sx={[{ display: 'inline-flex', height: '24px', width: '24px', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', '&:hover': { backgroundColor: 'var(--bg-hover)' } }, active ? { color: 'var(--askable-green)' } : { color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }]}
                                    >
                                      {def.renderIcon(15)}
                                    </IconButton>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {active ? `${def.label}已开启` : def.label}
                                  </TooltipContent>
                                </Tooltip>
                              );
                            })}

                          {pendingBreakpoints.length > 0 && (
                            <IconButton
                              type="button"
                              onClick={() => setInterceptionModalTab('breakpoint')}
                              sx={{ cursor: 'pointer', borderRadius: '50%', backgroundColor: 'var(--warn-yellow)', px: '0.375rem', py: '0.125rem', fontSize: 'var(--fs-sm)', fontWeight: 600, color: '#1b1b1c', '&:hover': { filter: 'brightness(110%)' } }}
                            >
                              断点({pendingBreakpoints.length})
                            </IconButton>
                          )}

                          {quickbarItems.includes('command') && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => setCommandPaletteOpen(true)}
                                  sx={{ display: 'inline-flex', height: '24px', width: '24px', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
                                >
                                  <AskableGlyph code={GLYPH.COMMAND_KEY} size={15} />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>命令面板 (⇧⌘P)</TooltipContent>
                            </Tooltip>
                          )}

                          {quickbarItems.includes('sysproxy') && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => void toggleSystemProxy()}
                                  sx={[{ display: 'inline-flex', height: '24px', width: '24px', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', '&:hover': { backgroundColor: 'var(--bg-hover)' } }, proxyStatus.overrideSystemProxy ? { color: 'var(--askable-green)' } : proxyStatus.running ? { color: 'var(--warn-yellow)' } : { color: 'var(--text-secondary)' }]}
                                >
                                  <AskableGlyph
                                    code={proxyStatus.overrideSystemProxy ? GLYPH.SYSPROXY_GLOBE : GLYPH.SYSPROXY_GLOBE_OFF}
                                    size={15}
                                  />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>
                                {proxyStatus.overrideSystemProxy ? '系统代理已设置 (F12)' : '系统代理未设置 (F12)'}
                              </TooltipContent>
                            </Tooltip>
                          )}

                          {quickbarItems.includes('cert') && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <IconButton
                                  type="button"
                                  onClick={() => setCAModalOpen(true)}
                                  sx={[{ display: 'inline-flex', height: '24px', width: '24px', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', '&:hover': { backgroundColor: 'var(--bg-hover)' } }, proxyStatus.caTrusted ? { color: 'var(--askable-green)' } : { color: 'var(--warn-yellow)' }]}
                                >
                                  <AskableGlyph
                                    code={GLYPH.SHIELD_CERT}
                                    size={18}
                                  />
                                </IconButton>
                              </TooltipTrigger>
                              <TooltipContent>
                                {proxyStatus.caTrusted ? 'SSL已启用' : 'SSL未启用'}
                              </TooltipContent>
                            </Tooltip>
                          )}
                        </Box>
                      </Box>

                  {/* Unified Debug / Pause + Trash segmented control matching real Askable */}
                  <Box sx={{ display: 'flex', height: '40px', flexShrink: 0, alignItems: 'center', overflow: 'hidden', borderRadius: '6px', borderWidth: '0.5px', borderStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-btn-neutral)' }} className="askable-no-drag">
                    <ButtonBase
                      type="button"
                      onClick={() => void toggleProxy()}
                      sx={{ display: 'inline-flex', height: '100%', width: '100px', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', px: '0.75rem', fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
                    >
                      {proxyStatus.running ? (
                        <>
                          <Pause size={ICON_SM} fill="currentColor" />
                          <Box component="span">暂停</Box>
                        </>
                      ) : (
                        <>
                          <Play size={ICON_SM} fill="currentColor" />
                          <Box component="span">调试</Box>
                        </>
                      )}
                    </ButtonBase>
                    <Box component="span" sx={{ height: '100%', width: '1px', flexShrink: 0, backgroundColor: 'var(--border-subtle)' }} />
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <ButtonBase
                          type="button"
                          onClick={() => void clearTraffic()}
                          sx={{ display: 'inline-flex', height: '100%', width: '36px', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
                        >
                          <AskableGlyph code={GLYPH.TRASH} size={ICON_MD} />
                        </ButtonBase>
                      </TooltipTrigger>
                      <TooltipContent>清除 (⇧⌘R)</TooltipContent>
                    </Tooltip>
                  </Box>
                </Box>
                )}

                {/* Workspace Tab Bar matching real Askable: flush left active tab with top amber bar & open bottom */}
                <Box
                  sx={{
                    display: 'flex',
                    height: 36,
                    minHeight: 36,
                    maxHeight: 36,
                    flexShrink: 0,
                    alignItems: 'stretch',
                    backgroundColor: 'var(--bg-canvas)',
                  }}
                >
                  {/* max-content shrink-wrap so + sits beside the last tab; overflow-x when tabs overflow */}
                  <Box
                    sx={{
                      display: 'flex',
                      height: '100%',
                      minWidth: 0,
                      flex: '0 1 auto',
                      maxWidth: 'calc(100% - 96px)',
                      overflowX: 'auto',
                      overflowY: 'hidden',
                      scrollbarWidth: 'none',
                      '&::-webkit-scrollbar': { display: 'none' },
                    }}
                  >
                    <Box sx={{ display: 'flex', height: '100%', width: 'max-content', alignItems: 'stretch' }}>
                    {tabs.map((tab) => {
                      const isActive = tab.id === activeTab.id;
                      const debugCount = Math.min(totalCount, 9999);
                      return (
                        <ContextMenu key={tab.id}>
                          <ContextMenuTrigger asChild>
                            <ButtonBase
                              type="button"
                              onClick={() => setActiveTab(tab.id)}
                              sx={{
                                position: 'relative',
                                display: 'inline-flex',
                                height: '100%',
                                boxSizing: 'border-box',
                                cursor: 'pointer',
                                alignItems: 'center',
                                gap: '0.375rem',
                                whiteSpace: 'nowrap',
                                px: '0.875rem',
                                // Every tab reserves the 2px top slot; the amber bar floats over it
                                pt: '2px',
                                borderRadius: 0,
                                overflow: 'hidden',
                                fontSize: 'var(--fs-lg)',
                                borderRight: '0.5px solid var(--border-subtle)',
                                borderBottom: '0.5px solid',
                                borderBottomColor: isActive ? 'transparent' : 'var(--border-subtle)',
                                backgroundColor: 'var(--bg-canvas)',
                                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                                ...(tab.kind === 'rest' || tab.kind === 'collection' || tab.kind === 'proto' || tab.kind === 'env'
                                  ? {
                                      maxWidth: 168,
                                      minWidth: 0,
                                      pr: '10px',
                                      '&:hover': {
                                        ...(!isActive ? { backgroundColor: 'var(--bg-hover)' } : {}),
                                        '& .rest-tab-close': { display: 'inline-flex' },
                                        '& .rest-tab-dirty': { visibility: 'hidden' },
                                      },
                                    }
                                  : !isActive
                                    ? { '&:hover': { backgroundColor: 'var(--bg-hover)' } }
                                    : {}),
                                '&::before': {
                                  content: '""',
                                  position: 'absolute',
                                  top: 0,
                                  left: 0,
                                  right: 0,
                                  // Active: amber 2px bar; inactive: keep the top hairline
                                  height: isActive ? '2px' : '0.5px',
                                  backgroundColor: isActive ? 'var(--accent)' : 'var(--border-subtle)',
                                  pointerEvents: 'none',
                                  zIndex: 1,
                                },
                              }}
                            >
                              {tab.kind === 'capture' ? (
                                <>
                                  <AskableGlyph
                                    code={GLYPH.SIGNAL_LIVE}
                                    size={ICON_SM}
                                    sx={proxyStatus.running ? { color: 'var(--text-primary)' } : { color: 'var(--text-secondary)' }}
                                  />
                                  <Box component="span">
                                    调试
                                    <Box component="span" sx={proxyStatus.running ? { color: '#5ec269' } : undefined}>
                                      ({debugCount})
                                    </Box>
                                  </Box>
                                </>
                              ) : tab.kind === 'favorites' ? (
                                <>
                                  <AskableGlyph
                                    code={GLYPH.FAVORITE_HEART}
                                    size={ICON_SM}
                                    sx={{ color: 'inherit' }}
                                  />
                                  <Box component="span">我的收藏</Box>
                                  <ButtonBase
                                    type="button"
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      closeTab(tab.id);
                                    }}
                                    sx={{ display: 'inline-flex', cursor: 'pointer', color: 'var(--text-muted)', '&:hover': { color: 'var(--text-primary)' } }}
                                  >
                                    <X size={ICON_SM} />
                                  </ButtonBase>
                                </>
                              ) : tab.kind === 'session' ? (
                                <>
                                  <AskableGlyph
                                    code={GLYPH.HISTORY_CLOCK}
                                    size={ICON_SM}
                                    sx={{ color: 'inherit' }}
                                  />
                                  <Box component="span">
                                    {tab.title}
                                    <Box component="span" sx={{ color: 'var(--text-secondary)' }}>
                                      ({Math.min(tab.items.length, 9999)})
                                    </Box>
                                  </Box>
                                  <ButtonBase
                                    type="button"
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      closeTab(tab.id);
                                    }}
                                    sx={{ display: 'inline-flex', cursor: 'pointer', color: 'var(--text-muted)', '&:hover': { color: 'var(--text-primary)' } }}
                                  >
                                    <X size={ICON_SM} />
                                  </ButtonBase>
                                </>
                              ) : tab.kind === 'collection' ? (
                                <>
                                  {/* Official collection folder tab: cube + truncated name; hover close; dirty yellow dot */}
                                  <AskableGlyph
                                    code={GLYPH.COLLECTION_DOC}
                                    size={ICON_SM}
                                    sx={{ flexShrink: 0, opacity: 0.95, color: 'inherit' }}
                                  />
                                  <Box
                                    component="span"
                                    sx={{
                                      minWidth: 0,
                                      maxWidth: 112,
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                      fontStyle: tab.dirty ? 'italic' : 'normal',
                                    }}
                                    title={tab.title}
                                  >
                                    {tab.title}
                                  </Box>
                                  <Box
                                    className="rest-tab-trailing"
                                    sx={{
                                      position: 'relative',
                                      width: 16,
                                      height: 16,
                                      flexShrink: 0,
                                      ml: '2px',
                                    }}
                                  >
                                    {tab.dirty ? (
                                      <Box
                                        className="rest-tab-dirty"
                                        sx={{
                                          position: 'absolute',
                                          inset: 0,
                                          m: 'auto',
                                          width: 7,
                                          height: 7,
                                          borderRadius: '50%',
                                          backgroundColor: '#e6b422',
                                        }}
                                      />
                                    ) : null}
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <ButtonBase
                                          type="button"
                                          className="rest-tab-close"
                                          onMouseDown={(e) => e.stopPropagation()}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            closeTab(tab.id);
                                          }}
                                          sx={{
                                            position: 'absolute',
                                            inset: 0,
                                            display: 'none',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            borderRadius: '50%',
                                            backgroundColor: '#3a3a3c',
                                            color: 'var(--text-primary)',
                                            '&:hover': { backgroundColor: '#4a4a4c' },
                                          }}
                                        >
                                          <X size={10} />
                                        </ButtonBase>
                                      </TooltipTrigger>
                                      <TooltipContent>关闭</TooltipContent>
                                    </Tooltip>
                                  </Box>
                                </>
                              ) : tab.kind === 'env' ? (
                                <>
                                  <AskableGlyph
                                    code={GLYPH.SCRIPT_SQRT}
                                    size={ICON_SM}
                                    sx={{ flexShrink: 0, opacity: 0.95, color: 'inherit' }}
                                  />
                                  <Box
                                    component="span"
                                    sx={{
                                      minWidth: 0,
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {tab.title}
                                  </Box>
                                  <Box
                                    sx={{
                                      position: 'relative',
                                      width: 16,
                                      height: 16,
                                      flexShrink: 0,
                                      ml: '2px',
                                    }}
                                  >
                                    {tab.dirty ? (
                                      <Box
                                        className="rest-tab-dirty"
                                        sx={{
                                          position: 'absolute',
                                          inset: 0,
                                          m: 'auto',
                                          width: 7,
                                          height: 7,
                                          borderRadius: '50%',
                                          backgroundColor: '#e6b422',
                                        }}
                                      />
                                    ) : null}
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <ButtonBase
                                          type="button"
                                          className="rest-tab-close"
                                          onMouseDown={(e) => e.stopPropagation()}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            closeTab(tab.id);
                                          }}
                                          sx={{
                                            position: 'absolute',
                                            inset: 0,
                                            display: 'none',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            borderRadius: '50%',
                                            backgroundColor: '#3a3a3c',
                                            color: 'var(--text-primary)',
                                            '&:hover': { backgroundColor: '#4a4a4c' },
                                          }}
                                        >
                                          <X size={10} />
                                        </ButtonBase>
                                      </TooltipTrigger>
                                      <TooltipContent>关闭</TooltipContent>
                                    </Tooltip>
                                  </Box>
                                </>
                              ) : tab.kind === 'proto' ? (
                                <>
                                  <AskableGlyph
                                    code={GLYPH.SPEC_PROTOBUF}
                                    size={ICON_SM}
                                    sx={{ flexShrink: 0, opacity: 0.9 }}
                                  />
                                  <Box
                                    component="span"
                                    sx={{
                                      minWidth: 0,
                                      maxWidth: 112,
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                    title={tab.title}
                                  >
                                    {tab.title}
                                  </Box>
                                  <Box
                                    className="rest-tab-trailing"
                                    sx={{
                                      position: 'relative',
                                      width: 16,
                                      height: 16,
                                      flexShrink: 0,
                                      ml: '2px',
                                    }}
                                  >
                                    {tab.dirty ? (
                                      <Box
                                        className="rest-tab-dirty"
                                        sx={{
                                          position: 'absolute',
                                          inset: 0,
                                          m: 'auto',
                                          width: 7,
                                          height: 7,
                                          borderRadius: '50%',
                                          backgroundColor: '#e6b422',
                                        }}
                                      />
                                    ) : null}
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <ButtonBase
                                          type="button"
                                          className="rest-tab-close"
                                          onMouseDown={(e) => e.stopPropagation()}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            closeTab(tab.id);
                                          }}
                                          sx={{
                                            position: 'absolute',
                                            inset: 0,
                                            display: 'none',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            borderRadius: '50%',
                                            backgroundColor: '#3a3a3c',
                                            color: 'var(--text-primary)',
                                            '&:hover': { backgroundColor: '#4a4a4c' },
                                          }}
                                        >
                                          <X size={10} />
                                        </ButtonBase>
                                      </TooltipTrigger>
                                      <TooltipContent>关闭</TooltipContent>
                                    </Tooltip>
                                  </Box>
                                </>
                              ) : (
                                <>
                                  {/* AskableDesign: HTTP / Raw / WebSocket */}
                                  <AskableGlyph
                                    code={
                                      tab.apiKind === 'raw'
                                        ? GLYPH.API_RAW
                                        : tab.apiKind === 'websocket'
                                          ? GLYPH.API_WEBSOCKET
                                          : tab.apiKind === 'grpc'
                                            ? GLYPH.API_GRPC
                                            : GLYPH.API_HTTP
                                    }
                                    size={ICON_SM}
                                    sx={{ flexShrink: 0, opacity: 0.9 }}
                                  />
                                  <Box
                                    component="span"
                                    sx={{
                                      minWidth: 0,
                                      maxWidth: 112,
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                    title={tab.title}
                                  >
                                    {tab.title}
                                  </Box>
                                  <Box
                                    className="rest-tab-trailing"
                                    sx={{
                                      position: 'relative',
                                      width: 16,
                                      height: 16,
                                      flexShrink: 0,
                                      ml: '2px',
                                    }}
                                  >
                                    {tab.dirty ? (
                                      <Box
                                        className="rest-tab-dirty"
                                        sx={{
                                          position: 'absolute',
                                          inset: 0,
                                          m: 'auto',
                                          width: 7,
                                          height: 7,
                                          borderRadius: '50%',
                                          backgroundColor: '#e6b422',
                                        }}
                                      />
                                    ) : null}
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <ButtonBase
                                          type="button"
                                          className="rest-tab-close"
                                          onMouseDown={(e) => e.stopPropagation()}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            closeTab(tab.id);
                                          }}
                                          sx={{
                                            position: 'absolute',
                                            inset: 0,
                                            display: 'none',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            borderRadius: '50%',
                                            backgroundColor: '#3a3a3c',
                                            color: 'var(--text-primary)',
                                            '&:hover': { backgroundColor: '#4a4a4c' },
                                          }}
                                        >
                                          <X size={10} />
                                        </ButtonBase>
                                      </TooltipTrigger>
                                      <TooltipContent>关闭</TooltipContent>
                                    </Tooltip>
                                  </Box>
                                </>
                              )}
                            </ButtonBase>
                          </ContextMenuTrigger>
                          <ContextMenuContent sx={{ width: '168px' }}>
                            {tab.kind === 'capture' && (
                              <ContextMenuItem
                                disabled={totalCount === 0}
                                onSelect={() => void migrateLiveToNewSession()}
                              >
                                <AskableGlyph code={GLYPH.HISTORY_CLOCK} size={ICON_SM} />
                                <Box component="span">新会话</Box>
                              </ContextMenuItem>
                            )}
                            {tab.kind === 'session' && (
                              <ContextMenuItem onSelect={() => void activateSession(tab.id)}>
                                <AskableGlyph code={GLYPH.SIGNAL_LIVE} size={ICON_SM} />
                                <Box component="span">激活会话</Box>
                              </ContextMenuItem>
                            )}
                            {(tab.kind === 'capture' || tab.kind === 'session' || tab.kind === 'favorites') && (
                              <ContextMenuItem
                                onSelect={() => void (tab.kind === 'favorites' ? clearFavorites() : clearTraffic(tab.id))}
                              >
                                <Trash2 size={ICON_SM} />
                                <Box component="span" sx={{ flex: '1 1 0%' }}>清除</Box>
                                {tab.kind !== 'favorites' && (
                                  <Box component="span" sx={{ fontSize: 'var(--fs-xs)', opacity: 0.6 }}>⇧⌘R</Box>
                                )}
                              </ContextMenuItem>
                            )}
                            <ContextMenuItem onSelect={() => openNewRestTab()}>
                              <Plus size={ICON_SM} />
                              <Box component="span">新建 HTTP 请求</Box>
                            </ContextMenuItem>
                            <ContextMenuSeparator />
                            {tab.kind !== 'capture' && (
                              <ContextMenuItem onSelect={() => closeTab(tab.id)}>
                                关闭
                              </ContextMenuItem>
                            )}
                            <ContextMenuItem
                              disabled={tabs.length <= 1}
                              onSelect={() => {
                                for (const t of tabs) {
                                  if (t.id !== tab.id && t.kind !== 'capture') closeTab(t.id);
                                }
                              }}
                            >
                              关闭其他
                            </ContextMenuItem>
                            <ContextMenuItem
                              disabled={tabs.filter((t) => t.kind === 'rest').length === 0}
                              onSelect={() => {
                                for (const t of tabs) {
                                  if (t.kind === 'rest') closeTab(t.id);
                                }
                              }}
                            >
                              关闭所有 REST 标签
                            </ContextMenuItem>
                          </ContextMenuContent>
                        </ContextMenu>
                      );
                    })}
                    </Box>
                  </Box>

                  {/* + sits immediately after the last tab; menu portals above the clamped row */}
                  <Box
                    sx={{
                      position: 'relative',
                      display: 'flex',
                      flexShrink: 0,
                      height: '100%',
                      alignItems: 'center',
                      borderBottomWidth: '0.5px',
                      borderBottomStyle: 'solid',
                      borderColor: 'var(--border-subtle)',
                      pl: '0.375rem',
                      pr: '0.25rem',
                    }}
                  >
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => {
                        if (prefs.quickCreateHttp) {
                          openNewRestTab();
                          setPlusMenuOpen(false);
                        } else {
                          setPlusMenuOpen((v) => !v);
                        }
                        setPlusSpecOpen(false);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setPlusMenuOpen((v) => !v);
                        setPlusSpecOpen(false);
                      }}
                      sx={{ height: '1.75rem', width: '1.75rem', color: 'var(--text-secondary)' }}
                    >
                      <Plus size={ICON_MD} />
                    </Button>

                    {plusMenuOpen && (
                      <Box
                        onMouseLeave={() => {
                          setPlusMenuOpen(false);
                          setPlusSpecOpen(false);
                        }}
                        sx={{
                          position: 'absolute',
                          left: '0.375rem',
                          top: '2rem',
                          zIndex: 1200,
                          width: '200px',
                          borderRadius: '6px',
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-elevated)',
                          py: '4px',
                          boxShadow: 'var(--shadow-popup)',
                        }}
                      >
                        {(
                          [
                            {
                              key: 'http',
                              label: '新建HTTP',
                              icon: <AskableGlyph code={GLYPH.API_HTTP} size={ICON_SM} />,
                              onClick: () => openNewRestTab(),
                            },
                            {
                              key: 'raw',
                              label: '新建HTTP报文',
                              icon: <AskableGlyph code={GLYPH.API_RAW} size={ICON_SM} />,
                              onClick: () =>
                                openNewRestTab({
                                  method: 'GET',
                                  url: '',
                                  apiKind: 'raw',
                                  bodyType: 'raw',
                                  body: DEFAULT_RAW_HTTP_MESSAGE,
                                }),
                            },
                            {
                              key: 'ws',
                              label: '新建WebSocket',
                              icon: <AskableGlyph code={GLYPH.API_WEBSOCKET} size={ICON_SM} />,
                              onClick: () =>
                                openNewRestTab({
                                  method: 'GET',
                                  url: '',
                                  apiKind: 'websocket',
                                  bodyType: 'text',
                                  body: '',
                                  proxyMode: 'none',
                                  wsPingIntervalSec: 30,
                                }),
                            },
                            {
                              key: 'grpc',
                              label: '新建gRPC',
                              icon: <AskableGlyph code={GLYPH.API_GRPC} size={ICON_SM} />,
                              onClick: () =>
                                openNewRestTab({
                                  method: 'POST',
                                  url: '',
                                  apiKind: 'grpc',
                                  bodyType: 'json',
                                  body: '{}',
                                  proxyMode: 'none',
                                }),
                            },
                          ] as const
                        ).map((item) => (
                          <ButtonBase
                            key={item.key}
                            type="button"
                            onClick={() => {
                              setPlusMenuOpen(false);
                              setPlusSpecOpen(false);
                              item.onClick();
                            }}
                            sx={plusMenuItemSx}
                          >
                            <Box sx={plusMenuIconSx}>{item.icon}</Box>
                            <Box component="span" sx={{ flex: '1 1 auto', minWidth: 0 }}>
                              {item.label}
                            </Box>
                          </ButtonBase>
                        ))}

                        <Box sx={{ my: '4px', height: '1px', backgroundColor: 'var(--border-subtle)' }} />

                        {/* 新建规范文件 → Protobuf submenu */}
                        <Box
                          sx={{ position: 'relative' }}
                          onMouseEnter={() => setPlusSpecOpen(true)}
                          onMouseLeave={() => setPlusSpecOpen(false)}
                        >
                          <ButtonBase type="button" sx={plusMenuItemSx}>
                            <Box sx={plusMenuIconSx}>
                              <AskableGlyph code={GLYPH.SPEC_FILE} size={ICON_SM} />
                            </Box>
                            <Box component="span" sx={{ flex: '1 1 auto', minWidth: 0 }}>
                              新建规范文件
                            </Box>
                            <ChevronRight size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
                          </ButtonBase>
                          {plusSpecOpen && (
                            <Box
                              sx={{
                                position: 'absolute',
                                left: '100%',
                                top: '-4px',
                                ml: '4px',
                                zIndex: 1201,
                                minWidth: '140px',
                                borderRadius: '6px',
                                border: '1px solid var(--border-strong)',
                                backgroundColor: 'var(--bg-elevated)',
                                py: '4px',
                                boxShadow: 'var(--shadow-popup)',
                              }}
                            >
                              <ButtonBase
                                type="button"
                                onClick={() => {
                                  setPlusMenuOpen(false);
                                  setPlusSpecOpen(false);
                                  openNewProtoTab();
                                }}
                                sx={plusMenuItemSx}
                              >
                                <Box sx={plusMenuIconSx}>
                                  <AskableGlyph code={GLYPH.SPEC_PROTOBUF} size={ICON_SM} />
                                </Box>
                                <Box component="span">Protobuf</Box>
                              </ButtonBase>
                            </Box>
                          )}
                        </Box>

                        <Box sx={{ my: '4px', height: '1px', backgroundColor: 'var(--border-subtle)' }} />

                        <ButtonBase
                          type="button"
                          onClick={() => {
                            setPlusMenuOpen(false);
                            setPlusSpecOpen(false);
                            void handleImportFromClipboard();
                          }}
                          sx={plusMenuItemSx}
                        >
                          <Box sx={plusMenuIconSx}>
                            <AskableGlyph code={GLYPH.CLIPBOARD} size={ICON_SM} />
                          </Box>
                          <Box component="span" sx={{ flex: '1 1 auto', minWidth: 0 }}>
                            从剪贴板导入
                          </Box>
                        </ButtonBase>
                      </Box>
                    )}
                  </Box>

                  {/* Remaining hairline strip + environment control on the far right */}
                  <Box
                    sx={{
                      flex: '1 1 0%',
                      minWidth: 0,
                      height: '100%',
                      borderBottomWidth: '0.5px',
                      borderBottomStyle: 'solid',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                  <Box
                    sx={{
                      display: 'flex',
                      flexShrink: 0,
                      height: '100%',
                      alignItems: 'center',
                      borderBottomWidth: '0.5px',
                      borderBottomStyle: 'solid',
                      borderColor: 'var(--border-subtle)',
                      pr: '0.875rem',
                    }}
                  >
                    <EnvironmentMenuButton />
                  </Box>
                </Box>

                {/* Active Workspace Body */}
                <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, flexDirection: 'column', overflow: 'hidden' }}>
                  {activeTab.kind === 'capture' || activeTab.kind === 'favorites' || activeTab.kind === 'session' ? (
                    <>
                      {activeTab.kind !== 'session' && <FilterBar />}
                      <Box sx={{ flex: '1 1 0%', minHeight: 0, borderTopWidth: '0.5px', borderTopStyle: 'solid', borderColor: 'var(--border-subtle)' }}>
                        {inspectorOpen && inspectorMaximized ? (
                          <Box
                            sx={{
                              display: 'flex',
                              height: '100%',
                              flexDirection: prefs.splitDirection === 'vertical' ? 'column' : 'row',
                            }}
                          >
                            <Box
                              sx={
                                prefs.splitDirection === 'vertical'
                                  ? {
                                      display: 'flex',
                                      height: '26px',
                                      flexShrink: 0,
                                      alignItems: 'center',
                                      justifyContent: 'flex-end',
                                      px: '0.5rem',
                                      borderBottom: '0.5px solid var(--border-subtle)',
                                      backgroundColor: 'var(--bg-panel)',
                                    }
                                  : {
                                      display: 'flex',
                                      width: '26px',
                                      flexShrink: 0,
                                      flexDirection: 'column',
                                      alignItems: 'center',
                                      pt: '0.45rem',
                                      borderRight: '0.5px solid var(--border-subtle)',
                                      backgroundColor: 'var(--bg-panel)',
                                    }
                              }
                            >
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <ButtonBase
                                    type="button"
                                    aria-label="展开"
                                    onClick={() => setInspectorMaximized(false)}
                                    sx={{
                                      display: 'inline-flex',
                                      height: '1.25rem',
                                      width: '1.25rem',
                                      cursor: 'pointer',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      borderRadius: '0.25rem',
                                      color: 'var(--text-secondary)',
                                      '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                                    }}
                                  >
                                    <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
                                      <path
                                        d={
                                          prefs.splitDirection === 'vertical'
                                            ? 'M1.5 3L5 7.2L8.5 3H1.5Z'
                                            : 'M3 1.5L7.2 5L3 8.5V1.5Z'
                                        }
                                      />
                                    </svg>
                                  </ButtonBase>
                                </TooltipTrigger>
                                <TooltipContent>展开</TooltipContent>
                              </Tooltip>
                            </Box>
                            <Box sx={{ flex: '1 1 0%', minWidth: 0, minHeight: 0 }}>
                              <TrafficInspector />
                            </Box>
                          </Box>
                        ) : (
                          <ResizablePanelGroup orientation={prefs.splitDirection}>
                            <ResizablePanel defaultSize={inspectorOpen ? '50%' : '100%'} minSize={180}>
                              {previewMode && activeTab.kind !== 'session' ? <TrafficPreviewGrid /> : <VirtualTrafficTable />}
                            </ResizablePanel>
                            {inspectorOpen && (
                              <>
                                <ResizableHandle orientation={prefs.splitDirection} />
                                <ResizablePanel defaultSize="50%" minSize={180}>
                                  <TrafficInspector />
                                </ResizablePanel>
                              </>
                            )}
                          </ResizablePanelGroup>
                        )}
                      </Box>
                    </>
                  ) : activeTab.kind === 'rest' ? (
                    activeTab.apiKind === 'raw' ? (
                      <RawHttpView tab={activeTab} />
                    ) : activeTab.apiKind === 'websocket' ? (
                      <WebSocketView tab={activeTab} />
                    ) : activeTab.apiKind === 'grpc' ? (
                      <GrpcView tab={activeTab} />
                    ) : (
                      <RestView tab={activeTab} />
                    )
                  ) : activeTab.kind === 'collection' ? (
                    <CollectionView tab={activeTab} />
                  ) : activeTab.kind === 'env' ? (
                    <EnvironmentTabView tab={activeTab} />
                  ) : activeTab.kind === 'proto' ? (
                    <ProtoEditorView tab={activeTab} />
                  ) : null}
                </Box>
              </Box>
            </ResizablePanel>
          </ResizablePanelGroup>
        </Box>

        {/* Bottom Status Bar (31px, #393939) — exact icons matching diff_bottom.png */}
        <Box sx={{ position: 'relative', display: 'flex', height: '31px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderTopWidth: '0.5px', borderTopStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-chrome)', px: '0.625rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
          <Box sx={{ display: 'flex', width: '160px', alignItems: 'center', gap: '0.625rem', pl: '0.125rem' }}>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  type="button"
                  onClick={() => void toggleWorkbenchVisible()}
                  sx={{ display: 'inline-flex', height: '1.5rem', width: '1.5rem', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
                >
                  <AskableGlyph code={GLYPH.SIDEBAR_TOGGLE} size={ICON_MD} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>{prefs.workbenchVisible ? '折叠侧边栏 (⇧⌘[)' : '展开侧边栏 (⇧⌘[)'}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  type="button"
                  onClick={() => toggleZenMode()}
                  sx={[{ display: 'inline-flex', height: '1.5rem', width: '1.5rem', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '0.25rem', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }, zenMode ? { color: 'var(--warn-yellow)' } : { color: 'var(--text-secondary)' }]}
                >
                  <AskableGlyph code={GLYPH.EXPAND_ZEN} size={ICON_MD} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>{zenMode ? '退出禅模式 (⇧⌘\\)' : '进入禅模式 (⇧⌘\\)'}</TooltipContent>
            </Tooltip>
          </Box>
          <Box
            sx={{
              flex: '1 1 0%',
              minWidth: 0,
              px: '0.75rem',
              textAlign: 'center',
              fontSize: 'var(--fs-base)',
              color: 'var(--text-secondary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {statusBarCenter}
          </Box>
          <Box sx={{ display: 'flex', width: '210px', alignItems: 'center', justifyContent: 'flex-end', gap: '1rem', pr: '0.25rem' }}>
            {updateAvailable && (
              <ButtonBase
                type="button"
                onClick={() => setUpdateModalOpen(true)}
                sx={{ cursor: 'pointer', borderRadius: '0.25rem', px: '0.375rem', py: '0.125rem', fontSize: 'var(--fs-sm)', fontWeight: 500, color: 'var(--warn-yellow)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
              >
                {updateStatus.phase === 'downloading' ? `下载 ${updateStatus.percent || 0}%` : updateStatus.phase === 'downloaded' ? '安装更新' : '新版本'}
              </ButtonBase>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  sx={{ height: '1.5rem', width: '1.5rem', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }}
                  onClick={() => setShortcutsModalOpen(true)}
                >
                  <AskableGlyph code={GLYPH.LIGHTNING} size={ICON_SM} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>快捷键</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  data-notification-trigger="true"
                  sx={[{ height: '1.5rem', width: '1.5rem', '&:hover': { color: 'var(--text-primary)' } }, notificationPopoverOpen ? { color: 'var(--warn-yellow)' } : { color: 'var(--text-secondary)' }]}
                  onClick={() => setNotificationPopoverOpen(!notificationPopoverOpen)}
                >
                  <BellDotIcon size={ICON_SM} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>通知</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  sx={[{ height: '1.5rem', width: '1.5rem', '&:hover': { color: 'var(--text-primary)' } }, prefs.splitDirection === 'vertical' ? { color: 'var(--accent)' } : { color: 'var(--text-secondary)' }]}
                  onClick={() => void toggleSplitDirection()}
                >
                  {prefs.splitDirection === 'horizontal' ? (
                    <HorizontalSplitIcon size={ICON_SM} />
                  ) : (
                    <VerticalSplitIcon size={ICON_SM} />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {prefs.splitDirection === 'vertical' ? '垂直布局 (⇧⌘])' : '水平布局 (⇧⌘])'}
              </TooltipContent>
            </Tooltip>
          </Box>
        </Box>

        <RewriteManagerModal />
        <RewriteRuleModal />
        <CertModal />
        <SettingsModal />
        <AccountModal />
        <UpgradeModal />
        <UpdateModal />
        <AboutModal />
        <CommandPaletteModal />
        <MCPClientsModal />
        <ReverseProxyModal />
        <ReportInboxModal />
        <AccessTokenModal />
        <EditReplayModal />
        <ReplayOptionsModal />
        <NoteModal />
        <SaveApiModal />
        <SaveProtoModal />
        <CollectionUnsavedCloseModal />
        <EnvUnsavedCloseModal />
        <AutoHighlightModal />
        <ViewUrlModal />
        <ViewQrModal />
        <ViewIpLookupModal />
        <ViewCodegenModal />
        <CompareModal />
        <BookmarkHostModal />
        <AddBookmarkModal />
        <PortModal />
        <CustomizeQuickbarModal />
        <SaveSearchModal />
        <CommunityModal />
        <KeyboardShortcutsModal />
        <NotificationPopover />
        <BreakpointManagerModal />
        <GatewayManagerModal />
        <MirrorManagerModal />
        <SSLProxyManagerModal />
        <InterceptionModal />
        <ToolboxModal />
        <ScriptManagerModal />
        <ScriptModal />
        <InfoModal />

        <Snackbar
          open={Boolean(toast)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
          slots={{ transition: Slide }}
          onClose={(_e, reason) => {
            if (reason === 'escapeKeyDown') {
              useAppStore.setState({ toast: null });
            }
          }}
          message={(toast ?? lastToastRef.current).message}
          sx={{
            zIndex: 1300,
            bottom: { xs: '4.5rem', sm: '4.5rem' },
          }}
          slotProps={{
            content: {
              sx: {
                minWidth: { xs: 'auto', sm: 'auto' },
                flexGrow: { xs: 0, sm: 0 },
                borderRadius: '6px',
                border:
                  (toast ?? lastToastRef.current).variant === 'error'
                    ? '1px solid color-mix(in srgb, var(--status-5xx) 55%, var(--border-strong))'
                    : '1px solid var(--border-strong)',
                borderLeft:
                  (toast ?? lastToastRef.current).variant === 'error'
                    ? '3px solid var(--status-5xx)'
                    : '1px solid var(--border-strong)',
                backgroundColor:
                  (toast ?? lastToastRef.current).variant === 'error'
                    ? 'color-mix(in srgb, var(--status-5xx) 12%, var(--bg-elevated))'
                    : 'var(--bg-elevated)',
                px: '0.875rem',
                py: '0.5rem',
                fontSize: 'var(--fs-base)',
                fontWeight: 400,
                lineHeight: 'normal',
                color:
                  (toast ?? lastToastRef.current).variant === 'error'
                    ? 'var(--status-5xx)'
                    : 'var(--text-primary)',
                boxShadow: 'var(--shadow-popup)',
                '& .MuiSnackbarContent-message': {
                  p: 0,
                  lineHeight: 'inherit',
                },
              },
            },
          }}
        />
      </Box>
    </TooltipProvider>
  );
}

/** Plus-menu row — match official: fixed icon column, gray hover (not accent fill). */
const plusMenuItemSx = {
  display: 'flex',
  width: '100%',
  cursor: 'pointer',
  alignItems: 'center',
  gap: '10px',
  borderRadius: 0,
  px: '12px',
  py: '7px',
  textAlign: 'left',
  fontSize: 'var(--fs-base)',
  color: 'var(--text-primary)',
  '&:hover': { backgroundColor: 'var(--bg-hover)' },
} as const;

const plusMenuIconSx = {
  width: 16,
  height: 16,
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: 'var(--text-secondary)',
} as const;

const RAIL_NAV_ITEMS = [
  { id: 'capture', tooltip: '工作台 (F1)', glyph: GLYPH.CAPTURE_ORBIT },
  { id: 'collections', tooltip: '集合 (F2)', glyph: GLYPH.COLLECTION_DOC },
  { id: 'environments', tooltip: '环境变量 (F3)', glyph: GLYPH.SCRIPT_SQRT },
  { id: 'history', tooltip: '历史 (F4)', glyph: GLYPH.HISTORY_CLOCK },
  { id: 'mobile', tooltip: '设备 (F5)', glyph: GLYPH.MOBILE_PROXY },
  { id: 'tools', tooltip: '工具箱 (F6)', glyph: GLYPH.TOOLS_WRENCH },
] as const;

/** Rail tab row height — MUI indicator uses full row height so the amber bar reads longer. */
const RAIL_ITEM_H = 48;

const RailNavTab = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<typeof MuiTab> & { tooltip: string }
>(({ tooltip, ...tabProps }, ref) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <MuiTab ref={ref} {...tabProps} />
    </TooltipTrigger>
    <TooltipContent side="right">{tooltip}</TooltipContent>
  </Tooltip>
));
RailNavTab.displayName = 'RailNavTab';

const RailButton: React.FC<{
  active: boolean;
  tooltip: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ active, tooltip, onClick, children }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <ButtonBase
        type="button"
        disableRipple
        focusRipple={false}
        onClick={(e) => {
          e.currentTarget.blur();
          onClick();
        }}
        sx={[
          { position: 'relative', display: 'inline-flex', height: '40px', width: '100%', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' },
          active
            ? { color: 'var(--text-primary)' }
            : {
                color: 'var(--text-secondary)',
                '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
              },
        ]}
      >
        {children}
      </ButtonBase>
    </TooltipTrigger>
    <TooltipContent side="right">{tooltip}</TooltipContent>
  </Tooltip>
);

export default App;
