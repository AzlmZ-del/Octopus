import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { defaultHost, type HostState } from './host';

type Theme = 'light' | 'dark' | 'system';
type ResolvedTheme = Exclude<Theme, 'system'>;

interface ThemeContextValue {
    theme: Theme;
    resolvedTheme: ResolvedTheme;
    setTheme: (theme: string) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children, scope, host = defaultHost }: { children: ReactNode; scope?: HTMLElement; host?: HostState }) {
    const [theme, setThemeState] = useState<Theme>(() => {
        try {
            const stored = localStorage.getItem('octopus-theme');
            if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
        } catch {}
        return 'system';
    });
    const resolvedTheme = theme === 'system' ? host.scheme : theme;

    useLayoutEffect(() => {
        if (!scope) return;
        const view = scope.ownerDocument.defaultView!;
        scope.classList.add('octo-theme-changing');
        scope.classList.toggle('dark', resolvedTheme === 'dark');
        scope.style.colorScheme = resolvedTheme;
        scope.getBoundingClientRect();
        const frame = view.requestAnimationFrame(() => scope.classList.remove('octo-theme-changing'));
        return () => {
            view.cancelAnimationFrame(frame);
            scope.classList.remove('octo-theme-changing');
        };
    }, [resolvedTheme, scope]);

    const setTheme = (value: string) => {
        if (value !== 'light' && value !== 'dark' && value !== 'system') return;
        setThemeState(value);
        try { localStorage.setItem('octopus-theme', value); } catch {}
    };

    return <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
    const context = useContext(ThemeContext);
    if (!context) throw new Error('useTheme must be used within ThemeProvider');
    return context;
}
