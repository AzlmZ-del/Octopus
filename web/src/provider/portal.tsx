import { createContext, useContext, type ReactNode } from 'react';

type PortalContainer = Element | DocumentFragment | null | undefined;
const PortalContext = createContext<PortalContainer>(undefined);

export function PortalProvider({ container, children }: { container?: PortalContainer; children: ReactNode }) {
    return <PortalContext value={container}>{children}</PortalContext>;
}

export function usePortalContainer() {
    return useContext(PortalContext);
}
