export type HostState = Readonly<{
    scheme: 'light' | 'dark';
    locale: 'zh_hans' | 'zh_hant' | 'en';
}>;

export const defaultHost: HostState = Object.freeze({ scheme: 'light', locale: 'zh_hans' });

export function mergeHost(input: unknown, current: HostState = defaultHost): HostState {
    if (input === undefined) return current;
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new TypeError('Host state must be an object');
    }
    const patch = input as Record<string, unknown>;
    if (Object.keys(patch).some(key => key !== 'scheme' && key !== 'locale')) {
        throw new TypeError('Host state only accepts scheme and locale');
    }
    if (Object.hasOwn(patch, 'scheme') && patch.scheme !== 'light' && patch.scheme !== 'dark') {
        throw new TypeError('Host scheme must be light or dark');
    }
    if (Object.hasOwn(patch, 'locale') && patch.locale !== 'zh_hans' && patch.locale !== 'zh_hant' && patch.locale !== 'en') {
        throw new TypeError('Host locale must be zh_hans, zh_hant or en');
    }
    return Object.freeze({
        scheme: Object.hasOwn(patch, 'scheme') ? patch.scheme as HostState['scheme'] : current.scheme,
        locale: Object.hasOwn(patch, 'locale') ? patch.locale as HostState['locale'] : current.locale,
    });
}
