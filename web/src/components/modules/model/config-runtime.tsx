import * as React from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../../api/client';
import { getModelIcon } from '../../../lib/model-icons';
import { createOctopusModelConfigUI } from './config-ui.js';

export interface ModelPageProps {
  search?: string;
  filter?: 'all' | 'priced' | 'free';
  sort?: 'asc' | 'desc';
  layout?: 'list' | 'grid';
  active?: boolean;
}

export interface ModelParameterProps {
  name: string;
  channelId?: number;
  ensureSaved?: () => Promise<number | undefined>;
  includeStyles?: boolean;
}

interface ModelRuntime {
  Page: React.ComponentType<ModelPageProps>;
  OpenButton: React.ComponentType<ModelParameterProps>;
  Styles: React.ComponentType;
}

const RuntimeContext = React.createContext<ModelRuntime | null>(null);

export function ModelConfigProvider({ portal, children }: { portal: HTMLElement; children: React.ReactNode }) {
  const queries = useQueryClient();
  const runtime = React.useMemo(() => {
    const ui = createOctopusModelConfigUI(React, apiRequest, () => portal, () => queries, { resolveBrand: getModelIcon });
    ui.configurePortal(createPortal);
    return ui as unknown as ModelRuntime;
  }, [portal, queries]);
  return <RuntimeContext.Provider value={runtime}>{children}</RuntimeContext.Provider>;
}

function useModelRuntime() {
  const runtime = React.useContext(RuntimeContext);
  if (!runtime) throw new Error('Model configuration requires ModelConfigProvider');
  return runtime;
}

export function ModelConfigPage(props: ModelPageProps) {
  const { Page } = useModelRuntime();
  return <Page {...props} />;
}

export function ModelParameterButton(props: ModelParameterProps) {
  const { OpenButton } = useModelRuntime();
  return <OpenButton {...props} />;
}

export function ModelParameterStyles() {
  const { Styles } = useModelRuntime();
  return <Styles />;
}
