import { now, later, clear, observe, ctx, owner, self, Mutation, listen, cleanup, add, ms, kb } from './common.js';

export const boot = { start: now(), ready: null };
export function watchStartup() {
    const stops = [],
        files = [],
        resources = new Map(),
        info = new Map();
    let manifests = 0,
        first = Infinity,
        last = 0,
        skipped = 0;
    const stop = () => cleanup(stops);
    try {
        const controller = new AbortController();
        const { getExtensionManifest } = ctx();
        const record = (node, existing = false) => {
            const js = node.tagName === 'SCRIPT';
            if (!js && node.tagName !== 'LINK') return;
            const url = js ? node.src : node.href;
            if (!url?.includes('/scripts/extensions/')) return;
            const key = owner(url);
            if (key === self || key.includes(' ')) return;
            const ext = getExtensionManifest?.(key);
            const file = js ? ext?.js : ext?.css;
            const id = (key + (js ? '-js' : '-css')).replace(/[^a-z0-9_-]/gi, '_');
            if (file ? !decodeURIComponent(new URL(url).pathname).endsWith('/' + file) : node.id !== id) return;
            if (files.length >= 512) {
                skipped++;
                return;
            }
            const entry = { key, js, start: now(), status: existing ? '검사기 전 삽입' : '완료 미확인' };
            files.push(entry);
            if (existing) return;
            for (const ev of ['load', 'error'])
                node.addEventListener(
                    ev,
                    () => {
                        entry.status = ev === 'load' ? '로드' : '실패';
                        entry.duration = now() - entry.start;
                    },
                    { once: true, signal: controller.signal },
                );
        };
        stops.push(() => controller.abort());
        for (const n of document.querySelectorAll('script[src],link[rel="stylesheet"]')) {
            try {
                record(n, true);
            } catch {
                skipped++;
            }
        }
        const mo = new Mutation((records) => {
            for (const change of records)
                for (const n of change.addedNodes) {
                    try {
                        record(n);
                    } catch {
                        skipped++;
                    }
                }
        });
        stops.push(() => mo.disconnect());
        for (const el of [document.head, document.body]) if (el) mo.observe(el, { childList: true });
        observe(
            stops,
            'resource',
            (e) => {
                if (!e.name.includes('/scripts/extensions/')) return;
                const key = owner(e.name);
                if (key.includes(' ') || key === self) return;
                if (new URL(e.name).pathname.endsWith('/manifest.json')) {
                    manifests++;
                    // Include time queued in the browser. A long request isn't proof of slow code.
                    if (info.size < 512 || info.has(key)) info.set(key, Math.max(info.get(key) || 0, e.duration));
                    else skipped++;
                    first = Math.min(first, e.startTime);
                    last = Math.max(last, e.responseEnd);
                    return;
                }
                if (resources.size >= 512) {
                    skipped++;
                    return;
                }
                const item = resources.get(key) || { n: 0, transfer: 0, body: 0 };
                item.n++;
                item.transfer += e.transferSize || 0;
                item.body += e.encodedBodySize || 0;
                resources.set(key, item);
            },
            { buffered: true },
        );
        const timer = later(stop, 120000);
        stops.push(() => clear(timer));
        listen(stops, 'APP_READY', () => {
            boot.ready = now();
            const id = later(stop, 3000);
            stops.push(() => clear(id));
        });
        window.addEventListener('pagehide', stop, { once: true, signal: controller.signal });
    } catch {
        stop();
        skipped++;
    }
    return (r, name) => {
        if (boot.ready !== null) r.metrics.ready = boot.ready;
        const groups = new Map();
        for (const f of files) {
            if (!groups.has(f.key)) groups.set(f.key, []);
            groups.get(f.key).push(f);
        }
        const missing = [...groups.keys()].filter((k) => !info.has(k)).length;
        if (missing)
            r.notes.push(
                '시작 파일이 확인된 확장 중 ' +
                    missing +
                    '개의 기본 정보 요청 기록이 없습니다. 브라우저 기록 한도 등으로 일부가 빠졌을 수 있어요.',
            );
        add(
            r,
            '시작',
            '페이지 시작부터',
            '검사기 시작 ' +
                ms(boot.start) +
                ' → 앱 준비 ' +
                ms(boot.ready) +
                ' · 확인된 기본 정보 요청(manifest) ' +
                manifests +
                '건' +
                (manifests ? ' (병렬 구간 ' + ms(last - first) + ')' : '') +
                ' · 진입 파일 ' +
                files.length +
                '개 · 요청 기록 없는 확장 ' +
                missing +
                '개 · 검사 중 생략 ' +
                skipped,
            '진입 파일은 삽입 관측부터 load까지예요. 네트워크·모듈 평가가 섞이고 서로 겹칠 수 있어요. 전송 0은 캐시나 권한 제한일 수 있어요.',
            0,
            '',
            { manifests, missing, span: manifests ? last - first : null },
        );
        for (const key of info.keys()) if (!groups.has(key)) groups.set(key, []);
        const rows = [...groups].map(([key, items]) => ({
            key,
            items,
            infoMs: info.get(key),
            max: Math.max(0, ...items.map((x) => x.duration || 0)),
        }));
        const longest = (item) => Math.max(item.max, item.infoMs || 0);
        for (const { key, items, max, infoMs } of rows.sort((a, b) => longest(b) - longest(a)).slice(0, 60)) {
            const { alias, label } = name(key);
            const res = resources.get(key);
            const text = items
                .map((x) => (x.js ? 'JS ' : 'CSS ') + x.status + (x.duration != null ? ' ' + ms(x.duration) : ''))
                .concat(infoMs != null ? ['기본 정보 요청 ' + ms(infoMs)] : [])
                .join(' · ');
            add(
                r,
                '시작',
                alias,
                text +
                    (res
                        ? ' · 시작 리소스 ' + res.n + '개 / 전송 ' + kb(res.transfer) + ' / 압축 본문 ' + kb(res.body)
                        : ''),
                '초기 실행 이후의 반복 비용은 실시간 검사에서 확인하세요.',
                max >= 500 || items.some((x) => x.status === '실패') ? 1 : 0,
                label,
                { infoMs, load: max, failed: items.filter((x) => x.status === '실패').length },
            );
        }
        if (rows.length > 60) r.notes.push('시작 확장 ' + (rows.length - 60) + '개 생략');
    };
}

// Keep only categories and timings. No URLs, methods, headers, bodies or query strings.
const paths = new Map([
    ['/api/chats/get', '대화 읽기'],
    ['/api/chats/group/get', '대화 읽기'],
    ['/api/chats/save', '대화 저장'],
    ['/api/chats/group/save', '대화 저장'],
    ['/api/settings/get', '설정 읽기'],
    ['/api/settings/save', '설정 저장'],
    ['/api/worldinfo/get', '월드 인포 읽기'],
    ['/api/tokenizers/count', '토큰 계산'],
    ['/api/characters/all', '캐릭터 목록'],
]);
export function resource(e) {
    const u = new URL(e.name);
    let type;
    if (u.origin === location.origin) {
        type = paths.get(u.pathname);
        if (/^\/api\/(backends\/[\w-]+|novelai)\/generate$/.test(u.pathname)) type = '생성 요청';
        if (/^\/api\/tokenizers\/[\w-]+\/(count|encode)$/.test(u.pathname)) type = '토큰 계산';
    }
    if (!type && /\.(woff2?|ttf|otf)$/i.test(u.pathname)) type = u.origin === location.origin ? '글꼴' : '외부 글꼴';
    if (!type && ['img', 'video', 'audio'].includes(e.initiatorType)) type = '미디어';
    if (!type && e.initiatorType === 'css' && /\.(jpe?g|webp|png|gif|avif)$/i.test(u.pathname)) type = 'CSS 이미지';
    if (!type) return;
    return {
        type,
        t: e.startTime,
        response: e.responseStart,
        end: e.responseEnd,
        bytes: e.transferSize || 0,
        body: e.encodedBodySize || 0,
        error: e.responseStatus >= 400,
    };
}
export function traffic(r, resources, tasks) {
    for (const type of new Set(resources.map((e) => e.type))) {
        const rows = resources.filter((x) => x.type === type).sort((a, b) => a.end - b.end);
        const gap = Math.min(...rows.slice(1).map((x, i) => x.end - rows[i].end));
        const overlap = rows.filter((x) => tasks.some((a) => a.t < x.end && a.end > x.t)).length;
        const sum = (key) => rows.reduce((s, x) => s + x[key], 0);
        const longest = Math.max(...rows.map((x) => x.end - x.t));
        if (type === '설정 읽기') r.metrics.config = longest;
        if (type === '대화 읽기') r.metrics.chatRead = longest;
        add(
            r,
            '저장·통신',
            type,
            '완료 관측 ' +
                rows.length +
                '건 · 최장 ' +
                ms(longest) +
                (rows.length > 1 ? ' · 최소 완료 간격 ' + ms(gap) : '') +
                ' · 긴 작업 겹침 ' +
                overlap +
                '건 · HTTP 오류 확인 ' +
                sum('error') +
                '건 · 전송 ' +
                kb(sum('bytes')) +
                ' / 응답 본문 ' +
                kb(sum('body')),
            '저장 주체·요청 크기·파일 크기는 알 수 없어요. 완료 기록만 보며 대기와 실행은 겹칠 수 있어요. 전송 0은 캐시 또는 측정 제한일 수 있어요.',
            0,
            '',
            { longest, requests: rows.length, body: sum('body'), transfer: sum('bytes'), errors: sum('error') },
        );
    }
}
