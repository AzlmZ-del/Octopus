import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { Clock, Globe, Monitor, Funnel, CircleQuestionMark } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from 'sonner';
import { useSettingList, useSetSetting, SettingKey, type Setting } from '@/api/setting';

// 单字段编辑: 失焦或回车时提交, 与服务端已保存值比较后决定是否写入。
function SettingField({ rows, settingKey, label, placeholder, icon, hint, numeric }: {
    rows: Setting[] | undefined; settingKey: string; label: string; placeholder: string;
    icon?: React.ReactNode; hint?: string; numeric?: { min: number; max: number; fallback: number; invalid: string };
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
        // 与默认值相同的数值按占位符展示, 与参考版一致。
        setValue(numeric && Number(stored || numeric.fallback) === numeric.fallback ? '' : stored);
    }, [rows, stored, numeric]);
    const commit = () => {
        if (!rows || pending.current || saved.current === undefined) return;
        let next = value;
        if (numeric) {
            const parsed = value.trim() === '' ? numeric.fallback : Number(value);
            if (!Number.isSafeInteger(parsed) || parsed < numeric.min || parsed > numeric.max) {
                setError(numeric.invalid); return;
            }
            next = String(parsed);
            setValue(parsed === numeric.fallback ? '' : next);
        }
        if (next === saved.current) { dirty.current = false; setError(''); return; }
        pending.current = true;
        const submittedRevision = revision.current;
        mutation.mutate({ key: settingKey, value: next }, {
            onSuccess: () => {
                saved.current = next;
                if (revision.current !== submittedRevision) return;
                dirty.current = false;
                setStatus(t('saved'));
                setError('');
                toast.success(t('saved'));
            },
            onError: error => {
                if (revision.current === submittedRevision) setError(error.message);
            },
            onSettled: () => { pending.current = false; },
        });
    };
    const descriptionId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
    return <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
                {icon}
                <label htmlFor={id} className="min-w-0 text-sm font-medium">{label}</label>
                {hint && <Tooltip>
                    <TooltipTrigger asChild>
                        <span tabIndex={0} aria-label={hint} className="inline-flex cursor-help items-center text-muted-foreground"><CircleQuestionMark className="size-4" /></span>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={10}>{hint}</TooltipContent>
                </Tooltip>}
            </div>
            <Input id={id} value={value} disabled={!rows || mutation.isPending} placeholder={placeholder}
                {...(numeric ? { type: 'number', min: numeric.min, max: numeric.max, step: 1 } : {})}
                className="w-48 min-w-0 rounded-xl"
                aria-invalid={Boolean(error)} aria-describedby={descriptionId}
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
        <SettingField rows={settings} settingKey={SettingKey.ProxyURL} label={t('proxyUrl.label')} placeholder={t('proxyUrl.placeholder')}
            icon={<Globe className="h-5 w-5 text-muted-foreground" />} />
        <SettingField rows={settings} settingKey={SettingKey.StatsSaveInterval} label={t('statsSaveInterval.label')} placeholder={t('statsSaveInterval.placeholder')}
            icon={<Clock className="h-5 w-5 text-muted-foreground" />}
            numeric={{ min: 1, max: 1440, fallback: 10, invalid: t('statsSaveInterval.invalid') }} />
        <SettingField rows={settings} settingKey={SettingKey.ModelFilter} label={t('modelFilter.label')} placeholder={t('modelFilter.placeholder')}
            icon={<Funnel className="h-5 w-5 text-muted-foreground" />} hint={t('modelFilter.hint')} />
    </div>;
}
