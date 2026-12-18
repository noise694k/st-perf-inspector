import { codeHint, featureTitle, trackMenus } from './features.js';
import { observe, owner, selfUI, ms, total, add, cap } from './common.js';
import { resource, traffic, boot } from './loading.js';

export const messageId = /^TH-message--(\d+)--\d+(?:_\d+)?$/;
export function embeddedSource(el, name) {
    try {
        if (
            !el?.isConnected ||
            el.tagName !== 'IFRAME' ||
            el.ownerDocument !== document ||
            !el.contentDocument ||
            !el.id ||
            el.name !== el.id ||
            el.id.length > 512
        )
            return;
        const id = el.id;
        if (!id.startsWith('TH-') || document.querySelectorAll('#' + CSS.escape(id)).length !== 1) return;
        if (!el.hasAttribute('srcdoc') && !el.src.startsWith('blob:')) return;
        const message = messageId.exec(id);
        if (message) return name(id, '메시지 프레임', '#' + message[1]);
        const cut = id.lastIndexOf('--');
        if (id.startsWith('TH-script--') && cut >= 11 && cut + 2 < id.length) {
            return name(id, '스크립트', id.slice(11, cut).trim().slice(0, 60) || '(이름 없음)');
        }
    } catch {
        /* detached or inaccessible */
    }
}
function attribution(e, name) {
    try {
        if (e.entryType === 'longtask') {
            if (e.name !== 'same-origin-descendant' || e.attribution?.length !== 1) return;
            const a = e.attribution[0];
            if (a.containerType !== 'iframe' || !a.containerId) return;
            const el = document.getElementById(a.containerId);
            if (el && (!a.containerName || a.containerName === el.name)) return embeddedSource(el, name);
        } else {
            const el = e.window?.frameElement;
            if (el && el.contentWindow === e.window) return embeddedSource(el, name) || name('기타 iframe');
        }
    } catch {
        /* inconclusive */
    }
}

// Never retain arbitrary function names, paths or script text. Only label known ST work.
function areaOf(item) {
    try {
        const u = new URL(item.sourceURL);
        if (u.origin !== location.origin || u.pathname !== '/script.js') return 0;
        const fn = item.sourceFunctionName;
        if (
            [
                'printMessages',
                'messageFormatting',
                'addOneMessage',
                'updateMessageBlock',
                'showMoreMessages',
                'scrollChatToBottom',
            ].includes(fn)
        )
            return 1;
        if (['getChat', 'getChatResult', 'reloadCurrentChatUnsafe', 'getChatsFromFiles'].includes(fn)) return 2;
        if (fn === 'getCharacters') return 3;
        if (fn === 'saveSettings') return 4;
    } catch {
        /* cannot identify */
    }
    return 0;
}

// A scan's own analysis can appear in the browser's next buffered sample.
const exclusions = [];
export function exclude(start, end) {
    exclusions.push([start, end]);
    if (exclusions.length > 30) exclusions.shift();
}
export function monitor(s) {
    const { r, stops, name } = s;
    const quick = r.mode === 'quick';
    const menus = quick ? [] : trackMenus(s);
    const tasks = [],
        frames = [],
        inputs = [],
        resources = [],
        shifts = [];
    const ok = {},
        opts = { buffered: quick };
    let skipped = 0,
        excluded = 0,
        scriptCount = 0;
    function watch(type, array, read, options = opts) {
        ok[type] = observe(
            stops,
            type,
            (e) => {
                const t = e.startTime,
                    end = t + e.duration;
                if (quick ? t >= s.start : t < s.start) return;
                if (quick && exclusions.some(([a, b]) => end >= a && t <= b)) {
                    excluded++;
                    return;
                }
                if (array.length >= 1500) {
                    skipped++;
                    return;
                }
                const row = read(e);
                if (row) array.push({ t, end, d: e.duration, ...row });
            },
            options,
        );
        if (!ok[type]) r.notes.push(type + ' 미지원 또는 관측 실패');
    }
    watch('longtask', tasks, (e) => ({ who: attribution(e, name) }));
    watch('long-animation-frame', frames, (e) => {
        const scripts = [];
        for (const item of e.scripts || []) {
            if (++scriptCount > 4000) {
                skipped++;
                continue;
            }
            const who = attribution(item, name) || name(owner(item.sourceURL));
            scripts.push({
                who,
                t: item.startTime,
                feature: /^(?:기본 확장|확장) \d+$/.test(who.alias)
                    ? codeHint(item.sourceURL, item.sourceFunctionName)
                    : 0,
                area: who.alias === '본체·공용 코드' ? areaOf(item) : 0,
                d: item.duration,
                forced: item.forcedStyleAndLayoutDuration || 0,
                pause: item.pauseDuration || 0,
                kind:
                    {
                        'event-listener': '이벤트',
                        'user-callback': '콜백',
                        'resolve-promise': 'Promise',
                        'reject-promise': 'Promise',
                        'classic-script': '스크립트',
                        'module-script': '모듈',
                    }[item.invokerType] || '기타',
            });
        }
        return { scripts, block: e.blockingDuration || 0, render: e.renderStart, style: e.styleAndLayoutStart };
    });
    watch('resource', resources, resource);
    watch('layout-shift', shifts, (e) => {
        if (e.hadRecentInput || e.sources?.some((x) => x.node?.parentElement?.closest(selfUI))) return;
        return { score: e.value, chat: e.sources?.some((x) => x.node?.parentElement?.closest('#chat')) };
    });
    if (!quick)
        watch(
            'event',
            inputs,
            (e) => {
                if (!e.interactionId || e.target?.closest?.(selfUI)) return;
                return {
                    id: e.interactionId,
                    wait: e.processingStart - e.startTime,
                    work: e.processingEnd - e.processingStart,
                    after: Math.max(0, e.startTime + e.duration - e.processingEnd),
                    key: e.name.startsWith('key'),
                };
            },
            { durationThreshold: 16 },
        );
    return () => {
        const visible = (list) => list.filter((x) => s.visible(x.t, x.end));
        const ts = visible(tasks),
            fs = visible(frames),
            events = visible(inputs),
            moves = visible(shifts);
        const seconds = (r.duration - r.hidden) / 1000;
        const rate = (n) => (seconds >= 1 ? (n * 10) / seconds : null);
        const blocking = total(fs.map((x) => x.block));
        const times = ts.map((x) => x.d),
            sum = total(times),
            longest = times.length ? Math.max(...times) : undefined;
        if (!quick && ok.longtask) r.metrics.tasks = rate(sum);
        if (!quick && ok['long-animation-frame']) r.metrics.block = rate(blocking);
        const unknown = ts.filter((t) => !t.who).length;
        if (ok.longtask)
            add(
                r,
                '지연',
                '긴 작업',
                ts.length +
                    '건 · 합계 ' +
                    ms(sum) +
                    ' · 최장 ' +
                    ms(longest) +
                    ' · iframe 미귀속 ' +
                    unknown +
                    '건' +
                    (!quick ? ' · 활성 10초당 ' + ms(rate(sum)) : ''),
                '메인 스레드 약 50ms 이상 작업이에요. 긴 프레임·콜백 시간과 합산하지 마세요.',
                0,
                '',
                {
                    tasks: ts.length,
                    total: sum,
                    max: longest,
                },
            );
        if (ok['long-animation-frame']) {
            const prep = total(fs.map((x) => (x.style && x.render ? Math.max(0, x.style - x.render) : 0)));
            const paint = total(fs.map((x) => (x.style ? Math.max(0, x.end - x.style) : 0)));
            add(
                r,
                '지연',
                '긴 프레임',
                fs.length +
                    '개 · 차단 지표 ' +
                    ms(blocking) +
                    ' · 렌더 시작→스타일 시작 ' +
                    ms(prep) +
                    ' · 스타일 시작→프레임 끝 ' +
                    ms(paint) +
                    ' · 스크립트 정보 없음 ' +
                    fs.filter((x) => !x.scripts.length).length +
                    '개',
                '프레임 전체가 멈춘 시간은 아니에요. 후반 구간은 레이아웃 외 작업도 포함하며 GPU 시간은 미측정이에요.',
            );
        }
        if (quick) {
            r.notes.push(
                '브라우저에 남은 일부 이력 · 직전 분석과 겹친 ' +
                    excluded +
                    '건 제외 · 입력·스크롤·스트림은 실시간 전용',
            );
            if (frames.length >= 200 || tasks.length >= 200) r.notes.push('브라우저 이력 한도 도달 가능');
            add(
                r,
                '시작',
                '기록 분포',
                '앱 준비 전 긴 작업 ' +
                    (boot.ready == null ? '미확인' : ts.filter((x) => x.t < boot.ready).length + '건') +
                    ' · 최근 10초 긴 작업 ' +
                    ts.filter((x) => x.t >= s.start - 10000).length +
                    '건 (중복 가능)',
            );
        }
        // Include time spent in long tasks during each generation without
        // adding script or frame time to the same work.
        s.taskTime = (a, b) =>
            !ok.longtask ? null : total(ts.map((x) => Math.max(0, Math.min(b, x.end) - Math.max(a, x.t))));
        const grouped = new Map();
        function group(who, t) {
            const chat = s.chatAt(t);
            const key = who.alias + ' ' + chat;
            if (!grouped.has(key))
                grouped.set(key, {
                    who,
                    chat,
                    tasks: [],
                    scripts: [],
                    frames: new Set(),
                    inputs: new Set(),
                    marks: {},
                });
            return grouped.get(key);
        }
        function nearMark(g, t, d) {
            if (d >= 5 && s.scrollStalls?.some(([a, b]) => t < b && t + d > a)) g.scroll = Math.max(g.scroll || 0, d);
            for (const [i, m] of s.marks.entries()) {
                if (t > m.t || t + d < m.t - 5000) continue;
                const k = 'mark' + (i + 1);
                g.marks[k] = Math.max(g.marks[k] || 0, d);
            }
        }
        for (const x of ts) {
            if (x.who) {
                const g = group(x.who, x.t);
                g.tasks.push(x.d);
                nearMark(g, x.t, x.d);
            }
            s.line(x.t, (x.who?.alias || '미귀속') + ' 긴 작업 ' + ms(x.d), x.end);
        }
        // A click and an extension may share a frame without a causal connection.
        for (const hit of menus) {
            const frame = fs.find((f) => hit.t >= f.t && hit.t <= f.end);
            if (frame) hit.gap = frame.d;
        }
        const ui = new Map();
        for (const hit of menus) {
            if (!ui.has(hit.id) || hit.gap > (ui.get(hit.id).gap || 0)) ui.set(hit.id, hit);
        }
        for (const hit of [...ui.values()].sort((a, b) => (b.gap || 0) - (a.gap || 0)).slice(0, 6)) {
            add(
                r,
                '입력·스크롤',
                '누른 메뉴 · ' + featureTitle(hit.id),
                hit.gap ? '같은 화면 갱신 구간 ' + ms(hit.gap) : '긴 화면 갱신과 겹친 기록 없음',
                '누른 메뉴의 종류만 추정합니다. 해당 기능의 실행 시간을 뜻하지 않습니다.',
                0,
                '',
                { menu: hit.id, menuGap: hit.gap },
            );
        }
        for (const f of fs) {
            const main = f.scripts.reduce((a, b) => (!a || a.d < b.d ? b : a), null);
            s.line(f.t, '긴 프레임 ' + ms(f.d) + (main ? ' · ' + main.who.alias + ' ' + ms(main.d) : ''), f.end);
            for (const x of f.scripts) {
                const g = group(x.who, x.t ?? f.t);
                if (x.kind === '이벤트' || x.kind === 'Promise') {
                    const nearby = menus.filter(
                        (hit) => hit.t >= f.t && hit.t <= f.end && hit.t <= x.t + 4 && x.t - hit.t <= 180,
                    );
                    if (nearby.length === 1) x.menu = nearby[0].id;
                }
                g.scripts.push(x);
                nearMark(g, x.t ?? f.t, x.d);
                g.frames.add(f);
            }
        }
        for (const g of grouped.values()) {
            const ds = g.scripts.map((x) => x.d);
            const max = Math.max(0, ...g.tasks, ...ds);
            const ranked = g.scripts.slice().sort((a, b) => b.d - a.d);
            const leader = ranked[0]?.d === max ? ranked[0] : null;
            const sub = {};
            const seen = new Set([leader?.feature % 100]);
            for (const item of ranked) {
                if (!item.feature || seen.has(item.feature % 100)) continue;
                const n = seen.size;
                sub['part' + n] = item.feature;
                sub['cost' + n] = item.d;
                seen.add(item.feature % 100);
                if (n >= 3) break;
            }
            const per10 = quick ? null : rate(Math.max(total(g.tasks), total(ds)));
            const parts = [];
            if (g.chat) parts.push(g.chat === '대화 확인 전' ? '열린 대화를 확인할 수 없던 때' : g.chat + '에서');
            if (g.tasks.length) parts.push('iframe 긴 작업 ' + g.tasks.length + '회 ' + ms(total(g.tasks)));
            if (ds.length) {
                parts.push(
                    '긴 프레임 ' + g.frames.size + '개 안 코드 ' + ds.length + '건 ' + ms(total(ds)),
                    '강제 레이아웃 ' + ms(total(g.scripts.map((x) => x.forced))),
                    '동기 대기 ' + ms(total(g.scripts.map((x) => x.pause))),
                    [...new Set(g.scripts.map((x) => x.kind))].join('/'),
                );
                for (const f of g.frames) for (const e of events) if (e.t <= f.end && e.end >= f.t) g.inputs.add(e.id);
                if (g.inputs.size) parts.push('입력과 같은 프레임 ' + g.inputs.size + '회');
            }
            parts.push('개별 최장 ' + ms(max));
            if (!quick && seconds >= 1) {
                if (g.tasks.length) parts.push('활성 10초당 작업 ' + ms(rate(total(g.tasks))));
                if (ds.length) parts.push('활성 10초당 코드 ' + ms(rate(total(ds))));
            }
            const hint =
                g.who.alias === '검사기 경유'
                    ? '감싼 다른 확장의 콜백도 여기에 들어와요. 등록 탭을 대조하세요.'
                    : /스크립트 |메시지 프레임/.test(g.who.alias)
                      ? '별도 실행 창에서 확인된 작업입니다. 공용 코드·같은 ID 재생성도 섞일 수 있어요. 이 항목만 바꿔 비교해 보세요.'
                      : '실행 파일 단서예요. 호출을 요청한 다른 코드가 있을 수 있어요. 강제 레이아웃·대기는 코드 시간의 일부예요.';
            add(
                r,
                '지연',
                g.who.alias,
                parts.join(' · '),
                hint,
                max >= 200 || per10 >= 1000 ? 3 : max >= 50 || per10 >= 300 ? 2 : 1,
                g.who.label,
                {
                    max,
                    code: total(ds),
                    task: total(g.tasks),
                    forced: total(g.scripts.map((x) => x.forced)),
                    frames: g.frames.size,
                    calls: ds.length,
                    taskCount: g.tasks.length,
                    inputs: g.inputs.size,
                    beforeChat: g.chat ? Number(g.chat === '대화 확인 전') : null,
                    scroll: g.scroll,
                    area: g.scripts.reduce((a, b) => (a && a.d >= b.d ? a : b), null)?.area,
                    feature: leader?.feature,
                    nearMenu: leader?.menu,
                    ...sub,
                    ...g.marks,
                },
            );
        }
        cap(r, Math.max(0, grouped.size - 40), '지연 후보');
        r.cards = r.cards
            .filter((c) => c.section !== '지연' || !c.level)
            .concat(
                r.cards
                    .filter((c) => c.section === '지연' && c.level)
                    .sort((a, b) => b.level - a.level || b.facts.max - a.facts.max)
                    .slice(0, 40),
            );
        if (ok.event) {
            const interactions = new Map();
            for (const e of events)
                if (!interactions.has(e.id) || interactions.get(e.id).d < e.d) interactions.set(e.id, e);
            const rows = [...interactions.values()];
            if (events.length) r.metrics.input = Math.max(...events.map((x) => x.wait));
            const worst = rows.reduce((a, b) => (!a || b.d > a.d ? b : a), null);
            add(
                r,
                '입력·스크롤',
                '키·터치 반응',
                '느린 상호작용 ' +
                    rows.length +
                    '회 · 최대 입력 대기 ' +
                    ms(r.metrics.input) +
                    (worst
                        ? ' · 최장 ' +
                          (worst.key ? '키' : '포인터 등') +
                          ' 이벤트 ' +
                          ms(worst.d) +
                          ' (대기 ' +
                          ms(worst.wait) +
                          ' / 처리 ' +
                          ms(worst.work) +
                          ' / 표시까지 약 ' +
                          ms(worst.after) +
                          ')'
                        : ''),
                '16ms 이상 보고된 이벤트 중 같은 동작을 묶었어요. 키와 입력값은 수집하지 않아요.',
                worst?.d >= 200 ? 2 : 0,
                '',
                { worst: worst?.d, wait: worst?.wait, work: worst?.work, after: worst?.after },
            );
            if (worst && worst.d >= 80) {
                const hint =
                    worst.wait > Math.max(worst.work, worst.after)
                        ? '처리가 시작되기 전 대기가 가장 길어요. 주변의 긴 작업을 대조하세요.'
                        : worst.work > worst.after
                          ? '이벤트 처리 쪽이 길어요. 같은 프레임에서 실행된 코드와 강제 레이아웃을 보세요.'
                          : '처리 후 표시 대기가 길어요. 채팅 요소와 테마를 바꿔 비교하세요.';
                add(r, '입력·스크롤', '가장 느린 입력', hint, '이벤트 시간은 브라우저가 반올림해 보고해요.', 1);
            }
            for (const e of rows) s.line(e.t, '입력 대기 ' + ms(e.wait), e.end);
        }
        if (ok['layout-shift']) {
            r.metrics.shift = Math.max(0, ...moves.map((x) => x.score));
            add(
                r,
                '화면',
                '예상 밖 화면 이동',
                moves.length +
                    '회 · 채팅 관련 ' +
                    moves.filter((x) => x.chat).length +
                    '회 · 최대 점수 ' +
                    r.metrics.shift.toFixed(3),
                '최근 입력 직후를 제외했어요. 이미지·글꼴·늦게 붙은 상태창으로 위치가 바뀌었는지 보세요. 누적 CLS와 달라요.',
                0,
                '',
                { moves: moves.length, chatMoves: moves.filter((x) => x.chat).length },
            );
        }
        for (const x of resources) s.line(x.t, x.type + ' ' + ms(x.d), x.end);
        traffic(r, resources, ts);
        cap(r, skipped, '성능 표본');
        return resources;
    };
}
