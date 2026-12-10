import { useTranslations } from 'use-intl';
import sourceIcon from './source-icon.png';

// 参考版在导航列底部展示来源入口; 图标随包内嵌, 离线也能显示。
export function SourceLink() {
    const t = useTranslations('setting');
    return <a
        className="octo-source-link"
        href="https://github.com/AzlmZ-del/Octopus"
        target="_blank"
        rel="noopener noreferrer"
        title="AzlmZ-del/Octopus · GitHub"
        aria-label={`${t('sourceCode')} · AzlmZ-del/Octopus · GitHub`}
    >
        <img className="octo-source-icon" src={sourceIcon} alt="" />
    </a>;
}
