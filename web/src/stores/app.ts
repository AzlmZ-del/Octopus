import { createContext, createElement, useCallback, useContext, useState, type ReactNode } from 'react';
import { createStore, useStore } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LucideIcon } from 'lucide-react';
import { Home, Radio, FolderTree, Settings, Logs, Activity } from 'lucide-react';

export type Page = 'home' | 'channel' | 'group' | 'model' | 'probe' | 'log' | 'setting';
type NavItem = { id: Page; label: string; icon: LucideIcon };
export const NAV_ITEMS: NavItem[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'channel', label: 'Channel', icon: Radio },
    { id: 'group', label: 'Group', icon: FolderTree },
    { id: 'probe', label: 'ModelMonitor', icon: Activity },
    { id: 'log', label: 'Log', icon: Logs },
    { id: 'setting', label: 'Setting', icon: Settings },
];
const NAV_ORDER: Page[] = NAV_ITEMS.map(item => item.id);
const isPage = (value: unknown): value is Page => value === 'model' || NAV_ORDER.includes(value as Page);

interface AppState {
    currentPage: Page;
    direction: number;
    setCurrentPage: (page: Page) => void;
}

function createNavigationStore() {
    return createStore<AppState>()(persist((set, get) => ({
        currentPage: 'home',
        direction: 0,
        setCurrentPage: page => {
            if (!isPage(page)) throw new TypeError('Unknown Octopus page');
            if (get().currentPage === page) return;
            const current = get().currentPage === 'model' ? 'setting' : get().currentPage;
            const next = page === 'model' ? 'setting' : page;
            set({ currentPage: page, direction: NAV_ORDER.indexOf(next) > NAV_ORDER.indexOf(current) ? 1 : -1 });
        },
    }), {
        name: 'nav-storage',
        partialize: state => ({ currentPage: state.currentPage }),
        merge: (persisted, current) => {
            const page = (persisted as Partial<AppState> | null)?.currentPage;
            return { ...current, currentPage: page === 'model' ? 'setting' : isPage(page) ? page : current.currentPage };
        },
    }));
}

const defaultStore = createNavigationStore();
const NavigationContext = createContext<ReturnType<typeof createNavigationStore> | null>(null);

export function AppNavigationProvider({ children }: { children: ReactNode }) {
    const [store] = useState(createNavigationStore);
    return createElement(NavigationContext.Provider, { value: store }, children);
}

export function useAppStore<T>(selector: (state: AppState) => T): T {
    return useStore(useContext(NavigationContext) ?? defaultStore, selector);
}

// useCurrentPageRef 返回稳定的读取函数, 供事件监听等非渲染场景取当前页。
// 必须走组件已订阅的 store: AppNavigationProvider 每次挂载都会新建实例,
// 直接读模块默认 store 会永远停在初始页。
export function useCurrentPageRef(): () => Page {
    const store = useContext(NavigationContext) ?? defaultStore;
    return useCallback(() => store.getState().currentPage, [store]);
}
