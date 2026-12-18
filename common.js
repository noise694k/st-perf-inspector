// Measurement primitives. Only displayName may contain user-defined strings.
export const now = () => performance.now();
export const later = window.setTimeout.bind(window);
export const clear = window.clearTimeout.bind(window);
export const raf = window.requestAnimationFrame.bind(window);
export const Mutation = window.MutationObserver;
export const sleep = (ms) => new Promise((resolve) => later(resolve, ms));
export const ctx = () => window.SillyTavern?.getContext?.() || {};
export const selfUI = '.pi-overlay,.pi-chip,#pi-settings,#pi-wand';
export const ms = (n) => (Number.isFinite(n) ? Number(n.toFixed(1)) + 'ms' : '미측정');
export const kb = (n) => (n ? (n / 1024).toFixed(1) + 'KB' : '0B');
export const quantile = (sorted, p) => sorted[Math.ceil(sorted.length * p) - 1];
export const total = (a) => a.reduce((sum, n) => sum + n, 0);
export const version = '0.4.2';
export const modes = { quick: '빠른', live: '실시간', boot: '시작 과정', rules: '남은 규칙' };
export const sections = [
    '지연',
    '시작',
    '채팅 전환',
    '입력·스크롤',
    '생성',
    '저장·통신',
    '화면',
    '정규식',
    '등록',
    '검사 비용',
];
export const metricNames = {
    scrollMax: '스크롤 중 가장 긴 끊김',
    scroll: '스크롤 중 느린 구간의 화면 갱신 간격',
    input: '눌렀을 때 반응하기까지 최장 대기',
    chatRead: '대화를 받아오는 데 걸린 최장 시간',
    chatDraw: '대화를 받은 뒤 열릴 때까지 최장 시간',
    first: '답변 첫 부분이 도착하기까지 (최근)',
    format: '메시지 글과 서식을 처리한 평균 시간',
    ready: '처음 켜서 준비되기까지',
    config: '설정 정보를 받기까지 최장 시간',
    tasks: '화면을 오래 붙잡은 작업 (10초당)',
    block: '화면 갱신 지연 지표 (10초당)',
    chat: '채팅창을 구성하는 항목 수',
    frames: '채팅 속 작은 화면 수',
    shift: '화면이 밀린 최대 점수',
};
export function report(mode) {
    return { version, at: Date.now(), mode, metrics: {}, cards: [], notes: [], duration: 0, hidden: 0 };
}
export function add(r, section, alias, detail, hint = '', level = 0, displayName = '', facts = {}) {
    r.cards.push({
        section,
        alias,
        detail,
        hint,
        level,
        displayName: typeof displayName === 'string' ? displayName.slice(0, 80) : '',
        // Explanations consume numbers directly. Never interpolate a display name into stored prose.
        facts: Object.fromEntries(Object.entries(facts).filter(([, v]) => Number.isFinite(v))),
    });
}

// Collectors are synchronous and must never break ST's own event delivery.
export function listen(cleanups, key, fn, { eventTypes, eventSource } = ctx()) {
    const type = eventTypes?.[key] || (key.startsWith('message_iframe_') && key);
    if (!type || !eventSource?.on || !eventSource.removeListener) return false;
    const handler = (...args) => {
        try {
            fn(...args);
        } catch {
            /* skip incompatible sample */
        }
    };
    eventSource.on(type, handler);
    cleanups.push(() => eventSource.removeListener(type, handler));
    return true;
}
export function cleanup(list) {
    for (const stop of list.splice(0).reverse()) {
        try {
            stop();
        } catch {
            /* continue with the other instruments */
        }
    }
}
export function observe(list, type, fn, options = {}) {
    try {
        if (!globalThis.PerformanceObserver?.supportedEntryTypes?.includes(type)) return false;
        const read = (entries) => {
            for (const e of entries) {
                try {
                    fn(e);
                } catch {
                    /* cross-origin or removed frame */
                }
            }
        };
        const po = new PerformanceObserver((entries) => read(entries.getEntries()));
        po.observe({ type, ...options });
        list.push(() => {
            try {
                read(po.takeRecords());
            } finally {
                po.disconnect();
            }
        });
        return true;
    } catch {
        return false;
    }
}
export function owner(url) {
    if (!url) return '미분류';
    if (/^(blob|about|data):/.test(url)) return '동적 코드';
    try {
        const u = new URL(url, location.href);
        if (u.origin !== location.origin) return '외부 코드';
        const path = decodeURIComponent(u.pathname);
        const ext = path.match(/\/scripts\/extensions\/((?:third-party\/)?[^/]+)\//);
        return ext ? ext[1] : '본체·공용 코드';
    } catch {
        return '미분류';
    }
}
export const self = owner(import.meta.url);
const fixed = ['본체·공용 코드', '동적 코드', '미분류', '외부 코드', '검사기 경유', '기타 iframe'];
export function aliases() {
    const { getExtensionManifest } = ctx();
    const names = new Map();
    const counts = new Map();
    return (key, type, label) => {
        if (key === self) key = '검사기 경유';
        if (fixed.includes(key)) return { alias: key };
        if (!names.has(key)) {
            if (names.size >= 512) return { alias: '표시 한도 초과' };
            if (!type) {
                type = key.startsWith('third-party/') ? '확장' : '기본 확장';
                label = key.split('/').pop();
                try {
                    label = getExtensionManifest?.(key)?.display_name || label;
                } catch {
                    /* folder */
                }
            }
            const n = (counts.get(type) || 0) + 1;
            counts.set(type, n);
            names.set(key, { alias: type + ' ' + n, label });
        }
        return names.get(key);
    };
}
export function cap(r, count, unit) {
    if (count > 0) r.notes.push(unit + ' ' + count + '건 생략');
}
// Never put error messages, stack traces or URLs into reports.
export function failureHint(error) {
    switch (error?.name) {
        case 'QuotaExceededError':
            return '기기 저장 공간이 부족합니다.';
        case 'NotAllowedError':
        case 'SecurityError':
            return '브라우저의 사이트 권한과 저장 허용 여부를 확인하세요.';
        case 'TypeError':
            return '필요한 기능이나 데이터 형식을 확인하지 못했어요. 새로고침 후에도 같으면 버전 호환성을 확인하세요.';
        case 'TimeoutError':
            return '응답이 늦어 중단했어요. 잠시 후 다시 시도하세요.';
        default:
            return '잠시 후 다시 시도하세요. 같은 문제가 반복되면 검사 종류와 이 안내를 알려 주세요.';
    }
}
export async function bounded(promise, timeout = 1800) {
    let id;
    try {
        return await Promise.race([
            promise,
            new Promise((_, reject) => {
                id = later(() => reject(new DOMException('timeout', 'TimeoutError')), timeout);
            }),
        ]);
    } finally {
        clear(id);
    }
}
