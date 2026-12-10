import { SettingAppearance } from './Appearance';
import { SettingSystem } from './System';
import { SettingLLMPrice } from './LLMPrice';
import { SettingLog, SettingFailureArchive } from './Log';
import { SettingBackup } from './Backup';

// Setting 渲染设置页面正文。
export function Setting() {
    return (
        <div className="octo-setting-scroll h-full min-h-0 overflow-y-auto overscroll-contain rounded-t-3xl pb-24 md:pb-4">
            <div className="octo-setting-cols columns-1 gap-4 md:columns-2 *:mb-4 *:break-inside-avoid">
                <SettingAppearance />
                <SettingSystem />
                <SettingLog />
                <SettingFailureArchive />
                <SettingLLMPrice />
                <SettingBackup />
            </div>
        </div>
    );
}
