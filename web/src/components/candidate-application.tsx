import { Activity, lazy, Suspense, useRef } from 'react';
import { AppShell } from './app-shell';
import { pageImports } from '@/lib/page-preload';
import { useAppStore, type Page } from '@/stores/app';
import { usePageActionsStore } from './common/PageActions';
import { ModelConfigPage, ModelConfigProvider } from './modules/model/config-runtime';
import { Toaster } from './ui/sonner';
import { LogProvider } from './modules/log/state';
import { LogActions } from './modules/log/Actions';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/api/client';

const Home = lazy(() => pageImports.home().then(module => ({ default: module.Home })));
const Channel = lazy(() => pageImports.channel().then(module => ({ default: module.Channel })));
const Group = lazy(() => pageImports.group().then(module => ({ default: module.Group })));
const Probe = lazy(() => pageImports.probe().then(module => ({ default: module.ScheduledProbe })));
const Log = lazy(() => pageImports.log().then(module => ({ default: module.Log })));
const Setting = lazy(() => pageImports.setting().then(module => ({ default: module.Setting })));
const HomeActions = lazy(() => pageImports.home().then(module => ({ default: module.HomeActions })));
const ChannelActions = lazy(() => pageImports.channel().then(module => ({ default: module.ChannelActions })));
const GroupActions = lazy(() => pageImports.group().then(module => ({ default: module.GroupActions })));
const ProbeActions = lazy(() => pageImports.probe().then(module => ({ default: module.ScheduledProbeActions })));

function ModelPage({ active }: { active: boolean }) {
    const search = usePageActionsStore(state => state.searchTerms.model || '');
    const layout = usePageActionsStore(state => state.layouts.model || 'list');
    const sort = usePageActionsStore(state => state.sortOrders.model === 'desc' ? 'desc' : 'asc');
    const filter = usePageActionsStore(state => state.modelFilter);
    return <ModelConfigPage search={search} layout={layout} sort={sort} filter={filter} active={active} />;
}

export function CandidateApplication({ active, portal, onClose }: { active: boolean; portal: HTMLElement; onClose?: () => void }) {
    const page = useAppStore(state => state.currentPage);
    const version = useQuery({
        queryKey: ['plugin-version'],
        queryFn: () => apiRequest<{ version: string }>('/api/v1/version'),
        enabled: active,
    });
    const visited = useRef(new Set<Page>());
    visited.current.add(page);
    const loading = <div role="status" className="p-4 text-sm text-muted-foreground">Loading…</div>;
    return <LogProvider active={active && page === 'log'}><AppShell embedded onClose={onClose} version={version.data?.version} actions={active ? <Suspense fallback={null}>
        {page === 'home' && <HomeActions />}
        {page === 'channel' && <ChannelActions />}
        {page === 'group' && <GroupActions />}
        {page === 'probe' && <ProbeActions />}
        {page === 'log' && <LogActions />}
    </Suspense> : undefined}>
        {active && <Toaster />}
        <ModelConfigProvider portal={portal}>
            {visited.current.has('model') && <div hidden={!active || page !== 'model'} className="h-full min-h-0">
                <ModelPage active={active && page === 'model'} />
            </div>}
            {(['home', 'channel', 'group', 'probe', 'log', 'setting'] as const).map(name => visited.current.has(name) && (
                <Activity key={name} mode={active && page === name ? 'visible' : 'hidden'}>
                    <div data-octopus-page={name} className="h-full min-h-0">
                        <Suspense fallback={loading}>
                            {name === 'home' && <Home />}
                            {name === 'channel' && <Channel />}
                            {name === 'group' && <Group />}
                            {name === 'probe' && <Probe />}
                            {name === 'log' && <Log />}
                            {name === 'setting' && <Setting />}
                        </Suspense>
                    </div>
                </Activity>
            ))}
        </ModelConfigProvider>
    </AppShell></LogProvider>;
}
