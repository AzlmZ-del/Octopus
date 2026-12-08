import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { Info, Tag } from 'lucide-react';
import { apiRequest } from '@/api/client';

export function SettingInfo() {
    const t = useTranslations('setting');
    const version = useQuery({
        queryKey: ['plugin-version'],
        queryFn: () => apiRequest<{ version: string }>('/api/v1/version'),
    });
    return (
        <div className="rounded-3xl border border-border bg-card p-6 space-y-5">
            <h2 className="text-lg font-bold text-card-foreground flex items-center gap-2">
                <Info className="h-5 w-5" />{t('info.title')}
            </h2>
            <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-medium">{t('info.github')}</span>
                <a href="https://github.com/AzlmZ-del/Octopus" target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline">AzlmZ-del/Octopus</a>
            </div>
            <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-medium flex items-center gap-3"><Tag className="h-5 w-5" />{t('info.currentVersion')}</span>
                <code className="text-sm text-muted-foreground">{version.data?.version ?? t('info.unknown')}</code>
            </div>
        </div>
    );
}
