import Box from '@mui/material/Box';
import { TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Pin,
  Trash2,
  Wand2,
} from 'lucide-react';
import { ICON_SM, ICON_MD } from '../../designsystem/iconSizes';
import { AppRealIcon, MediaIcon } from '../atoms/Badges';
import { GLYPH, AskableGlyph } from '../atoms/AskableIcons';
import type { DomainNode, DomainPathNode } from '../../types/models';
import { useAppStore } from '../../store/appStore';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Scrollbar,
} from '../ui';

/** 侧栏树行前置 icon：父级 / 子级差一号 */
const SIDEBAR_ICON = ICON_MD; // 16
const SIDEBAR_ICON_CHILD = ICON_SM; // 14

export const WorkbenchSidebar: React.FC = () => {
  const workbench = useAppStore((s) => s.workbench);
  const items = useAppStore((s) => s.items);
  const selectedId = useAppStore((s) => s.selectedId);
  const appIcons = useAppStore((s) => s.appIcons);
  const filterQuery = useAppStore((s) => s.filterQuery);
  const setFilterQuery = useAppStore((s) => s.setFilterQuery);
  const selectRecord = useAppStore((s) => s.selectRecord);
  const clearDomain = useAppStore((s) => s.clearDomain);
  const clearOthersByDomain = useAppStore((s) => s.clearOthersByDomain);
  const clearByApp = useAppStore((s) => s.clearByApp);
  const clearOthersByApp = useAppStore((s) => s.clearOthersByApp);
  const clearBookmarkFolder = useAppStore((s) => s.clearBookmarkFolder);
  const deleteBookmarkItem = useAppStore((s) => s.deleteBookmarkItem);
  const openBookmarkHostModal = useAppStore((s) => s.openBookmarkHostModal);
  const clearFavorites = useAppStore((s) => s.clearFavorites);
  const openFavoritesTab = useAppStore((s) => s.openFavoritesTab);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const pinnedApps = useAppStore((s) => s.pinnedApps);
  const pinnedDomains = useAppStore((s) => s.pinnedDomains);
  const pinnedDevices = useAppStore((s) => s.pinnedDevices);
  const togglePinnedApp = useAppStore((s) => s.togglePinnedApp);
  const togglePinnedDomain = useAppStore((s) => s.togglePinnedDomain);
  const togglePinnedDevice = useAppStore((s) => s.togglePinnedDevice);
  const openRewriteRuleModal = useAppStore((s) => s.openRewriteRuleModal);
  const showToast = useAppStore((s) => s.showToast);

  const [favOpen, setFavOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(true);
  const [devicesOpen, setDevicesOpen] = useState(true);
  const [appsOpen, setAppsOpen] = useState(true);
  const [domainsOpen, setDomainsOpen] = useState(true);
  const [structureOpen, setStructureOpen] = useState(true);
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [expandedBookmarkFolders, setExpandedBookmarkFolders] = useState<Record<string, boolean>>({
    pinned: true,
  });
  const [wbSearch, setWbSearch] = useState('');

  const selectedBookmarks = filterQuery.selectedBookmarks ?? [];
  const selectedDevices = filterQuery.selectedDevices ?? [];
  const selectedApps = filterQuery.selectedApps ?? [];
  const selectedDomains = filterQuery.selectedDomains ?? [];
  const favCount = workbench.favoriteCount ?? 0;
  const deviceList = workbench.devices ?? [];
  const deviceApps = workbench.deviceApps ?? {};
  const appHosts = workbench.appHosts ?? {};

  const selectedRow = useMemo(
    () => (selectedId ? items.find((r) => r.id === selectedId) ?? null : null),
    [items, selectedId]
  );
  const selectedStructKey = useMemo(() => {
    if (!selectedRow || !selectedRow.host) return '';
    const p = selectedRow.path && selectedRow.path !== '/' ? selectedRow.path.replace(/\/+$/, '') : '';
    return p ? `${selectedRow.host}${p}` : selectedRow.host;
  }, [selectedRow]);

  useEffect(() => {
    if (!selectedRow || !selectedRow.host) return;
    const rawPath = (selectedRow.path || '').replace(/^\/+|\/+$/g, '');
    const parts = rawPath ? rawPath.split('/').filter(Boolean) : [];
    if (parts.length === 0) return;
    setExpandedNodes((prev) => {
      const next = { ...prev, [selectedRow.host]: true };
      let acc = selectedRow.host;
      // Expand intermediate folder segments up to the parent of the leaf
      for (let i = 0; i < parts.length - 1 && i < 9; i++) {
        acc += `/${parts[i]}`;
        next[acc] = true;
      }
      return next;
    });
  }, [selectedId, selectedRow]);

  const appsAllowedByDevices = useMemo(() => {
    if (selectedDevices.length === 0) return null;
    const allowed = new Set<string>();
    for (const device of selectedDevices) {
      for (const app of deviceApps[device] ?? []) allowed.add(app);
    }
    return allowed;
  }, [selectedDevices, deviceApps]);

  const hostsAllowedByApps = (apps: string[]) => {
    const allowed = new Set<string>();
    for (const app of apps) {
      for (const host of appHosts[app] ?? []) allowed.add(host);
    }
    return allowed;
  };

  const filteredDevices = useMemo(() => {
    const q = wbSearch.trim().toLowerCase();
    const list = q
      ? deviceList.filter((d) => d.name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q))
      : deviceList;
    return [...list].sort((a, b) => {
      const pa = pinnedDevices.includes(a.id) ? 0 : 1;
      const pb = pinnedDevices.includes(b.id) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      if (a.id === '本机') return -1;
      if (b.id === '本机') return 1;
      return a.name.localeCompare(b.name);
    });
  }, [deviceList, wbSearch, pinnedDevices]);

  const filteredApps = useMemo(() => {
    const q = wbSearch.trim().toLowerCase();
    let list = workbench.applications;
    // 勾选设备后：应用只保留属于任一选中设备的（多选为 OR）
    if (appsAllowedByDevices) {
      list = list.filter(
        (a) => appsAllowedByDevices.has(a.appId) || appsAllowedByDevices.has(a.appName)
      );
    }
    if (q) {
      list = list.filter((a) => a.appName.toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => {
      const pa = pinnedApps.includes(a.appId) ? 0 : 1;
      const pb = pinnedApps.includes(b.appId) ? 0 : 1;
      return pa - pb;
    });
  }, [workbench.applications, wbSearch, pinnedApps, appsAllowedByDevices]);

  const filteredDomains = useMemo(() => {
    const q = wbSearch.trim().toLowerCase();
    let list = workbench.domains;
    if (selectedApps.length > 0) {
      // 勾选应用后：域名只保留属于任一选中应用的
      const allowed = hostsAllowedByApps(selectedApps);
      list = list.filter((d) => allowed.has(d.host));
    } else if (appsAllowedByDevices) {
      // 只勾选设备：域名 = 这些设备下全部应用的域名
      const apps = [...appsAllowedByDevices];
      const allowed = hostsAllowedByApps(apps);
      list = list.filter((d) => allowed.has(d.host));
    }
    if (q) {
      list = list.filter((d) => d.host.toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => {
      const pa = pinnedDomains.includes(a.host) ? 0 : 1;
      const pb = pinnedDomains.includes(b.host) ? 0 : 1;
      return pa - pb;
    });
  }, [workbench.domains, wbSearch, pinnedDomains, selectedApps, appsAllowedByDevices, appHosts]);

  const toggleDevice = (deviceId: string) => {
    void setFilterQuery((prev) => {
      const list = prev.selectedDevices ?? [];
      const exists = list.includes(deviceId);
      const nextDevices = exists ? list.filter((d) => d !== deviceId) : [...list, deviceId];
      let nextApps = prev.selectedApps ?? [];
      let nextDomains = prev.selectedDomains ?? [];

      if (nextDevices.length > 0) {
        const allowedApps = new Set<string>();
        for (const device of nextDevices) {
          for (const app of deviceApps[device] ?? []) allowedApps.add(app);
        }
        // 已有应用勾选，且存在不属于选中设备的 → 清空全部应用勾选
        if (nextApps.length > 0 && nextApps.some((app) => !allowedApps.has(app))) {
          nextApps = [];
        }
        const appsForDomains = nextApps.length > 0 ? nextApps : [...allowedApps];
        const allowedHosts = hostsAllowedByApps(appsForDomains);
        // 已有域名勾选，且存在不属于当前设备/应用链的 → 清空全部域名勾选
        if (
          nextDomains.length > 0 &&
          nextDomains.some((key) => !allowedHosts.has(key.split('/')[0] || key))
        ) {
          nextDomains = [];
        }
      }

      // 官方：设备/应用/域名 与 书签 互斥；勾选设备时清掉书签
      return {
        ...prev,
        selectedBookmarks: [],
        onlyBookmarked: false,
        selectedDevices: nextDevices,
        selectedApps: nextApps,
        selectedDomains: nextDomains,
      };
    });
  };

  const toggleApp = (appKey: string) => {
    void setFilterQuery((prev) => {
      const list = prev.selectedApps ?? [];
      const exists = list.includes(appKey);
      const nextApps = exists ? list.filter((a) => a !== appKey) : [...list, appKey];
      let nextDomains = prev.selectedDomains ?? [];
      // 已有域名勾选，且其中存在不属于当前选中应用的 → 清空全部域名勾选
      if (nextApps.length > 0 && nextDomains.length > 0) {
        const allowed = hostsAllowedByApps(nextApps);
        const hasForeign = nextDomains.some((key) => !allowed.has(key.split('/')[0] || key));
        if (hasForeign) nextDomains = [];
      }
      return {
        ...prev,
        selectedBookmarks: [],
        onlyBookmarked: false,
        selectedApps: nextApps,
        selectedDomains: nextDomains,
      };
    });
  };

  const toggleDomain = (key: string) => {
    void setFilterQuery((prev) => {
      const list = prev.selectedDomains ?? [];
      const exists = list.includes(key);
      return {
        ...prev,
        selectedBookmarks: [],
        onlyBookmarked: false,
        selectedDomains: exists ? list.filter((d) => d !== key) : [...list, key],
      };
    });
  };

  const bookmarkPatternKey = (host: string, path?: string) => {
    const p = (path || '').replace(/\/+$/, '');
    if (!p || p === '/') return host;
    return `${host}/${p.replace(/^\//, '')}`;
  };

  const toggleBookmarkPattern = (key: string) => {
    void setFilterQuery((prev) => {
      const list = prev.selectedBookmarks ?? [];
      const exists = list.some((h) => h.toLowerCase() === key.toLowerCase());
      const nextBookmarks = exists
        ? list.filter((h) => h.toLowerCase() !== key.toLowerCase())
        : [...list, key];
      // 官方：勾选书签时无脑清空 设备/应用/域名（不是按兼容性裁剪）
      const clearingFacets = nextBookmarks.length > 0;
      return {
        ...prev,
        onlyBookmarked: false,
        onlyFavorited: favoritesTabOpen ? true : clearingFacets ? false : prev.onlyFavorited,
        selectedBookmarks: nextBookmarks,
        selectedDevices: clearingFacets ? [] : prev.selectedDevices,
        selectedApps: clearingFacets ? [] : prev.selectedApps,
        selectedDomains: clearingFacets ? [] : prev.selectedDomains,
      };
    });
  };

  const selectAllBookmarksInFolder = (folderId: string) => {
    const folder = (workbench.bookmarks ?? []).find((f) => f.id === folderId);
    const keys = (folder?.items ?? [])
      .map((it) => bookmarkPatternKey(it.host, it.path))
      .filter(Boolean);
    void setFilterQuery((prev) => ({
      ...prev,
      onlyBookmarked: false,
      onlyFavorited: favoritesTabOpen ? true : false,
      selectedBookmarks: keys,
      selectedDevices: keys.length > 0 ? [] : prev.selectedDevices,
      selectedApps: keys.length > 0 ? [] : prev.selectedApps,
      selectedDomains: keys.length > 0 ? [] : prev.selectedDomains,
    }));
  };

  const clearSelectedBookmarks = () => {
    void setFilterQuery((prev) => ({
      ...prev,
      onlyBookmarked: false,
      selectedBookmarks: [],
    }));
  };

  const favoritesTabOpen = activeTabId === 'favorites';

  const toggleExpandNode = (key: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedNodes((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const copyStr = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    showToast(`已复制${label}`);
  };

  const hasActiveWorkbenchFilters =
    selectedBookmarks.length > 0 ||
    selectedDevices.length > 0 ||
    selectedApps.length > 0 ||
    selectedDomains.length > 0;

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--bg-sidebar)' }}>
      {/* Header matching real Askable: 31px height + hairline bottom border */}
      <Box sx={{ display: 'flex', height: '31px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', px: '0.875rem' }}>
        <Box component="span" sx={{ fontSize: 'var(--fs-base)', fontWeight: 400, color: 'var(--text-secondary)' }}>工作台</Box>
        {hasActiveWorkbenchFilters && (
          <ButtonBase
            type="button"
            onClick={() =>
              void setFilterQuery((prev) => ({
                ...prev,
                onlyBookmarked: false,
                // Keep onlyFavorited while the favorites tab is open
                onlyFavorited: favoritesTabOpen ? true : false,
                selectedBookmarks: [],
                selectedDevices: [],
                selectedApps: [],
                selectedDomains: [],
              }))
            }
            sx={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', color: 'var(--accent)' }}
          >
            清除筛选
          </ButtonBase>
        )}
      </Box>

      {/* Scrollable Sections */}
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', px: '0.5rem', py: '0.25rem' }}>
        {/* 收藏 */}
        <SectionHeader
          title="收藏"
          open={favOpen}
          count={favCount > 0 ? favCount : undefined}
          onToggle={() => setFavOpen((v) => !v)}
        />
        {favOpen && (
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <ButtonBase
                component="div"
                focusRipple={false}
                tabIndex={-1}
                onClick={() => openFavoritesTab()}
                sx={{
                  display: 'flex',
                  width: '100%',
                  height: '30px',
                  alignItems: 'center',
                  justifyContent: 'flex-start',
                  gap: '0.625rem',
                  borderRadius: '4px',
                  pl: '1.25rem',
                  pr: '0.75rem',
                  fontSize: 'var(--fs-lg)',
                  lineHeight: 1,
                  color: 'var(--text-primary)',
                  textAlign: 'left',
                  backgroundColor: favoritesTabOpen ? 'var(--bg-hover)' : 'transparent',
                  '&:hover': { backgroundColor: 'var(--bg-hover)' },
                  '&:active': { backgroundColor: 'rgba(255, 255, 255, 0.10)' },
                  '&.Mui-focusVisible': {
                    outline: 'none',
                    backgroundColor: 'transparent',
                  },
                  '& .MuiTouchRipple-child': {
                    backgroundColor: 'rgba(255, 255, 255, 0.28)',
                  },
                }}
              >
                <AskableGlyph
                  code={GLYPH.FAVORITE_HEART}
                  size={SIDEBAR_ICON}
                  sx={{
                    flexShrink: 0,
                    color: 'var(--text-secondary)',
                    // Heart ink sits high in the em box; nudge to the text midline
                    transform: 'translateY(1px)',
                  }}
                />
                <Box
                  component="span"
                  sx={{
                    flex: '1 1 0%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    lineHeight: 1,
                  }}
                >
                  我的收藏
                </Box>
              </ButtonBase>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem disabled>重命名</ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem disabled={favCount === 0} onSelect={() => void clearFavorites()}>
                清空
              </ContextMenuItem>
              <ContextMenuItem disabled>删除</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        )}

        {/* 书签：文件夹可折叠，主机项可多选筛选 */}
        <SectionHeader
          title="书签"
          open={bookmarksOpen}
          count={selectedBookmarks.length > 0 ? selectedBookmarks.length : undefined}
          onToggle={() => setBookmarksOpen((v) => !v)}
        />
        {bookmarksOpen && (
          <Box>
            {(workbench.bookmarks ?? []).map((folder) => {
              const folderExpanded = expandedBookmarkFolders[folder.id] !== false;
              const folderItems = folder.items ?? [];
              const isDefault = Boolean(folder.isDefault || folder.id === 'pinned');
              return (
                <Box key={folder.id}>
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <Box
                        onClick={() =>
                          setExpandedBookmarkFolders((prev) => ({
                            ...prev,
                            [folder.id]: !folderExpanded,
                          }))
                        }
                        sx={{
                          display: 'flex',
                          height: '30px',
                          cursor: 'pointer',
                          alignItems: 'center',
                          gap: '0.625rem',
                          borderRadius: '4px',
                          pl: '1.25rem',
                          pr: '0.75rem',
                          fontSize: 'var(--fs-lg)',
                          color: 'var(--text-primary)',
                          '&:hover': { backgroundColor: 'var(--bg-hover)' },
                          '&:active': { backgroundColor: 'rgba(255, 255, 255, 0.10)' },
                        }}
                      >
                        <AskableGlyph
                          code={folderExpanded ? GLYPH.FOLDER_OPEN : GLYPH.FOLDER_CLOSED}
                          size={SIDEBAR_ICON}
                          sx={{ flexShrink: 0, color: 'var(--text-secondary)' }}
                        />
                        <Box
                          component="span"
                          sx={{
                            flex: '1 1 0%',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {folder.name}
                        </Box>
                      </Box>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem
                        onSelect={() => {
                          // defer so ContextMenu unmount doesn't swallow the dialog open
                          window.setTimeout(() => {
                            openBookmarkHostModal({ mode: 'create', folderId: folder.id });
                          }, 0);
                        }}
                      >
                        新建书签
                      </ContextMenuItem>
                      <ContextMenuItem disabled={isDefault}>重命名</ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        disabled={folderItems.length === 0}
                        onSelect={() => selectAllBookmarksInFolder(folder.id)}
                      >
                        全选
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={selectedBookmarks.length === 0}
                        onSelect={() => clearSelectedBookmarks()}
                      >
                        全不选
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        disabled={folderItems.length === 0}
                        onSelect={() => {
                          void clearBookmarkFolder(folder.id);
                          clearSelectedBookmarks();
                        }}
                      >
                        清空
                      </ContextMenuItem>
                      <ContextMenuItem disabled={isDefault}>删除</ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>

                  {folderExpanded &&
                    folderItems.map((item) => {
                      const patternKey = bookmarkPatternKey(item.host, item.path);
                      const selected = selectedBookmarks.some(
                        (h) => h.toLowerCase() === patternKey.toLowerCase()
                      );
                      return (
                        <ContextMenu key={item.id}>
                          <ContextMenuTrigger asChild>
                            <ButtonBase
                              component="div"
                              focusRipple={false}
                              tabIndex={-1}
                              onClick={() => toggleBookmarkPattern(patternKey)}
                              title={`${item.name} (${item.count})`}
                              sx={{
                                display: 'flex',
                                width: '100%',
                                height: '30px',
                                justifyContent: 'flex-start',
                                gap: '0.625rem',
                                borderRadius: '4px',
                                pl: '2.25rem',
                                pr: '0.75rem',
                                fontSize: 'var(--fs-lg)',
                                color: 'var(--text-primary)',
                                textAlign: 'left',
                                backgroundColor: 'transparent',
                                '&:hover': { backgroundColor: 'var(--bg-hover)' },
                                '&:active': { backgroundColor: 'rgba(255, 255, 255, 0.10)' },
                                '&.Mui-focusVisible': {
                                  outline: 'none',
                                  backgroundColor: 'transparent',
                                },
                                '& .MuiTouchRipple-child': {
                                  backgroundColor: 'rgba(255, 255, 255, 0.28)',
                                },
                              }}
                            >
                              <Bookmark
                                size={ICON_SM}
                                fill={selected ? 'var(--warn-yellow)' : 'transparent'}
                                style={{
                                  flexShrink: 0,
                                  color: selected ? 'var(--warn-yellow)' : 'var(--text-secondary)',
                                }}
                              />
                              <Box
                                component="span"
                                sx={{
                                  flex: '1 1 0%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {item.name}
                              </Box>
                              {selected && (
                                <Check
                                  size={ICON_SM}
                                  style={{ flexShrink: 0, color: 'var(--warn-yellow)' }}
                                />
                              )}
                            </ButtonBase>
                          </ContextMenuTrigger>
                          <ContextMenuContent>
                            <ContextMenuItem
                              onSelect={() => {
                                window.setTimeout(() => {
                                  openBookmarkHostModal({
                                    mode: 'rename',
                                    folderId: folder.id,
                                    itemId: item.id,
                                    initialHost: item.host,
                                  });
                                }, 0);
                              }}
                            >
                              重命名
                            </ContextMenuItem>
                            <ContextMenuItem
                              onSelect={() => {
                                void deleteBookmarkItem(item.id).then(() => {
                                  void setFilterQuery((prev) => ({
                                    ...prev,
                                    selectedBookmarks: (prev.selectedBookmarks ?? []).filter(
                                      (h) => h.toLowerCase() !== patternKey.toLowerCase()
                                    ),
                                  }));
                                });
                              }}
                            >
                              删除
                            </ContextMenuItem>
                          </ContextMenuContent>
                        </ContextMenu>
                      );
                    })}
                </Box>
              );
            })}
          </Box>
        )}

        {/* 设备 */}
        <SectionHeader
          title="设备"
          open={devicesOpen}
          count={selectedDevices.length > 0 ? selectedDevices.length : undefined}
          onToggle={() => setDevicesOpen((v) => !v)}
        />
        {devicesOpen && filteredDevices.length > 0 && (
          <Box>
            {filteredDevices.map((device) => {
                const selected = selectedDevices.includes(device.id);
                const pinned = pinnedDevices.includes(device.id);
                return (
                  <ContextMenu key={device.id}>
                    <ContextMenuTrigger asChild>
                      <ButtonBase
                        component="div"
                        focusRipple={false}
                        tabIndex={-1}
                        onClick={() => toggleDevice(device.id)}
                        title={`${device.name} (${device.count})`}
                        sx={{
                          display: 'flex',
                          width: '100%',
                          height: '30px',
                          justifyContent: 'flex-start',
                          gap: '0.625rem',
                          borderRadius: '4px',
                          pl: '1.25rem',
                          pr: '0.75rem',
                          fontSize: 'var(--fs-lg)',
                          color: 'var(--text-primary)',
                          textAlign: 'left',
                          backgroundColor: 'transparent',
                          '&:hover': { backgroundColor: 'var(--bg-hover)' },
                          '&:active': { backgroundColor: 'rgba(255, 255, 255, 0.10)' },
                          '&.Mui-focusVisible': { outline: 'none', backgroundColor: 'transparent' },
                          '& .MuiTouchRipple-child': { backgroundColor: 'rgba(255, 255, 255, 0.28)' },
                        }}
                      >
                        <AskableGlyph
                          code={device.id === '本机' ? GLYPH.DESKTOP_PC : GLYPH.MOBILE_PROXY}
                          size={SIDEBAR_ICON}
                          sx={{ flexShrink: 0, color: 'var(--text-secondary)' }}
                        />
                        <Box component="span" sx={{ flex: '1 1 0%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {device.name}
                        </Box>
                        {pinned && <Pin size={ICON_SM} style={{ flexShrink: 0, color: 'var(--accent)' }} />}
                        {selected && <Check size={ICON_SM} style={{ flexShrink: 0, color: 'var(--warn-yellow)' }} />}
                      </ButtonBase>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem onSelect={() => togglePinnedDevice(device.id)}>
                        <Pin size={ICON_SM} />
                        <Box component="span">{pinned ? '取消固定' : '固定'}</Box>
                      </ContextMenuItem>
                      <ContextMenuItem disabled>设置别名</ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem disabled>删除</ContextMenuItem>
                      <ContextMenuItem disabled>删除其他</ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
          </Box>
        )}

        {/* 应用程序 */}
        <SectionHeader
          title="应用程序"
          open={appsOpen}
          count={selectedApps.length > 0 ? selectedApps.length : undefined}
          onToggle={() => setAppsOpen((v) => !v)}
        />
        {appsOpen && filteredApps.length > 0 && (
          <Box>
            {filteredApps.map((app) => {
                const selected = selectedApps.includes(app.appId);
                const pinned = pinnedApps.includes(app.appId);
                return (
                  <ContextMenu key={app.appId}>
                    <ContextMenuTrigger asChild>
                      <ButtonBase
                        component="div"
                        focusRipple={false}
                        tabIndex={-1}
                        onClick={() => toggleApp(app.appId)}
                        title={`${app.appName} (${app.count})`}
                        sx={{
                          display: 'flex',
                          width: '100%',
                          height: '30px',
                          justifyContent: 'flex-start',
                          gap: '0.625rem',
                          borderRadius: '4px',
                          pl: '1.25rem',
                          pr: '0.75rem',
                          fontSize: 'var(--fs-lg)',
                          color: 'var(--text-primary)',
                          textAlign: 'left',
                          backgroundColor: 'transparent',
                          '&:hover': { backgroundColor: 'var(--bg-hover)' },
                          '&:active': { backgroundColor: 'rgba(255, 255, 255, 0.10)' },
                          '&.Mui-focusVisible': { outline: 'none', backgroundColor: 'transparent' },
                          '& .MuiTouchRipple-child': { backgroundColor: 'rgba(255, 255, 255, 0.28)' },
                        }}
                      >
                        <AppRealIcon icon={app.appIcon || appIcons[app.appId] || appIcons[app.appName]} name={app.appName} size={ICON_MD} />
                        <Box component="span" sx={{ flex: '1 1 0%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{app.appName}</Box>
                        {pinned && <Pin size={ICON_SM} style={{ flexShrink: 0, color: 'var(--accent)' }} />}
                        {selected && <Check size={ICON_SM} style={{ flexShrink: 0, color: 'var(--warn-yellow)' }} />}
                      </ButtonBase>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem onSelect={() => togglePinnedApp(app.appId)}>
                        <Pin size={ICON_SM} />
                        <Box component="span">{pinned ? '取消固定' : '固定'}</Box>
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem onSelect={() => void copyStr(app.appName, '应用名称')}>
                        <Copy size={ICON_SM} />
                        <Box component="span">复制名称</Box>
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void copyStr(app.appId, '应用ID')}>
                        <Copy size={ICON_SM} />
                        <Box component="span">复制ID</Box>
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void copyStr(`/Applications/${app.appName}.app`, '应用目录')}>
                        <Copy size={ICON_SM} />
                        <Box component="span">复制目录</Box>
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem onSelect={() => void clearByApp(app.appId)}>
                        <Trash2 size={ICON_SM} />
                        <Box component="span">删除</Box>
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void clearOthersByApp(app.appId)}>
                        <Trash2 size={ICON_SM} />
                        <Box component="span">删除其他</Box>
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
          </Box>
        )}

        {/* 域名 (扁平列表 + 云朵图标，对齐官方 Askable) */}
        <SectionHeader
          title="域名"
          open={domainsOpen}
          count={selectedDomains.length > 0 ? selectedDomains.length : undefined}
          onToggle={() => setDomainsOpen((v) => !v)}
        />
        {domainsOpen && filteredDomains.length > 0 && (
          <Box>
            {filteredDomains.map((dom) => {
                const selected = selectedDomains.includes(dom.host);
                return (
                  <ContextMenu key={dom.host}>
                    <ContextMenuTrigger asChild>
                      <ButtonBase
                        component="div"
                        focusRipple={false}
                        tabIndex={-1}
                        onClick={() => toggleDomain(dom.host)}
                        title={`${dom.host} (${dom.count})`}
                        sx={{
                          display: 'flex',
                          width: '100%',
                          height: '30px',
                          justifyContent: 'flex-start',
                          gap: '0.625rem',
                          borderRadius: '4px',
                          pl: '1.25rem',
                          pr: '0.75rem',
                          fontSize: 'var(--fs-lg)',
                          color: 'var(--text-primary)',
                          textAlign: 'left',
                          backgroundColor: 'transparent',
                          '&:hover': { backgroundColor: 'var(--bg-hover)' },
                          '&:active': { backgroundColor: 'rgba(255, 255, 255, 0.10)' },
                          '&.Mui-focusVisible': { outline: 'none', backgroundColor: 'transparent' },
                          '& .MuiTouchRipple-child': { backgroundColor: 'rgba(255, 255, 255, 0.28)' },
                        }}
                      >
                        <AskableGlyph code={GLYPH.DOMAIN_CLOUD} size={SIDEBAR_ICON} sx={{ flexShrink: 0, color: 'var(--text-secondary)' }} />
                        <Box component="span" sx={{ flex: '1 1 0%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dom.host}</Box>
                        {pinnedDomains.includes(dom.host) && (
                          <Pin size={ICON_SM} style={{ flexShrink: 0, color: 'var(--accent)' }} />
                        )}
                        {selected && <Check size={ICON_SM} style={{ flexShrink: 0, color: 'var(--warn-yellow)' }} />}
                      </ButtonBase>
                    </ContextMenuTrigger>

                    <DomainContextMenuContent
                      dom={dom}
                      filterKey={dom.host}
                      pinned={pinnedDomains.includes(dom.host)}
                      onTogglePin={() => togglePinnedDomain(dom.host)}
                      onCopy={() => void copyStr(dom.host, '域名')}
                      onRewrite={() =>
                        openRewriteRuleModal({
                          id: '',
                          folderId: '',
                          name: `重写 ${dom.host}`,
                          isEnabled: true,
                          order: 0,
                          method: '',
                          url: `${dom.scheme || 'https'}://${dom.host}/*`,
                          wildcard: true,
                          action: {
                            type: 4,
                            headers: [],
                            body: { type: 1, payload: '' },
                            modifies: [
                              {
                                id: `mod_${Date.now()}`,
                                type: 0,
                                isEnabled: true,
                                modify: { pattern: '', replacement: '', regex: false, caseSensitive: false },
                              },
                            ],
                          },
                        })
                      }
                      onClear={() => void clearDomain(dom.host)}
                      onClearOthers={() => void clearOthersByDomain(dom.host)}
                    />
                  </ContextMenu>
                );
              })}
          </Box>
        )}

        {/* 结构 (按域名 -> 多级路径树展开，对齐官方 Askable) */}
        <SectionHeader
          title="结构"
          open={structureOpen}
          onToggle={() => setStructureOpen((v) => !v)}
        />
        {structureOpen && filteredDomains.length > 0 && (
          <Box>
            {filteredDomains.map((dom) => {
                const hasChildren = Boolean(dom.children && dom.children.length > 0);
                const isExpanded = Boolean(expandedNodes[dom.host]);

                return (
                  <Box key={`struct:${dom.host}`}>
                    <ContextMenu>
                      <ContextMenuTrigger asChild>
                        <Box
                          onClick={() => {
                            if (hasChildren) {
                              toggleExpandNode(dom.host);
                            } else {
                              const match = items.find((r) => r.host === dom.host);
                              if (match) void selectRecord(match.id);
                            }
                          }}
                          title={`${dom.host} (${dom.count})`}
                          sx={{ display: 'flex', height: '30px', cursor: 'pointer', alignItems: 'center', gap: '0.625rem', borderRadius: '4px', pl: '1.25rem', pr: '0.75rem', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
                        >
                          <Box component="span" sx={{ display: 'inline-flex', flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
                            <AskableGlyph
                              code={hasChildren && isExpanded ? GLYPH.FOLDER_OPEN : GLYPH.FOLDER_CLOSED}
                              size={SIDEBAR_ICON}
                              sx={{ color: 'var(--text-secondary)' }}
                            />
                          </Box>
                          <Box component="span" sx={{ flex: '1 1 0%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dom.host}</Box>
                        </Box>
                      </ContextMenuTrigger>

                      <DomainContextMenuContent
                        dom={dom}
                        filterKey={dom.host}
                        pinned={pinnedDomains.includes(dom.host)}
                        onTogglePin={() => togglePinnedDomain(dom.host)}
                        onCopy={() => void copyStr(dom.host, '域名')}
                        onRewrite={() =>
                          openRewriteRuleModal({
                            id: '',
                            folderId: '',
                            name: `重写 ${dom.host}`,
                            isEnabled: true,
                            order: 0,
                            method: '',
                            url: `${dom.scheme || 'https'}://${dom.host}/*`,
                            wildcard: true,
                            action: {
                              type: 4,
                              headers: [],
                              body: { type: 1, payload: '' },
                              modifies: [
                                {
                                  id: `mod_${Date.now()}`,
                                  type: 0,
                                  isEnabled: true,
                                  modify: { pattern: '', replacement: '', regex: false, caseSensitive: false },
                                },
                              ],
                            },
                          })
                        }
                        onClear={() => void clearDomain(dom.host)}
                        onClearOthers={() => void clearOthersByDomain(dom.host)}
                      />
                    </ContextMenu>

                    {hasChildren && isExpanded && (
                      <StructurePathTree
                        nodes={dom.children!}
                        host={dom.host}
                        depth={1}
                        expandedNodes={expandedNodes}
                        selectedStructKey={selectedStructKey}
                        onToggleExpand={toggleExpandNode}
                        onSelectLeaf={(node) => {
                          const match = items.find(
                            (r) =>
                              r.host === dom.host &&
                              ((r.path || '/').replace(/\/+$/, '') || '/') ===
                                ((node.pathPrefix || '/').replace(/\/+$/, '') || '/')
                          );
                          if (match) void selectRecord(match.id);
                        }}
                        onCopy={(t, label) => void copyStr(t, label)}
                        onCreateRewrite={(node) =>
                          openRewriteRuleModal({
                            id: '',
                            folderId: '',
                            name: `重写 ${node.key}`,
                            isEnabled: true,
                            order: 0,
                            method: '',
                            url: `${dom.scheme || 'https'}://${node.key}*`,
                            wildcard: true,
                            action: {
                              type: 4,
                              headers: [],
                              body: { type: 1, payload: '' },
                              modifies: [
                                {
                                  id: `mod_${Date.now()}`,
                                  type: 0,
                                  isEnabled: true,
                                  modify: { pattern: '', replacement: '', regex: false, caseSensitive: false },
                                },
                              ],
                            },
                          })
                        }
                        onClear={(k) => void clearDomain(k)}
                        onClearOthers={(k) => void clearOthersByDomain(k)}
                      />
                    )}
                  </Box>
                );
              })}
          </Box>
        )}
      </Scrollbar>

      {/* Bottom Workbench Search Input matching real_reqable crops/railbottom.png (no icon, subtle hairline) */}
      <Box sx={{ display: 'flex', height: '35px', flexShrink: 0, alignItems: 'center', borderTopWidth: '0.5px', borderTopStyle: 'solid', borderColor: 'var(--border-subtle)', px: '0.875rem' }}>
        <TextInput
          value={wbSearch}
          onChange={(e) => setWbSearch(e.target.value)}
          placeholder="搜索"
          sx={{ flex: '1 1 0%', border: 'none', backgroundColor: 'transparent', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', '&::placeholder': { color: 'var(--text-muted)' } }}
        />
      </Box>
    </Box>
  );
};

const SectionHeader: React.FC<{
  title: string;
  open: boolean;
  count?: number;
  onToggle: () => void;
}> = ({ title, open, count, onToggle }) => (
  <Box
    onClick={onToggle}
    sx={{ mt: '0.25rem', display: 'flex', height: '30px', cursor: 'pointer', alignItems: 'center', justifyContent: 'space-between', borderRadius: '4px', px: '0.5rem', fontSize: 'var(--fs-base)', fontWeight: 500, color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
  >
    <Box component="span">{title}</Box>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--text-secondary)' }}>
      {typeof count === 'number' && count > 0 && (
        <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', borderRadius: '9999px', backgroundColor: 'var(--bg-elevated)', px: '0.375rem', fontSize: 'var(--fs-xs)', color: 'var(--text-primary)' }}>
          {count}
        </Box>
      )}
      {open ? <ChevronDown size={ICON_SM} /> : <ChevronRight size={ICON_SM} />}
    </Box>
  </Box>
);

const DomainContextMenuContent: React.FC<{
  dom: DomainNode;
  filterKey: string;
  pinned?: boolean;
  onTogglePin?: () => void;
  onCopy: () => void;
  onRewrite: () => void;
  onClear: () => void;
  onClearOthers: () => void;
}> = ({ pinned, onTogglePin, onCopy, onRewrite, onClear, onClearOthers }) => (
  <ContextMenuContent>
    {onTogglePin && (
      <>
        <ContextMenuItem onSelect={onTogglePin}>
          <Pin size={ICON_SM} />
          <Box component="span">{pinned ? '取消固定' : '固定'}</Box>
        </ContextMenuItem>
        <ContextMenuSeparator />
      </>
    )}
    <ContextMenuItem onSelect={onCopy}>
      <Copy size={ICON_SM} />
      <Box component="span">复制</Box>
    </ContextMenuItem>
    <ContextMenuItem onSelect={onRewrite}>
      <Wand2 size={ICON_SM} />
      <Box component="span">创建重写规则</Box>
    </ContextMenuItem>
    <ContextMenuSeparator />
    <ContextMenuItem onSelect={onClear}>
      <Trash2 size={ICON_SM} />
      <Box component="span">删除</Box>
    </ContextMenuItem>
    <ContextMenuItem onSelect={onClearOthers}>
      <Trash2 size={ICON_SM} />
      <Box component="span">删除其他</Box>
    </ContextMenuItem>
  </ContextMenuContent>
);

const StructurePathTree: React.FC<{
  nodes: DomainPathNode[];
  host: string;
  depth: number;
  expandedNodes: Record<string, boolean>;
  selectedStructKey: string;
  onToggleExpand: (key: string, e?: React.MouseEvent) => void;
  onSelectLeaf: (node: DomainPathNode) => void;
  onCopy: (text: string, label: string) => void;
  onCreateRewrite: (node: DomainPathNode) => void;
  onClear: (key: string) => void;
  onClearOthers: (key: string) => void;
}> = ({
  nodes,
  host,
  depth,
  expandedNodes,
  selectedStructKey,
  onToggleExpand,
  onSelectLeaf,
  onCopy,
  onCreateRewrite,
  onClear,
  onClearOthers,
}) => (
  <Box>
    {nodes.map((node) => {
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const isExpanded = Boolean(expandedNodes[node.key]);
      const isSelectedLeaf =
        !hasChildren &&
        selectedStructKey !== '' &&
        (selectedStructKey === node.key ||
          (depth >= 10 && selectedStructKey.startsWith(node.key + '/')));
      const label = node.segment || node.pathPrefix;
      const paddingLeft = `${20 + depth * 14}px`;

      const rowSx = {
        display: 'flex',
        width: '100%',
        height: '27px',
        justifyContent: 'flex-start',
        gap: '0.5rem',
        borderRadius: '4px',
        border: '1px solid',
        borderColor: isSelectedLeaf ? 'var(--accent)' : 'transparent',
        backgroundColor: isSelectedLeaf ? 'rgba(234,178,66,0.09)' : 'transparent',
        pr: '0.75rem',
        fontSize: 'var(--fs-lg)',
        color: 'var(--text-primary)',
        textAlign: 'left' as const,
        paddingLeft,
        '&:hover': {
          backgroundColor: isSelectedLeaf ? 'rgba(234,178,66,0.14)' : 'var(--bg-hover)',
        },
      };

      return (
        <Box key={node.key}>
          <ContextMenu>
            <ContextMenuTrigger asChild>
              {hasChildren ? (
                <Box
                  onClick={() => onToggleExpand(node.key)}
                  title={`${node.pathPrefix} (${node.count})`}
                  sx={rowSx}
                >
                  <Box
                    component="span"
                    sx={{
                      display: 'inline-flex',
                      width: '0.875rem',
                      flexShrink: 0,
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {isExpanded ? <ChevronDown size={ICON_SM} /> : <ChevronRight size={ICON_SM} />}
                  </Box>
                  <Box
                    component="span"
                    sx={{
                      flex: '1 1 0%',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {label}
                  </Box>
                </Box>
              ) : (
                <ButtonBase
                  component="div"
                  focusRipple={false}
                  tabIndex={-1}
                  onClick={() => onSelectLeaf(node)}
                  title={`${node.pathPrefix} (${node.count})`}
                  sx={{
                    ...rowSx,
                    '&:active': {
                      backgroundColor: isSelectedLeaf
                        ? 'rgba(234,178,66,0.16)'
                        : 'rgba(255, 255, 255, 0.10)',
                    },
                    '&.Mui-focusVisible': {
                      outline: 'none',
                      backgroundColor: isSelectedLeaf
                        ? 'rgba(234,178,66,0.09)'
                        : 'transparent',
                    },
                    '& .MuiTouchRipple-child': {
                      backgroundColor: 'rgba(255, 255, 255, 0.28)',
                    },
                  }}
                >
                  {node.mediaCategory && node.mediaCategory !== 'unknown' ? (
                    <MediaIcon category={node.mediaCategory} size={SIDEBAR_ICON_CHILD} />
                  ) : (
                    <AskableGlyph
                      code={GLYPH.FILE_UNKNOWN}
                      size={SIDEBAR_ICON_CHILD}
                      sx={{ flexShrink: 0, color: 'var(--text-secondary)' }}
                    />
                  )}
                  <Box
                    component="span"
                    sx={{
                      flex: '1 1 0%',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {label}
                  </Box>
                </ButtonBase>
              )}
            </ContextMenuTrigger>

            <DomainContextMenuContent
              dom={{ host: node.key, scheme: 'https', count: node.count }}
              filterKey={node.key}
              onCopy={() => onCopy(node.key, '路径')}
              onRewrite={() => onCreateRewrite(node)}
              onClear={() => onClear(node.key)}
              onClearOthers={() => onClearOthers(node.key)}
            />
          </ContextMenu>

          {hasChildren && isExpanded && (
            <StructurePathTree
              nodes={node.children!}
              host={host}
              depth={depth + 1}
              expandedNodes={expandedNodes}
              selectedStructKey={selectedStructKey}
              onToggleExpand={onToggleExpand}
              onSelectLeaf={onSelectLeaf}
              onCopy={onCopy}
              onCreateRewrite={onCreateRewrite}
              onClear={onClear}
              onClearOthers={onClearOthers}
            />
          )}
        </Box>
      );
    })}
  </Box>
);
