import { Activity, useRef } from 'react';
import { AppShell } from './app-shell';
import { useAppStore, type Page } from '@/stores/app';
import { usePageActionsStore } from './common/PageActions';
import { ModelConfigPage, ModelConfigProvider } from './modules/model/config-runtime';
import { Toaster } from './ui/sonner';
import { LogProvider } from './modules/log/state';
import { LogActions } from './modules/log/Actions';
import { Home, HomeActions } from './modules/home';
import { Channel, ChannelActions } from './modules/channel';
import { Group, GroupActions } from './modules/group';
import { ScheduledProbe as Probe, ScheduledProbeActions as ProbeActions } from './modules/scheduled-probe';
import { Log } from './modules/log';
import { Setting } from './modules/setting';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/api/client';

// The plugin ships as one self-contained bundle, so lazy() would only add a
// Suspense round-trip before every first page visit. Import statically instead:
// module code is evaluated once at mount and switching pages never shows a fallback.

function ModelPage({ active }: { active: boolean }) {
    const search = usePageActionsStore(state => state.searchTerms.model || '');
    const layout = usePageActionsStore(state => state.layouts.model || 'list');
    const sort = usePageActionsStore(state => state.sortOrders.model === 'desc' ? 'desc' : 'asc');
    const filter = usePageActionsStore(state => state.modelFilter);
    return <ModelConfigPage search={search} layout={layout} sort={sort} filter={filter} active={active} />;
}

export function CandidateApplication({ active, portal }: { active: boolean; portal: HTMLElement }) {
    const page = useAppStore(state => state.currentPage);
    const version = useQuery({
        queryKey: ['plugin-version'],
        queryFn: () => apiRequest<{ version: string }>('/api/v1/version'),
        enabled: active,
    });
    const visited = useRef(new Set<Page>());
    visited.current.add(page);
    return <LogProvider active={active && (page === 'log' || page === 'channel')}><AppShell embedded version={version.data?.version}
        notice={active ? <Toaster id="channel-switch" position="top-center" offset={0} mobileOffset={0} className="toaster group octo-switch-toaster" /> : undefined}
        actions={active ? <>
        {page === 'home' && <HomeActions />}
        {page === 'channel' && <ChannelActions />}
        {page === 'group' && <GroupActions />}
        {page === 'probe' && <ProbeActions />}
        {page === 'log' && <LogActions />}
    </> : undefined}>
        {active && <Toaster />}
        <ModelConfigProvider portal={portal}>
            {visited.current.has('model') && <div hidden={!active || page !== 'model'} className="h-full min-h-0">
                <ModelPage active={active && page === 'model'} />
            </div>}
            {(['home', 'channel', 'group', 'probe', 'log', 'setting'] as const).map(name => visited.current.has(name) && (
                <Activity key={name} mode={active && page === name ? 'visible' : 'hidden'}>
                    <div data-octopus-page={name} className="h-full min-h-0">
                        {name === 'home' && <Home />}
                        {name === 'channel' && <Channel active={active && page === 'channel'} />}
                        {name === 'group' && <Group />}
                        {name === 'probe' && <Probe />}
                        {name === 'log' && <Log />}
                        {name === 'setting' && <Setting />}
                    </div>
                </Activity>
            ))}
        </ModelConfigProvider>
    </AppShell></LogProvider>;
}
