import { useEffect, useId, useRef, useState } from 'react';
import { ScrollText, Trash2 } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useClearLogs } from '@/api/log';
import { SettingKey, useSettingList, useSetSetting, type Setting } from '@/api/setting';
import { useLocaleSelection } from '@/provider/locale';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const copy = {
    zh_hans: ['日志保留条数', '失败归档保留天数', '默认', '最大', '请输入范围内的整数', '保存失败，请重试', '已保存', '当天计入保留天数，过期归档由后台清理。'],
    zh_hant: ['日誌保留條數', '失敗歸檔保留天數', '預設', '最大', '請輸入範圍內的整數', '儲存失敗，請重試', '已儲存', '當天計入保留天數，過期歸檔由背景清理。'],
    en: ['Log retention count', 'Failure archive retention days', 'Default', 'maximum', 'Enter an integer in range', 'Save failed; retry', 'Saved', 'Today counts toward retention; expired archives are removed in the background.'],
};

function RetentionField({ rows, settingKey, fallback, maximum, title, description, words, active }: {
    rows: Setting[] | undefined; settingKey: string; fallback: number; maximum: number;
    title: string; description?: string; words: string[]; active: boolean;
}) {
    const mutation = useSetSetting();
    const [value, setValue] = useState('');
    const [error, setError] = useState('');
    const [status, setStatus] = useState('');
    const saved = useRef<number | undefined>(undefined);
    const dirty = useRef(false), pending = useRef(false), revision = useRef(0);
    const id = useId();
    const stored = rows?.find(row => row.key === settingKey)?.value;
    useEffect(() => {
        if (!rows || dirty.current || pending.current) return;
        const next = Number(stored ?? fallback);
        saved.current = next;
        setValue(next === fallback ? '' : String(next));
    }, [rows, stored, fallback]);
    const commit = () => {
        if (!active || !rows || pending.current || saved.current === undefined) return;
        const next = value.trim() === '' ? fallback : Number(value);
        if (!Number.isSafeInteger(next) || next < 1 || next > maximum) {
            setError(`${words[4]} (1–${maximum})`); return;
        }
        if (next === saved.current) { dirty.current = false; setValue(next === fallback ? '' : String(next)); setError(''); return; }
        pending.current = true;
        const submittedRevision = revision.current;
        mutation.mutate({ key: settingKey, value: String(next) }, {
            onSuccess: () => {
                saved.current = next;
                if (revision.current !== submittedRevision) return;
                dirty.current = false; setValue(next === fallback ? '' : String(next)); setError(''); setStatus(words[6]);
            },
            onError: () => { if (revision.current === submittedRevision) { setError(words[5]); setStatus(''); } },
            onSettled: () => { pending.current = false; },
        });
    };
    return <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
            <label htmlFor={id} className="min-w-0 text-sm font-medium">{title}</label>
            <Input id={id} type="number" min={1} max={maximum} step={1} className="w-48 min-w-0 shrink rounded-xl"
                value={value} placeholder={`${words[2]} ${fallback}, ${words[3]} ${maximum}`}
                disabled={!active || !rows || mutation.isPending} aria-invalid={Boolean(error)}
                aria-describedby={error ? `${id}-error` : description ? `${id}-description` : undefined}
                onChange={event => { revision.current++; dirty.current = true; setValue(event.target.value); setError(''); setStatus(''); }}
                onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
        </div>
        {description && <p id={`${id}-description`} className="text-xs text-muted-foreground">{description}</p>}
        {error && <p id={`${id}-error`} role="alert" className="sr-only">{error}</p>}
        <span role="status" className="sr-only">{status}</span>
    </div>;
}

export function SettingLog({ active = true }: { active?: boolean }) {
    const t = useTranslations('setting');
    const clearLogs = useClearLogs();
    const [clearStatus, setClearStatus] = useState('');
    const { data: settings } = useSettingList(active);
    const { resolvedLocale } = useLocaleSelection();
    const words = copy[resolvedLocale];
    const handleClearLogs = () => {
        if (!active || clearLogs.isPending) return;
        clearLogs.mutate(undefined, {
            onSuccess: () => setClearStatus(t('log.clearSuccess')),
            onError: () => setClearStatus(t('log.clearFailed')),
        });
    };
    return <div className="space-y-5 rounded-3xl border border-border bg-card p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold text-card-foreground"><ScrollText className="size-5" />{t('log.title')}</h2>
        <RetentionField rows={settings} settingKey={SettingKey.LogRetentionLimit} fallback={100} maximum={10000} title={words[0]} words={words} active={active} />
        <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3"><Trash2 className="size-5 text-muted-foreground" /><span className="text-sm font-medium">{t('log.clear.label')}</span></div>
            <Button variant="destructive" size="sm" onClick={handleClearLogs} disabled={!active || clearLogs.isPending} className="rounded-xl">
                {clearLogs.isPending ? t('log.clear.clearing') : t('log.clear.button')}
            </Button>
        </div>
        <span role="status" className="text-sm text-muted-foreground">{clearStatus}</span>
    </div>;
}

// 失败归档保留天数按参考版独立成卡, 与日志设置并列。
export function SettingFailureArchive({ active = true }: { active?: boolean }) {
    const t = useTranslations('setting');
    const { data: settings } = useSettingList(active);
    const { resolvedLocale } = useLocaleSelection();
    const words = copy[resolvedLocale];
    return <div className="space-y-5 rounded-3xl border border-border bg-card p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold text-card-foreground"><ScrollText className="size-5" />{t('log.failureArchive.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('log.failureArchive.description')}</p>
        <RetentionField rows={settings} settingKey={SettingKey.FailureArchiveRetentionDays} fallback={7} maximum={365} title={words[1]} words={words} active={active} />
    </div>;
}
