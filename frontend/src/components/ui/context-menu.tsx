import * as React from 'react';
import * as RadixMenu from '@radix-ui/react-context-menu';
import Box from '@mui/material/Box';
import { styled } from '@mui/material/styles';
import { CaretRight } from './Caret';
import type { SxProps, Theme } from '@mui/material/styles';

/*
 * Radix ContextMenu 的级联能力（hover 展开/切换子菜单、高亮态、键盘导航）
 * 由组件本身提供；此层只做 MUI sx 适配与主题配色。
 */

const ContentRoot = styled(RadixMenu.Content)`
  min-width: 184px;
  max-width: 360px;
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background-color: var(--bg-elevated);
  background-image: none;
  color: var(--text-primary);
  box-shadow: var(--shadow-popup);
  padding: 4px;
  z-index: 1100;
`;

const SubContentRoot = styled(RadixMenu.SubContent)`
  min-width: 164px;
  max-width: 360px;
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background-color: var(--bg-elevated);
  background-image: none;
  color: var(--text-primary);
  box-shadow: var(--shadow-popup);
  padding: 4px;
  z-index: 1150;
`;

const itemCss = `
  position: relative;
  display: flex;
  min-height: 0;
  cursor: pointer;
  user-select: none;
  align-items: center;
  gap: 8px;
  border-radius: 4px;
  padding: 4px 10px;
  font-size: 14px;
  line-height: 1.4;
  outline: none;
  color: var(--text-primary);
  &[data-highlighted] {
    background-color: var(--accent);
    color: #ffffff;
  }
  &[data-disabled] {
    opacity: 0.5;
    pointer-events: none;
  }
`;

const ItemRoot = styled(RadixMenu.Item)(itemCss);
const SubTriggerRoot = styled(RadixMenu.SubTrigger)(itemCss);
const SeparatorRoot = styled(RadixMenu.Separator)`
  margin: 4px 0;
  height: 1px;
  background-color: var(--border-subtle);
`;

export const ContextMenu: React.FC<{
  children?: React.ReactNode;
  onOpenChange?: (open: boolean) => void;
}> = ({ children, onOpenChange }) => (
  <RadixMenu.Root onOpenChange={onOpenChange}>{children}</RadixMenu.Root>
);

export const ContextMenuGroup: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <RadixMenu.Group>{children}</RadixMenu.Group>
);

export interface ContextMenuTriggerProps {
  asChild?: boolean;
  children?: React.ReactNode;
}

export const ContextMenuTrigger: React.FC<ContextMenuTriggerProps> = ({ asChild, children }) => (
  <RadixMenu.Trigger asChild={asChild}>{children}</RadixMenu.Trigger>
);

export interface ContextMenuContentProps {
  className?: string;
  sx?: SxProps<Theme>;
  children?: React.ReactNode;
}

export const ContextMenuContent: React.FC<ContextMenuContentProps> = ({
  className,
  sx,
  children,
}) => (
  <RadixMenu.Portal>
    <ContentRoot className={className} sx={sx} collisionPadding={4}>
      {children}
    </ContentRoot>
  </RadixMenu.Portal>
);

export interface ContextMenuItemProps {
  className?: string;
  sx?: SxProps<Theme>;
  disabled?: boolean;
  onSelect?: (event: Event) => void;
  onClick?: React.MouseEventHandler<HTMLElement>;
  children?: React.ReactNode;
}

export const ContextMenuItem: React.FC<ContextMenuItemProps> = ({
  className,
  sx,
  disabled,
  onSelect,
  onClick,
  children,
}) => (
  <ItemRoot
    className={className}
    sx={sx}
    disabled={disabled}
    onSelect={onSelect}
    onClick={onClick}
  >
    {children}
  </ItemRoot>
);

export const ContextMenuSeparator: React.FC<{ className?: string }> = ({ className }) => (
  <SeparatorRoot className={className} />
);

export const ContextMenuSub: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <RadixMenu.Sub>{children}</RadixMenu.Sub>
);

export const ContextMenuSubTrigger: React.FC<{
  className?: string;
  sx?: SxProps<Theme>;
  disabled?: boolean;
  children?: React.ReactNode;
}> = ({ className, sx, disabled, children }) => (
  <SubTriggerRoot className={className} sx={sx} disabled={disabled}>
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      {children}
    </Box>
    <Box sx={{ marginLeft: 'auto', display: 'flex', opacity: 0.6 }} aria-hidden="true">
      <CaretRight color="currentColor" />
    </Box>
  </SubTriggerRoot>
);

export const ContextMenuSubContent: React.FC<ContextMenuContentProps> = ({
  className,
  sx,
  children,
}) => (
  <RadixMenu.Portal>
    <SubContentRoot
      className={className}
      sx={sx}
      collisionPadding={4}
      sideOffset={-2}
      alignOffset={-4}
    >
      {children}
    </SubContentRoot>
  </RadixMenu.Portal>
);
