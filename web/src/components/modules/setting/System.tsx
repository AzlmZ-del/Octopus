import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { Monitor } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useSettingList, useSetSetting, SettingKey, type Setting } from '@/api/setting';

function SettingField({ rows, settingKey, label, placeholder }: {
    rows: Setting[] | undefined; settingKey: string; label: string; placeholder: string;
}) {
    const t = useTranslations('setting');
    const mutation = useSetSetting();
    const id = useId();
    const [value, setValue] = useState('');
    const [status, setStatus] = useState('');
    const [error, setError] = useState('');
    const saved = useRef<string | undefined>(undefined);
    const dirty = useRef(false), pending = useRef(false), revision = useRef(0);
    const stored = rows?.find(row => row.key === settingKey)?.value ?? '';
    useEffect(() => {
        if (!rows || dirty.current || pending.current) return;
        saved.current = stored;
        setValue(stored);
    }, [rows, stored]);
    const commit = () => {
        if (!rows || pending.current || saved.current === undefined || value === saved.current) return;
        pending.current = true;
        const submittedRevision = revision.current;
        mutation.mutate({ key: settingKey, value }, {
            onSuccess: () => {
                saved.current = value;
                if (revision.current !== submittedRevision) return;
                dirty.current = false;
                setStatus(t('saved'));
                setError('');
            },
            onError: error => {
                if (revision.current === submittedRevision) setError(error.message);
            },
            onSettled: () => { pending.current = false; },
        });
    };
    return <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
            <label htmlFor={id} className="text-sm font-medium">{label}</label>
            <Input id={id} value={value} disabled={!rows || mutation.isPending} placeholder={placeholder} className="w-48 rounded-xl"
                aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
                onChange={event => { dirty.current = true; revision.current++; setValue(event.target.value); setStatus(''); setError(''); }}
                onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
        </div>
        {error && <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p>}
        <span role="status" className="sr-only">{status}</span>
    </div>;
}

export function SettingSystem() {
    const t = useTranslations('setting');
    const { data: settings } = useSettingList();
    return <div className="rounded-3xl border border-border bg-card p-6 space-y-5">
        <h2 className="text-lg font-bold text-card-foreground flex items-center gap-2"><Monitor className="h-5 w-5" />{t('system')}</h2>
        <SettingField rows={settings} settingKey={SettingKey.ProxyURL} label={t('proxyUrl.label')} placeholder={t('proxyUrl.placeholder')} />
        <SettingField rows={settings} settingKey={SettingKey.ModelFilter} label={t('modelFilter.label')} placeholder={t('modelFilter.placeholder')} />
    </div>;
}
