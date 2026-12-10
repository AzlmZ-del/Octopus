// Ported from the reference client bundle so log errors read the same as before.
// The original is a single minified function; the branches below are its exact
// behavior, only renamed and typed. Keep the branch order: later rules assume the
// earlier ones did not match.

export type OctopusErrorCopy = { title: string; detail: string; raw: string };
export type OctopusErrorLocale = 'zh_hans' | 'zh_hant' | 'en';

const HTTP_TITLES: Record<number, [string, string]> = {
  400: ['请求参数有误 (400)', '請求參數有誤 (400)'],
  401: ['密钥无效或未授权 (401)', '金鑰無效或未授權 (401)'],
  402: ['账户余额不足 (402)', '帳戶餘額不足 (402)'],
  403: ['上游拒绝访问 (403)', '上游拒絕存取 (403)'],
  404: ['接口地址或模型不存在 (404)', '介面位址或模型不存在 (404)'],
  408: ['请求超时 (408)', '請求逾時 (408)'],
  413: ['请求内容过大 (413)', '請求內容過大 (413)'],
  422: ['请求格式校验失败 (422)', '請求格式校驗失敗 (422)'],
  429: ['请求过于频繁或触发限流 (429)', '請求過於頻繁或觸發限流 (429)'],
  500: ['上游服务器内部错误 (500)', '上游伺服器內部錯誤 (500)'],
  502: ['上游网关连接异常 (502)', '上游閘道連線異常 (502)'],
  503: ['上游服务暂不可用 (503)', '上游服務暫不可用 (503)'],
  504: ['上游网关响应超时 (504)', '上游閘道回應逾時 (504)'],
};

const hasHan = (text: string) => /[\u4e00-\u9fa5]/.test(text);

function extractUpstreamMessage(payload: string): string | null {
    try {
        const parsed = JSON.parse(payload) as Record<string, unknown> | null;
        const error = parsed?.error;
        const message = (error as Record<string, unknown> | undefined)?.message
            ?? parsed?.message
            ?? parsed?.detail
            ?? parsed?.error_msg
            ?? (typeof error === 'string' ? error : null);
        if (typeof message === 'string' && message) return message;
    } catch {}
    const quoted = payload.match(/"message"\s*:\s*"([^"]+)"/);
    return quoted ? quoted[1] : null;
}

export function formatOctopusError(rawError: unknown, locale: OctopusErrorLocale): OctopusErrorCopy {
    const raw = String(rawError ?? '').trim();
    if (!raw) return { title: '', detail: '', raw: '' };
    if (locale === 'en') return { title: raw, detail: '', raw };

    const traditional = locale === 'zh_hant';
    const pick = (simplified: string, traditionalText: string) => (traditional ? traditionalText : simplified);

    const http = raw.match(/^HTTP\s+(\d{3})\s*:\s*([\s\S]*)$/i);
    if (http) {
        const status = Number(http[1]);
        const payload = http[2].trim();
        const upstream = extractUpstreamMessage(payload) ?? payload;
        const headline = HTTP_TITLES[status]
            ? pick(...HTTP_TITLES[status])
            : pick(`上游返回错误 (${status})`, `上游返回錯誤 (${status})`);

        if (status === 400 && typeof upstream === 'string') {
            const message = upstream.toLowerCase();
            if (/\bcall_id\b/.test(message) && /too long|maximum length|过长|過長/.test(message)) {
                return { title: pick('工具调用 ID 过长', '工具呼叫 ID 過長'), detail: '', raw };
            }
            if (message.includes('/v1/chat/completions') && message.includes('/v1/responses')
                && /不支持|不支援|does not support|not supported|only supports/.test(message)) {
                return { title: pick('此模型需使用 Responses 接口', '此模型需使用 Responses 介面'), detail: '', raw };
            }
        }

        let text = upstream;
        if (text) {
            const lower = text.toLowerCase();
            const payloadLower = payload.toLowerCase();
            if (!hasHan(text)) {
                if (payloadLower.includes('client_not_allowed') || lower.includes('only supports claude code')) {
                    text = pick('仅允许特定客户端调用', '僅允許特定客戶端呼叫');
                } else if (lower.includes('invalid_api_key') || lower.includes('incorrect api key') || lower.includes('invalid x-api-key')) {
                    text = pick('API 密钥无效或已过期', 'API 金鑰無效或已過期');
                } else if (lower.includes('insufficient_quota') || lower.includes('exceeded your current quota') || lower.includes('insufficient balance')) {
                    text = pick('账户额度或余额不足', '帳戶額度或餘額不足');
                } else if (lower.includes('rate limit') || lower.includes('too many requests')) {
                    text = pick('触发速率限制，请稍后重试', '觸發速率限制，請稍後重試');
                } else if (lower.includes('model_not_found') || lower.includes('model does not exist') || lower.includes('no such model')) {
                    text = pick('模型不存在或当前渠道未开通该模型', '模型不存在或目前管道未開通該模型');
                } else if (lower.includes('context_length_exceeded') || lower.includes('maximum context length') || lower.includes('prompt is too long')) {
                    text = pick('对话内容过长，超出模型上下文限制', '對話內容過長，超出模型上下文限制');
                } else if (lower.includes('bad gateway')) {
                    text = pick('上游网关不可达', '上游閘道無法連線');
                } else if (lower.includes('service unavailable') || lower.includes('overloaded')) {
                    text = pick('上游服务繁忙或维护中', '上游服務繁忙或維護中');
                } else if (lower.includes('gateway time-out') || lower.includes('gateway timeout')) {
                    text = pick('上游响应超时', '上游回應逾時');
                }
            }
            const detail = status === 401
                ? pick('请检查渠道 API Key 是否填写正确或已失效', '請檢查管道 API Key 是否填寫正確或已失效')
                : status === 403 && (payloadLower.includes('client_not_allowed') || lower.includes('claude code'))
                    ? pick('上游限制了客户端类型，该渠道可能拦截了非指定客户端请求', '上游限制了客戶端類型，該管道可能攔截了非指定客戶端請求')
                    : status === 429
                        ? pick('请求并发或频率超出限制，可稍后重试或切换其他渠道', '請求併發或頻率超出限制，可稍後重試或切換其他管道')
                        : status >= 500
                            ? pick('上游服务端暂时异常，通常重试或切换备选渠道即可恢复', '上游服務端暫時異常，通常重試或切換備選管道即可恢復')
                            : '';
            return { title: hasHan(text) ? `${headline}：${text}` : headline, detail, raw };
        }
        return { title: headline, detail: '', raw };
    }

    const sessionTitle = raw.match(/^SESSION_TITLE_TIMEOUT after (\d+)ms$/i);
    if (sessionTitle) {
        const seconds = Math.max(1, Math.round(Number(sessionTitle[1]) / 1000));
        return {
            title: pick(`会话标题生成超时（超过 ${seconds} 秒未完成）`, `會話標題產生逾時（超過 ${seconds} 秒未完成）`),
            detail: '',
            raw,
        };
    }

    if (/^upstream first output timeout after /i.test(raw)) {
        const seconds = Math.max(1, Math.round(Number(raw.slice(36).split('ms')[0]) / 1000));
        const attempts = raw.includes('；已尝试 ') ? raw.slice(raw.indexOf('；已尝试 ') + 5).split(' ')[0] : null;
        let title = pick(`等待上游有效输出超时（${seconds} 秒内未收到有效内容）`, `等待上游有效輸出逾時（${seconds} 秒內未收到有效內容）`);
        if (attempts) title += pick(`；共尝试 ${attempts} 次，仍未收到有效输出`, `；共嘗試 ${attempts} 次，仍未收到有效輸出`);
        return {
            title,
            detail: attempts
                ? pick('本次请求的重试次数已用尽。可切换模型或渠道，或压缩当前会话上下文后重试。', '本次請求的重試次數已用盡。可切換模型或管道，或壓縮目前對話上下文後重試。')
                : pick('本次尝试未收到非空白正文、推理内容或工具调用；是否继续重试取决于分组设置和剩余尝试次数。', '本次嘗試未收到非空白正文、推理內容或工具呼叫；是否繼續重試取決於分組設定和剩餘嘗試次數。'),
            raw,
        };
    }

    const firstEvent = raw.match(/^upstream first event timeout after (\d+)ms$/i);
    if (firstEvent) {
        const seconds = Math.max(1, Math.round(Number(firstEvent[1]) / 1000));
        return {
            title: pick(`等待上游首字响应超时（超过 ${seconds} 秒未返回数据）`, `等待上游首字回應逾時（超過 ${seconds} 秒未返回資料）`),
            detail: pick('上游迟迟未开始输出，已自动中断本轮等待', '上游遲遲未開始輸出，已自動中斷本輪等待'),
            raw,
        };
    }

    const streamTotal = raw.match(/^upstream stream total timeout after (\d+)ms$/i);
    if (streamTotal) {
        const seconds = Math.max(1, Math.round(Number(streamTotal[1]) / 1000));
        return {
            title: pick(`流式响应总时长超时（超过 ${seconds} 秒未完成）`, `串流回應總時長逾時（超過 ${seconds} 秒未完成）`),
            detail: pick('生成时间过长，已超出分组设置的流式总超时上限', '生成時間過長，已超出分組設定的串流總逾時上限'),
            raw,
        };
    }

    const probeTimeout = raw.match(/^probe timeout after (\d+)ms$/i);
    if (probeTimeout) {
        const seconds = Math.max(1, Math.round(Number(probeTimeout[1]) / 1000));
        return {
            title: pick(`测活超时（超过 ${seconds} 秒未响应）`, `測活逾時（超過 ${seconds} 秒未回應）`),
            detail: '',
            raw,
        };
    }

    const roundStopped = raw.match(/^round (\d+) stopped by user$/i);
    if (roundStopped) {
        return { title: pick(`第 ${roundStopped[1]} 轮请求已手动取消`, `第 ${roundStopped[1]} 輪請求已手動取消`), detail: '', raw };
    }

    const lower = raw.toLowerCase();
    if (lower === 'request canceled by user') {
        return { title: pick('请求已由用户手动取消', '請求已由使用者手動取消'), detail: '', raw };
    }
    if (lower === 'request canceled' || lower === 'aborted') {
        return { title: pick('请求已取消', '請求已取消'), detail: '', raw };
    }
    if (lower === 'unable to forward upstream stream') {
        return {
            title: pick('上游转发流式响应失败', '上游轉發串流回應失敗'),
            detail: pick('渠道在转发模型响应时报告异常，本次响应未能正常完成。可稍后重试或切换渠道；若反复出现，请联系渠道服务方并提供请求 ID。', '管道在轉發模型回應時回報異常，本次回應未能正常完成。可稍後重試或切換管道；若反覆出現，請聯絡管道服務方並提供請求 ID。'),
            raw,
        };
    }
    if (lower === 'upstream response stream was interrupted') {
        return {
            title: pick('上游流式响应中断', '上游串流回應中斷'),
            detail: pick('模型响应未能正常接收完成。可稍后重试或切换渠道；若反复出现，请联系渠道服务方并提供请求 ID。', '模型回應未能正常接收完成。可稍後重試或切換管道；若反覆出現，請聯絡管道服務方並提供請求 ID。'),
            raw,
        };
    }
    if (lower === 'upstream service temporarily unavailable') {
        return {
            title: pick('上游服务暂不可用', '上游服務暫不可用'),
            detail: pick('上游返回临时不可用错误。可稍后重试或切换渠道。', '上游回傳暫時無法使用的錯誤。可稍後重試或切換管道。'),
            raw,
        };
    }
    if (lower === 'upstream stream failed') {
        return { title: pick('上游流式输出意外中断', '上游串流輸出意外中斷'), detail: '', raw };
    }

    const manualGroup = raw.match(/^manual group "([^"]+)" has no active member selected$/i);
    if (manualGroup) {
        return {
            title: pick(`手动分组「${manualGroup[1]}」未选择可用成员`, `手動分組「${manualGroup[1]}」未選擇可用成員`),
            detail: pick('请先在分组或日志页中选择一个成员渠道', '請先在分組或日誌頁中選擇一個成員管道'),
            raw,
        };
    }

    const noMember = raw.match(/^no available member in group "([^"]+)"$/i);
    if (noMember) {
        return {
            title: pick(`分组「${noMember[1]}」暂无可用成员`, `分組「${noMember[1]}」暫無可用成員`),
            detail: pick('成员可能均已禁用或处于失败冷却中', '成員可能均已停用或處於失敗冷卻中'),
            raw,
        };
    }

    const goneMember = raw.match(/^member "([^"]+)" is no longer available in group "([^"]+)"$/i);
    if (goneMember) {
        return {
            title: pick(`分组「${goneMember[2]}」中的成员「${goneMember[1]}」当前不可用`, `分組「${goneMember[2]}」中的成員「${goneMember[1]}」目前不可用`),
            detail: '',
            raw,
        };
    }

    const missingGroup = raw.match(/^group (\d+) not found$/i);
    if (missingGroup) {
        return { title: pick(`未找到对应分组 (ID: ${missingGroup[1]})`, `未找到對應分組 (ID: ${missingGroup[1]})`), detail: '', raw };
    }

    if (lower.includes('econnrefused')) {
        return {
            title: pick('无法连接到上游服务器（连接被拒绝）', '無法連線到上游伺服器（連線被拒絕）'),
            detail: pick('请检查渠道 Base URL 地址或本地代理端口是否正常', '請檢查管道 Base URL 位址或本機代理連接埠是否正常'),
            raw,
        };
    }
    if (lower.includes('enotfound') || lower.includes('eai_again')) {
        return { title: pick('上游域名解析失败，请检查网络或地址拼写', '上游網域名稱解析失敗，請檢查網路或位址拼寫'), detail: '', raw };
    }
    if (lower.includes('etimedout') || lower.includes('connect timeout') || lower.includes('headers timeout') || lower.includes('body timeout')) {
        return {
            title: pick('连接上游服务器超时', '連線上游伺服器逾時'),
            detail: pick('网络延迟较高或上游服务响应缓慢，可检查代理设置', '網路延遲較高或上游服務回應緩慢，可檢查代理設定'),
            raw,
        };
    }
    if (lower === 'terminated' || lower.includes('econnreset') || lower.includes('socket hang up') || lower.includes('premature close')) {
        return { title: pick('与上游的连接意外断开', '與上游的連線意外中斷'), detail: '', raw };
    }
    if (lower.includes('fetch failed') || lower.includes('network error')) {
        return {
            title: pick('网络请求失败，无法访问上游接口', '網路請求失敗，無法存取上游介面'),
            detail: pick('请检查网络连通性、代理开关或渠道地址是否正确', '請檢查網路連通性、代理開關或管道位址是否正確'),
            raw,
        };
    }

    return { title: raw, detail: '', raw };
}
