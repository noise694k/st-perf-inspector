import { add, cap, ctx, ms, now, owner, self, selfUI, sleep } from './common.js';
import { embeddedSource } from './performance.js';

const props = [
    'backdrop-filter',
    '-webkit-backdrop-filter',
    'filter',
    'box-shadow',
    'background-attachment',
    'mix-blend-mode',
];
function effect(prop, v, cs) {
    if (!v || v === 'none') return;
    if (prop.includes('filter')) {
        if ([...v.matchAll(/blur\(\s*([\d.]+)px/g)].some((m) => Number(m[1]) > 0))
            return prop === 'filter' ? '요소 블러' : '배경 블러';
        if (v.includes('drop-shadow(')) return '그림자 필터';
    }
    if (prop === 'box-shadow') {
        for (const shadow of v.split(/,\s*(?![^()]*\))/)) {
            const lengths = [...shadow.matchAll(/(-?[\d.]+)px/g)];
            if (Number(lengths[2]?.[1]) >= 24) return '큰 그림자';
        }
    }
    if (prop === 'background-attachment' && v.includes('fixed') && cs.backgroundImage !== 'none') return '고정 배경';
    if (prop === 'mix-blend-mode' && v !== 'normal') return '혼합 효과';
}
function area(el) {
    if (el.closest(selfUI) || !el.getClientRects().length) return 0;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return 0;
    const rect = el.getBoundingClientRect();
    let l = Math.max(rect.left, 0),
        t = Math.max(rect.top, 0),
        b = Math.min(rect.bottom, innerHeight),
        right = Math.min(rect.right, innerWidth);
    for (let p = el.parentElement; p && b > t && right > l; p = p.parentElement) {
        const style = getComputedStyle(p);
        if (style.display === 'none' || style.opacity === '0') return 0;
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const a = p.getBoundingClientRect();
        if (style.overflowX !== 'visible') {
            l = Math.max(l, a.left);
            right = Math.min(right, a.right);
        }
        if (style.overflowY !== 'visible') {
            t = Math.max(t, a.top);
            b = Math.min(b, a.bottom);
        }
    }
    return Math.max(0, right - l) * Math.max(0, b - t);
}
function budget(signal, limit) {
    let last = now(),
        start = last,
        used = 0;
    return () => {
        signal.throwIfAborted();
        const t = now();
        if (t - start > 1100 || used + t - last > limit) return false;
        if (t - last < 5) return true;
        used += t - last;
        return sleep(0).then(() => {
            last = now();
            signal.throwIfAborted();
            return true;
        });
    };
}
function sheetSource(sheet, name) {
    if (sheet.href) {
        const key = owner(sheet.href);
        if (key !== self) return name(key);
        return null;
    }
    if (sheet.ownerNode?.id === 'custom-style') return { alias: '사용자 CSS·테마' };
    return name(sheet, '스타일 태그', sheet.ownerNode?.id);
}
async function styles(r, name, check) {
    const start = now();
    const candidates = [],
        query = new Map(),
        matches = new Map();
    let read = 0,
        blocked = 0,
        ignored = 0,
        checks = 0,
        fonts = 0,
        limited = false;
    function* walk(sheet, depth = 0) {
        if (!sheet || sheet.disabled || (sheet.media?.mediaText && !matchMedia(sheet.media.mediaText).matches)) return;
        if (depth > 6) {
            ignored++;
            return;
        }
        try {
            const source = sheetSource(sheet, name);
            if (source) yield* rules(sheet.cssRules, source, depth);
        } catch {
            blocked++;
        }
    }
    function* rules(list, source, depth) {
        if (depth > 6) {
            ignored++;
            return;
        }
        for (const rule of list) {
            yield;
            try {
                if (rule.media?.mediaText && !matchMedia(rule.media.mediaText).matches) continue;
                if (rule.type === CSSRule.SUPPORTS_RULE && !CSS.supports(rule.conditionText)) continue;
                if (rule.type === CSSRule.IMPORT_RULE) {
                    if (!rule.supportsText || CSS.supports(rule.supportsText)) yield* walk(rule.styleSheet, depth + 1);
                } else if (rule.type === CSSRule.FONT_FACE_RULE) fonts++;
                else if (rule.type === CSSRule.STYLE_RULE) {
                    if (rule.cssRules?.length) ignored++; // nesting cannot be matched independently
                    const keys = props.filter((p) => {
                        const value = rule.style.getPropertyValue(p);
                        if (!value || /^(none|normal|initial|inherit|unset|revert|scroll|local)$/.test(value))
                            return false;
                        if (value.includes('var(')) return true;
                        if (p === 'background-attachment') return value.includes('fixed');
                        if (p.includes('filter')) return /blur\(|drop-shadow\(/.test(value);
                        return true;
                    });
                    if (keys.length) candidates.push({ source, selector: rule.selectorText, keys });
                } else if (rule.cssRules && rule.type !== CSSRule.KEYFRAMES_RULE) {
                    if (
                        (rule.conditionText && !rule.media && rule.type !== CSSRule.SUPPORTS_RULE) ||
                        rule.constructor.name === 'CSSScopeRule'
                    )
                        ignored++;
                    else yield* rules(rule.cssRules, source, depth + 1);
                }
            } catch {
                ignored++;
            }
        }
    }
    const sheets = [...document.styleSheets, ...(document.adoptedStyleSheets || [])];
    outer: for (const sheet of sheets.reverse()) {
        for (const _ of walk(sheet)) {
            if (++read > 30000 || (read % 80 === 0 && !(await check()))) {
                limited = true;
                break outer;
            }
        }
    }
    candidates.unshift({
        source: { alias: '인라인 스타일' },
        selector: '[style*="filter"],[style*="box-shadow"],[style*="blend-mode"],[style*="background"]',
        keys: props,
        inline: true,
    });
    for (const { source, selector, keys, inline } of candidates) {
        if (checks > 3000 || query.size >= 800 || !(await check())) {
            limited = true;
            break;
        }
        const pseudo = selector.match(/::?(before|after)$/i);
        if (selector.length > 500 || selector.includes(':has(') || (pseudo && selector.includes(','))) {
            ignored++;
            continue;
        }
        const base = pseudo ? selector.slice(0, pseudo.index) || '*' : selector;
        try {
            if (!query.has(base)) query.set(base, document.querySelectorAll(base));
            const nodes = query.get(base);
            ignored += Math.max(0, nodes.length - 80);
            for (let i = 0; i < Math.min(80, nodes.length); i++) {
                if (++checks % 10 === 0 && !(await check())) {
                    limited = true;
                    break;
                }
                const el = nodes[i];
                if (el.closest(selfUI)) continue;
                const cs = getComputedStyle(el, pseudo ? '::' + pseudo[1] : null);
                if (pseudo && ['none', 'normal'].includes(cs.content)) continue;
                for (const key of keys) {
                    if (inline && !el.style.getPropertyValue(key)) continue;
                    const kind = effect(key, cs.getPropertyValue(key), cs);
                    if (!kind || cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
                    const pixels = area(el);
                    if (!pixels) continue;
                    if (!matches.has(el)) matches.set(el, new Map());
                    const effects = matches.get(el);
                    const label = kind + (pseudo ? ' (가상 요소)' : '');
                    if (!effects.has(label)) effects.set(label, { pixels, sources: new Map() });
                    effects.get(label).sources.set(source.alias, source);
                }
            }
        } catch {
            ignored++;
        }
    }
    const summary = new Map();
    for (const effects of matches.values())
        for (const [kind, { pixels, sources }] of effects) {
            const who = sources.size === 1 ? [...sources.values()][0] : { alias: '후보 복수' };
            const key = kind + who.alias;
            const row = summary.get(key) || { kind, who, count: 0, max: 0 };
            row.count++;
            row.max = Math.max(row.max, pixels);
            summary.set(key, row);
        }
    const viewport = Math.max(1, innerWidth * innerHeight);
    for (const { kind, who, count, max } of summary.values()) {
        add(
            r,
            '화면',
            who.alias,
            kind + ' · 화면 안 ' + count + '곳 · 가장 큰 영역 약 ' + Math.round((max * 100) / viewport) + '%',
            '계산된 효과와 일치 선택자를 대조한 후보예요. 우선순위·변수·레이어·겹침·가상 요소 면적은 확정할 수 없어요. 테마 한 가지만 바꿔 같은 구간을 비교하세요.',
            1,
            who.label,
            { area: Math.round((max * 100) / viewport) },
        );
    }
    add(
        r,
        '검사 비용',
        'CSS 표본',
        '순회 ' +
            ms(now() - start) +
            ' (양보 포함) · 규칙 ' +
            read +
            '개 / 요소 확인 ' +
            checks +
            '회 / 글꼴 선언 ' +
            fonts +
            '개 · 접근 제한 ' +
            blocked +
            '개 · 생략 ' +
            ignored,
    );
    if (limited) r.notes.push('CSS 표본·시간 한도 도달');
    if (blocked || ignored) r.notes.push('일부 CSS 조건·접근 제한 및 선택자당 80개 상한 적용');
}
async function media(r, check) {
    const nodes = document.querySelectorAll('img,video,canvas');
    let visible = 0,
        playing = 0,
        gif = 0,
        large = 0,
        max = 0,
        shown = 0,
        i = 0;
    for (; i < Math.min(nodes.length, 350) && (await check()); i++) {
        const el = nodes[i];
        if (!area(el)) continue;
        visible++;
        const pixels =
            el.tagName === 'VIDEO'
                ? el.videoWidth * el.videoHeight
                : el.tagName === 'CANVAS'
                  ? el.width * el.height
                  : el.naturalWidth * el.naturalHeight;
        if (el.tagName === 'VIDEO' && !el.paused && !el.ended) playing++;
        if (/\.gif(?:$|[?#])/i.test(el.currentSrc || '')) gif++;
        if (pixels >= 2000000) large++;
        if (pixels > max) {
            max = pixels;
            shown = el.clientWidth * el.clientHeight;
        }
    }
    const backgrounds = ['bg1', 'bg2', 'chat', 'sheld']
        .map((id) => document.getElementById(id))
        .filter((el) => el && area(el) && getComputedStyle(el).backgroundImage.includes('url('));
    add(
        r,
        '화면',
        '미디어·배경',
        '검토 ' +
            i +
            '개 중 화면 안 ' +
            visible +
            '개 · 2MP 이상 ' +
            large +
            ' · GIF 후보 ' +
            gif +
            ' · 재생 영상 ' +
            playing +
            ' · 최대 원본 ' +
            (max / 1e6).toFixed(2) +
            'MP / 표시 상자 ' +
            (shown / 1e6).toFixed(2) +
            'MP · 주요 배경 이미지 ' +
            backgrounds.length,
        '이미지·영상·canvas의 픽셀 수예요. CSS 배경은 다시 불러오지 않아 원본 크기를 알 수 없어요. 고해상도 배경을 바꾸고 스크롤을 비교하세요.',
        large || playing ? 1 : 0,
        '',
        { large, playing, gif },
    );
    cap(r, nodes.length - i, '미디어');
    const animations = document.getAnimations?.() || [];
    let heavy = 0,
        light = 0,
        endless = 0,
        other = 0;
    for (i = 0; i < Math.min(200, animations.length) && (await check()); i++) {
        const a = animations[i];
        const target = a.effect?.target;
        if (a.playState !== 'running' || !target?.closest || !area(target)) continue;
        if (a.effect.getTiming().iterations === Infinity) endless++;
        const keys = Object.keys(a.effect.getKeyframes()[0] || {}).filter(
            (k) => !['offset', 'computedOffset', 'composite', 'easing'].includes(k),
        );
        if (keys.some((k) => /filter|shadow|width|height|top|left|margin|padding|background|size/i.test(k))) heavy++;
        else if (keys.length && keys.every((k) => /^(transform|opacity|scale|translate|rotate)$/.test(k))) light++;
        else other++;
    }
    add(
        r,
        '화면',
        '화면 안 애니메이션',
        '레이아웃·필터 등 ' + heavy + ' · 변환·투명도 위주 ' + light + ' · 기타 ' + other + ' · 무한 반복 ' + endless,
        '첫 키프레임 기준 후보예요. 동작 줄이기 옵션의 효과를 비교하세요.',
        heavy ? 1 : 0,
        '',
        { heavy, light, endless },
    );
    cap(r, animations.length - i, '애니메이션');
}
export async function screen(r, name, signal) {
    const check = budget(signal, 45);
    const chat = document.getElementById('chat');
    const nodes = chat?.getElementsByTagName('*').length || 0;
    const page =
        document.getElementsByTagName('*').length -
        [...document.querySelectorAll(selfUI)].reduce((n, e) => n + 1 + e.getElementsByTagName('*').length, 0);
    const messages = chat?.querySelectorAll('.mes').length || 0;
    const menus =
        document.querySelectorAll('#extensions_settings *,#extensions_settings2 *').length -
        (document.querySelector('#pi-settings')?.getElementsByTagName('*').length + 1 || 0);
    const frames = document.querySelectorAll('iframe');
    const count = chat?.querySelectorAll('iframe').length || 0;
    const pu = ctx().powerUserSettings || {};
    if (chat) {
        r.metrics.chat = nodes;
        r.metrics.frames = count;
    }
    add(
        r,
        '화면',
        '채팅과 페이지',
        '표시 목록 ' +
            messages +
            '개 · 채팅 안 ' +
            nodes +
            '개 / 밖 ' +
            (page - nodes) +
            '개 (확장 설정 ' +
            menus +
            '개) · 페이지 ' +
            page +
            '개' +
            ' · 블러 해제 ' +
            (document.body.classList.contains('no-blur') ? '켜짐' : '꺼짐') +
            ' · 동작 줄이기 ' +
            (pu.reduced_motion ? '켜짐' : '꺼짐'),
        nodes >= 8000 || messages >= 100
            ? '한 번에 불러올 메시지 수를 줄여 비교하세요.'
            : '채팅 요소 수만으로 메시지를 줄일 근거는 약해요.',
        nodes >= 8000 || messages >= 100 ? 1 : 0,
        '',
        { messages, menus, nodes, page },
    );
    const list = chat?.querySelectorAll('.mes') || [];
    const heavy = [];
    for (let j = list.length - 1; j >= 0 && heavy.length < 400 && (await check()); j--) {
        const el = list[j];
        heavy.push({ id: el.getAttribute('mesid'), n: el.getElementsByTagName('*').length });
    }
    if (heavy.length) {
        const top = heavy.sort((a, b) => b.n - a.n).slice(0, 3);
        add(
            r,
            '화면',
            '요소가 많은 메시지',
            top.map((x, i) => i + 1 + '위 ' + x.n + '개').join(' · '),
            '요소 수가 많은 순서예요. 표·코드 블록·상태창을 살펴보세요. iframe 내부는 별도예요.',
            top[0].n >= 500 ? 1 : 0,
            top.map((x) => (/^\d{1,8}$/.test(x.id) ? '#' + x.id : '–')).join(' / '),
        );
    }
    cap(r, list.length - heavy.length, '메시지');
    const chars = [0, 0];
    let blocked = 0,
        max = 0,
        i = 0,
        rows = 0;
    for (; i < Math.min(frames.length, 120) && (await check()); i++) {
        const el = frames[i],
            inside = chat?.contains(el);
        try {
            chars[inside ? 0 : 1] += el.getAttribute('srcdoc')?.length || 0;
            const doc = el.contentDocument;
            if (!doc) {
                blocked++;
                continue;
            }
            const size = doc.getElementsByTagName('*').length;
            max = Math.max(max, size);
            const running = doc.getAnimations?.().filter((a) => a.playState === 'running').length || 0;
            if (size >= 1500 || running || inside) {
                const who = embeddedSource(el, name) || { alias: 'iframe ' + (i + 1) };
                if (++rows <= 30)
                    add(
                        r,
                        '화면',
                        who.alias,
                        (inside ? '채팅 안' : '채팅 밖') +
                            ' · 내부 요소 ' +
                            size +
                            '개 · 실행 애니메이션 ' +
                            running +
                            '개',
                        'iframe 개수보다 한 프레임 안의 요소나 실행 코드가 더 중요할 수 있어요.',
                        size >= 1500 || running > 10 ? 1 : 0,
                        who.label,
                    );
            }
        } catch {
            blocked++;
        }
    }
    add(
        r,
        '화면',
        'iframe',
        '채팅 안 ' +
            count +
            '개 / 밖 ' +
            (frames.length - count) +
            '개 · srcdoc 안 ' +
            chars[0] +
            '자 / 밖 ' +
            chars[1] +
            '자 · 내부 최대 ' +
            max +
            '개 · 접근 불가 ' +
            blocked +
            '개 · 보호 표시 ' +
            document.querySelectorAll('[data-th-iframe-id]').length +
            '개',
    );
    cap(r, frames.length - i + Math.max(0, rows - 30), 'iframe');
    await media(r, budget(signal, 50));
    await styles(r, name, budget(signal, 135));
}
