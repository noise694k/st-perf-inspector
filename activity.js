import { ctx, now, ms, add, listen, cap, quantile, Mutation, raf, selfUI, later, clear } from './common.js';
import { messageId } from './performance.js';

export function currentChat() {
    const c = ctx();
    const id = c.getCurrentChatId?.() ?? c.chatId;
    return id == null || id === '' ? null : JSON.stringify([c.groupId, c.groupId == null ? c.characterId : null, id]);
}
function snapshot() {
    const chat = document.getElementById('chat');
    const count = (selector) => document.querySelectorAll(selector).length;
    return [
        chat?.querySelectorAll('.mes').length || 0,
        chat?.getElementsByTagName('*').length || 0,
        count('iframe'),
        count('style'),
        count('#extensions_settings *,#extensions_settings2 *'),
        document.getAnimations?.().filter((a) => a.playState === 'running').length ?? 0,
    ];
}

// MessageFormatter has no removeHook in 1.19.1. The installed hooks retain only
// this switch when inactive. They never call messageFormatting or keep its text.
let installed, sink;
function enableFormatter(s) {
    const f = ctx().messageFormatter;
    if (!f?.stage || !f?.addHook) {
        s.r.notes.push('포맷 단계 API 미지원');
        return;
    }
    if (!installed) {
        installed = 'partial';
        try {
            for (const [i, stage] of [f.stage.BEFORE_REGEX, f.stage.AFTER_REGEX, f.stage.AFTER_MARKDOWN].entries()) {
                if (!stage) throw Error();
                f.addHook(
                    (text, meta) => {
                        try {
                            if (sink) sink(i, meta, text.length);
                        } catch {
                            /* preserve input */
                        }
                        return text;
                    },
                    { stage, order: i === 0 ? Number.MAX_SAFE_INTEGER : Number.MIN_SAFE_INTEGER },
                );
            }
            installed = f;
        } catch {
            /* never add duplicates after partial failure */
        }
    }
    if (installed !== f) {
        s.r.notes.push('포맷 훅 등록 불완전 · 측정 안 함');
        return;
    }
    const buckets = ['1천 자 미만', '1천~5천 자 미만', '5천 자 이상'].map((label) => ({
        label,
        n: 0,
        rx: 0,
        md: 0,
        max: 0,
    }));
    let pair = null,
        rejected = 0,
        count = 0,
        sum = 0;
    const reset = () => {
        pair = null;
    };
    sink = (stage, meta, length) => {
        if (document.hidden || meta.isSystem) return;
        const t = now();
        if (stage === 0) {
            if (pair) {
                rejected++;
                reset();
                return;
            }
            pair = { id: meta.messageId, reasoning: meta.isReasoning, t, length };
            queueMicrotask(reset);
            return;
        }
        if (!pair || pair.id !== meta.messageId || pair.reasoning !== meta.isReasoning) {
            rejected++;
            reset();
            return;
        }
        if (stage === 1 && pair.mid === undefined) {
            pair.mid = t;
            return;
        }
        if (stage === 2 && pair.mid !== undefined) {
            const b = buckets[pair.length < 1000 ? 0 : pair.length < 5000 ? 1 : 2];
            b.n++;
            count++;
            sum += t - pair.t;
            b.rx += pair.mid - pair.t;
            b.md += t - pair.mid;
            b.max = Math.max(b.max, t - pair.t);
            if (t - pair.t >= 16) s.line(pair.t, '표시 가공 ' + ms(t - pair.t), t);
        } else rejected++;
        reset();
    };
    s.stops.push(() => {
        sink = null;
    });
    return () => {
        if (count) s.r.metrics.format = sum / count;
        add(
            s.r,
            '생성',
            '실제 표시 가공',
            '완료 ' + count + '회 · 불일치 단계 ' + rejected + '회 · 평균 ' + ms(s.r.metrics.format),
            '기록 중 전체 표시 호출 기준이에요. 중간 훅과 주변 가공은 포함하고 HTML 정화·DOM 삽입·프롬프트 처리는 제외해요.',
        );
        for (const b of buckets)
            if (b.n)
                add(
                    s.r,
                    '생성',
                    b.label,
                    b.n +
                        '회 · 정규식 단계 ' +
                        ms(b.rx) +
                        ' · 마크다운 구간 ' +
                        ms(b.md) +
                        ' · 합산 평균 ' +
                        ms((b.rx + b.md) / b.n) +
                        ' · 최장 ' +
                        ms(b.max),
                    '',
                    b.max >= 50 ? 2 : 0,
                    '',
                    { formatted: b.n, rx: b.rx, md: b.md, max: b.max },
                );
    };
}

function scroll(s, signal) {
    const stalls = (s.scrollStalls = []);
    const gaps = [],
        idle = [];
    let lastScroll = -Infinity,
        previous = 0,
        id,
        dropped = 0;
    document.addEventListener(
        'scroll',
        (e) => {
            if (!document.hidden && !e.target.closest?.(selfUI)) lastScroll = now();
        },
        { capture: true, passive: true, signal },
    );
    const frame = (t) => {
        if (previous && !document.hidden) {
            const gap = t - previous;
            const list = t - lastScroll < 180 ? gaps : idle;
            if (gap > 0 && list.length < 16000) list.push(gap);
            else dropped++;
            if (gap >= 50 && list === gaps && stalls.length < 256) stalls.push([previous, t]);
            if (gap > 32 && list === gaps) s.line(previous, '스크롤 프레임 간격 ' + ms(gap), t);
        }
        previous = document.hidden ? 0 : t;
        id = raf(frame);
    };
    document.addEventListener(
        'visibilitychange',
        () => {
            previous = 0;
            lastScroll = -Infinity;
        },
        { signal },
    );
    id = raf(frame);
    s.stops.push(() => cancelAnimationFrame(id));
    return () => {
        gaps.sort((a, b) => a - b);
        idle.sort((a, b) => a - b);
        const p = quantile(gaps, 0.95),
            typical = quantile(gaps, 0.5),
            rest = quantile(idle, 0.5),
            worst = gaps.at(-1);
        if (p) {
            s.r.metrics.scroll = p;
            s.r.metrics.scrollMax = worst;
        }
        add(
            s.r,
            '입력·스크롤',
            '스크롤 프레임 간격',
            gaps.length +
                '개 · 중앙 ' +
                ms(typical) +
                ' · p95 ' +
                ms(p) +
                ' · 최악 ' +
                ms(worst) +
                ' · 비스크롤 중앙 ' +
                ms(rest) +
                ' · 20~50ms ' +
                gaps.filter((x) => x >= 20 && x < 50).length +
                '개',
            '스크롤 직후 180ms까지의 rAF 근사치예요. p95보다 긴 간격은 약 5%예요. 표본이 적으면 최악값과 함께 보세요.',
            gaps.length >= 10 && p > 40 ? 1 : 0,
            '',
            {
                gaps: gaps.length,
                typical,
                idle: rest,
                slow: gaps.filter((x) => x >= 50).length,
            },
        );
        cap(s.r, dropped, '프레임 간격');
    };
}

function generation(s, on) {
    const rows = [];
    let run,
        dry = 0,
        skipped = 0;
    const begin = (t) => {
        if (rows.length >= 60) {
            skipped++;
            run = null;
            return;
        }
        run = { t, count: 0, batches: 0, rerenders: 0, gap: 0, status: '종료 미확인' };
        rows.push(run);
    };
    on('GENERATION_STARTED', (_type, _params, isDry) => {
        if (isDry) {
            dry++;
            return;
        }
        begin(now());
        s.line(now(), '생성 시작');
    });
    on('STREAM_TOKEN_RECEIVED', () => {
        if (!run) begin(null);
        if (!run) return;
        if (!run.count++) {
            run.first = now();
            s.line(run.first, '첫 스트림 관측');
        }
        const t = now();
        if (run.last && !document.hidden && run.gap < t - run.last) {
            run.gap = t - run.last;
            run.gapStart = run.last;
        }
        run.last = document.hidden ? null : t;
    });
    on('CHARACTER_MESSAGE_RENDERED', () => {
        if (run) run.render = now();
    });
    const end = (status) => {
        if (!run) return;
        run.end = now();
        run.status = status;
        s.line(run.end, '생성 ' + status);
        run = null;
    };
    on('GENERATION_ENDED', () => end('종료'));
    on('GENERATION_STOPPED', () => end('중단'));
    return {
        hide() {
            if (run) run.last = null;
        },
        batch() {
            if (run) run.batches++;
        },
        iframe() {
            if (run) run.rerenders++;
        },
        finish(resources) {
            add(
                s.r,
                '생성',
                '생성 구간',
                rows.length + '회 · 모의 생성 제외 ' + dry + '회',
                '스트림 이벤트 수는 모델 토큰 수와 달라요. 요청은 완료 기록을 시간으로 연결한 후보예요. 생성 전체 시간에는 서버·통신 대기도 포함돼요.',
                0,
                '',
                { generations: rows.length },
            );
            cap(s.r, skipped + Math.max(0, rows.length - 8), '생성');
            for (const row of rows.slice(-8)) {
                const { t, first, end, count, render } = row;
                const req =
                    t != null &&
                    resources.find((x) => x.type === '생성 요청' && x.t >= t && x.t <= (first ?? end ?? s.end));
                const wait = t != null && first ? first - t : null;
                if (wait != null) s.r.metrics.first = wait;
                const speed =
                    count > 1 && row.last > first ? (((count - 1) * 1000) / (row.last - first)).toFixed(1) : '–';
                if (row.gap && s.visible(row.gapStart, row.gapStart + row.gap)) {
                    const busy = s.taskTime?.(row.gapStart, row.gapStart + row.gap);
                    add(
                        s.r,
                        '생성',
                        '스트림 이벤트 간격',
                        '최장 ' + ms(row.gap) + ' · 그 사이 긴 작업과 겹친 시간 ' + ms(busy),
                        '겹침이 길면 화면 처리와 스크립트부터 확인하세요. 짧아도 네트워크나 모델 때문이라고 단정할 수 없어요.',
                        row.gap >= 500 ? 1 : 0,
                        '',
                        { gap: row.gap, busy },
                    );
                }
                add(
                    s.r,
                    '생성',
                    row.status + (t == null ? ' · 도중 합류' : ''),
                    '시작→요청 ' +
                        ms(req ? req.t - t : null) +
                        ' · 요청→첫 스트림 ' +
                        ms(req && first ? first - req.t : null) +
                        ' · 시작→첫 스트림 ' +
                        ms(wait) +
                        ' · 시작→렌더 ' +
                        ms(t != null && render ? render - t : null) +
                        ' · 전체 ' +
                        ms(t != null && end ? end - t : null) +
                        (count ? ' · 스트림 ' + count + '회 (' + speed + '회/초)' : ' · 스트림 미관측') +
                        ' · 마지막 메시지 변경 묶음 ' +
                        row.batches +
                        ' · iframe 시작 ' +
                        row.rerenders,
                );
            }
        },
    };
}

export function activity(s, options) {
    const { stops, r } = s;
    const { eventSource, eventTypes } = ctx();
    const on = (key, fn) => {
        if (!listen(stops, key, fn, { eventSource, eventTypes })) {
            r.notes.push(key + ' 관측 불가');
            return false;
        }
        return true;
    };
    const ctrl = new AbortController(),
        signal = ctrl.signal;
    stops.push(() => ctrl.abort());
    const finishScroll = scroll(s, signal);
    const finishFormat = options.format && enableFormatter(s);
    const gen = generation(s, on);
    document.addEventListener('visibilitychange', gen.hide, { signal });
    const chats = new Map(),
        switches = [],
        samples = new Map();
    const chatName = () => {
        const id = currentChat();
        if (id == null) return '대화 확인 전';
        if (!chats.has(id))
            chats.set(id, '대화 ' + (chats.size < 26 ? String.fromCharCode(65 + chats.size) : chats.size + 1));
        return chats.get(id);
    };
    const initial = chatName();
    s.chatAt = (t) => switches.findLast((x) => x.t <= t)?.chat || initial;
    let picked,
        change,
        batches = 0,
        quietTimer,
        drops = 0;
    function sample(chat) {
        if (chat === '대화 확인 전' || document.hidden) return;
        if (!samples.has(chat)) samples.set(chat, []);
        samples.get(chat).push(snapshot());
    }
    sample(initial);
    document.addEventListener(
        'click',
        (e) => {
            if (e.target.closest?.('.character_select,.select_chat_block,.recentChat,.group_select')) picked = now();
        },
        { capture: true, signal },
    );
    function quiet() {
        if (!change || change.settled) return;
        clear(quietTimer);
        change.last = now();
        quietTimer = later(() => {
            change.settled = true;
            sample(change.chat);
        }, 350);
    }
    stops.push(() => clear(quietTimer));
    on('CHAT_CHANGED', () => {
        if (switches.length >= 100) {
            drops++;
            return;
        }
        change = { t: now(), chat: chatName(), picked };
        picked = null;
        switches.push(change);
        s.line(change.t, change.chat + ' 전환');
        quiet();
    });
    const chat = document.getElementById('chat');
    if (chat && Mutation) {
        const mo = new Mutation((records) => {
            batches++;
            const last = chat.lastElementChild;
            if (last && records.some((x) => last.contains(x.target) || x.target === chat)) gen.batch();
            if (batches < 4000) quiet();
        });
        mo.observe(chat, { subtree: true, childList: true, characterData: true });
        stops.push(() => mo.disconnect());
    } else r.notes.push('채팅 DOM 감시 미지원');
    const renders = new Map();
    let starts = 0,
        finished = 0,
        outside = 0,
        repeats = 0,
        missing = 0,
        longest = 0;
    function renderKey(id) {
        return chatName() + ' ' + id;
    }
    on('message_iframe_render_started', (id) => {
        if (typeof id !== 'string' || id.length > 512 || !messageId.test(id)) return;
        if (starts >= 600) {
            drops++;
            return;
        }
        const key = renderKey(id);
        if (renders.has(key)) repeats++;
        starts++;
        const el = document.getElementById(id);
        const rect = el?.getBoundingClientRect();
        if (rect && (rect.bottom <= 0 || rect.top >= innerHeight)) outside++;
        renders.set(key, { t: now(), el: el && globalThis.WeakRef ? new WeakRef(el) : null });
        gen.iframe();
        quiet();
    });
    on('message_iframe_render_ended', (id) => {
        if (typeof id !== 'string' || !messageId.test(id)) return;
        const row = renders.get(renderKey(id));
        if (!row || row.done || (row.el && document.getElementById(id) !== row.el.deref())) {
            missing++;
            return;
        }
        row.done = true;
        finished++;
        const d = now() - row.t;
        longest = Math.max(longest, d);
        s.line(row.t, '메시지 iframe 대기 ' + ms(d), row.t + d);
        quiet();
    });
    return (resources) => {
        finishScroll();
        if (finishFormat) finishFormat();
        gen.finish(resources);
        const final = chatName();
        add(
            r,
            '채팅 전환',
            '검사 대상',
            initial + ' → ' + final + ' · 전환 이벤트 ' + switches.length + '회 · 채팅 변경 묶음 ' + batches + '회',
            '화면·모의 정규식은 기록 종료 화면 기준이에요. 대화 기호는 이 보고서 안에서만 유효해요.',
            0,
            '',
            { switches: switches.length, distinct: chats.size, selected: Number(final !== '대화 확인 전') },
        );
        if (switches.length || final === '대화 확인 전' || initial !== final || r.mode === 'boot')
            r.notes.push(
                '종료 화면 기준 · ' +
                    initial +
                    ' → ' +
                    final +
                    (r.mode === 'boot' ? ' · 새로고침 전 대화와 동일 여부 미확인' : ''),
            );
        let prev = s.start;
        const reads = resources.filter((x) => x.type === '대화 읽기').sort((a, b) => b.end - a.end);
        for (const x of switches) {
            const a = reads.find((e) => e.end <= x.t && e.t >= prev);
            prev = x.t;
            const draw = a && x.chat !== '대화 확인 전' ? x.t - a.end : null;
            if (draw != null) r.metrics.chatDraw = Math.max(draw, r.metrics.chatDraw || 0);
            add(
                r,
                '채팅 전환',
                x.chat,
                '선택→요청 ' +
                    ms(a && x.picked && a.t >= x.picked ? a.t - x.picked : null) +
                    ' · 응답 시작까지 ' +
                    ms(a?.response ? a.response - a.t : null) +
                    ' · 수신 ' +
                    ms(a?.response ? a.end - a.response : null) +
                    ' · 수신 끝→전환 이벤트 ' +
                    ms(a ? x.t - a.end : null) +
                    ' · 이후 마지막 변화까지 ' +
                    ms(x.settled ? x.last - x.t : null),
                '시간상 가까운 읽기 요청 후보예요. 전환 이벤트 전에 메시지 출력이 포함돼요. 350ms 조용해지면 이후 변화는 제외해요.',
                0,
                '',
                { draw, read: a ? a.end - a.t : null, settle: x.settled ? x.last - x.t : null },
            );
        }
        for (const [chat, list] of samples) {
            if (list.length < 2) continue;
            const last = list.at(-1);
            const diff = last.map((n, i) => n - list[0][i]);
            const growing =
                list.length >= 3 && last.some((n, i) => n > list.at(-2)[i] && list.at(-2)[i] > list.at(-3)[i]);
            add(
                r,
                '채팅 전환',
                chat + ' 재방문',
                list.length +
                    '회 · 변화량 (메시지 / 채팅 요소 / iframe / style / 설정 요소 / 애니메이션) ' +
                    diff.join(' / '),
                growing
                    ? '세 번 연속 늘어난 항목이 있어요. 같은 조건으로 다시 확인하세요. 메모리 누수 확정은 어려워요.'
                    : '표시한 메시지 수가 달라지면 다른 수치도 달라질 수 있어요.',
                growing ? 1 : 0,
                '',
                { visits: list.length, growing: Number(growing) },
            );
        }
        add(
            r,
            '채팅 전환',
            '메시지 렌더',
            '시작 ' +
                starts +
                ' · 반복 ' +
                repeats +
                ' · 완료 ' +
                finished +
                ' · 최장 ' +
                ms(finished ? longest : null) +
                ' · 완료 미확인 ' +
                (starts - finished) +
                ' · 시작 미확인 ' +
                missing +
                ' · 화면 밖 시작 ' +
                outside,
            '지연 로딩·네트워크 대기가 포함돼요. 같은 ID를 다시 쓴 경우 구분이 제한돼요.',
            0,
            '',
            { starts, finished, repeats, outside, longest },
        );
        renders.clear();
        cap(r, drops, '활동 표본');
    };
}
