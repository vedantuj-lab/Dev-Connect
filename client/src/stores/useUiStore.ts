import { create } from 'zustand';

interface UiState {
  mobileNavOpen: boolean;
  socketConnected: boolean;
  onlineUserIds: string[];
  onlineCount: number;
  unreadNotificationCount: number;
  setMobileNavOpen: (open: boolean) => void;
  setSocketPresence: (connected: boolean, onlineCount: number, onlineUserIds: string[]) => void;
  setUnreadNotificationCount: (count: number) => void;
}

export const useUiStore = create<UiState>((set) => ({
  mobileNavOpen: false,
  socketConnected: false,
  onlineUserIds: [],
  onlineCount: 0,
  unreadNotificationCount: 0,
  setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
  setSocketPresence: (socketConnected, onlineCount, onlineUserIds) =>
    set({ socketConnected, onlineCount, onlineUserIds }),
  setUnreadNotificationCount: (unreadNotificationCount) =>
    set({ unreadNotificationCount: Math.max(0, unreadNotificationCount) }),
}));
