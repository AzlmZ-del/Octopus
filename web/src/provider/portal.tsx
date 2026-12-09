import { createContext, useContext, type ReactNode } from 'react';

type PortalContainer = Element | DocumentFragment | null | undefined;
const PortalContext = createContext<PortalContainer>(undefined);

export function PortalProvider({ container, children }: { container?: PortalContainer; children: ReactNode }) {
    return <PortalContext.Provider value={container}>{children}</PortalContext.Provider>;
}

export function usePortalContainer() {
    return useContext(PortalContext);
}
