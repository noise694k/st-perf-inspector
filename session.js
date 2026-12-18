import {
    add,
    now,
    ctx,
    failureHint,
    listen,
    cleanup,
    aliases,
    report,
    later,
    clear,
    sleep,
    ms,
    bounded,
} from './common.js';
import { monitor, exclude } from './performance.js';
import { activity, currentChat } from './activity.js';
import { instrument } from './advanced.js';
import { screen } from './screen.js';
import { settings } from './settings.js';
import { regex } from './regex.js';

const key = 'stPerfInspector.boot.v2';
const durations = [30, 60, 120];
export function readPlan() {
    try {
        const raw = sessionStorage.getItem(key);
        sessionStorage.removeItem(key);
        if (!raw || performance.getEntriesByType('navigation')[0]?.type !== 'reload') return;
        const p = JSON.parse(raw);
        if (
            !Number.isFinite(p?.issued) ||
            p.issued > Date.now() ||
            Date.now() - p.issued > 30000 ||
            !durations.includes(p.sec)
        )
            return;
        return Object.fromEntries(
            ['sec', 'regex', 'edit', 'settings', 'timers', 'observers', 'format'].map((k) => [
                k,
                k === 'sec' ? p.sec : p[k] === true,
            ]),
        );
    } catch {
        /* blocked storage */
    }
}
function checkRestart(st) {
    const stream = ctx().streamingProcessor;
    if (typeof st.isGenerating !== 'function' || typeof st.isChatSaving !== 'boolean')
        return '생성·저장 상태를 확인할 수 없어 실시간 검사를 권합니다.';
    if (st.isGenerating() || (stream && !stream.isFinished && !stream.isStopped))
        return '생성 또는 스트리밍 중에는 재시작할 수 없어요.';
    if (st.isChatSaving) return '채팅 저장이 끝난 뒤 다시 시도하세요.';
    if (
        document.querySelector('#send_textarea')?.value ||
        document.querySelector('#file_form input[type=file]')?.files?.length
    )
        return '입력창 초안이나 첨부가 남아 있어요. 먼저 따로 보관하세요.';
    if (document.querySelector('#curEditTextarea,.edit_textarea,.reasoning_edit_textarea,dialog[open]'))
        return '편집이나 대화상자를 마친 뒤 다시 시도하세요.';
    if (document.hidden) return '탭이 보일 때 시도하세요.';
}
export async function restart(options, done, signal, waiting) {
    const st = await bounded(import('../../../../script.js'));
    signal.throwIfAborted();
    const reason = checkRestart(st);
    if (reason) return done(reason);
    if (
        !confirm(
            '이 탭을 새로고침합니다. 저장 대기 중인 변경과 확장별 초안은 확인할 수 없고 사라질 수 있어요. 현재 대화가 다시 열리지 않을 수 있어요. 모든 작업을 저장했나요?',
        )
    )
        return done('재시작 취소');
    waiting();
    const started = now();
    await sleep(2500);
    signal.throwIfAborted();
    if (now() - started > 5000) return done('기기 응답이 늦어 새로고침을 취소했어요.');
    const guard = checkRestart(st);
    if (guard) return done(guard);
    // Serialize only at pagehide. Cancelling beforeunload or opening another
    // tab while the confirmation is pending cannot leave an armed token.
    const plan = JSON.stringify({ ...options, issued: Date.now() });
    sessionStorage.setItem(key, '');
    sessionStorage.removeItem(key);
    const arm = (ev) => {
        if (!ev.persisted)
            try {
                sessionStorage.setItem(key, plan);
            } catch {
                /* no automatic run */
            }
    };
    window.addEventListener('pagehide', arm, { once: true });
    const timer = later(() => {
        window.removeEventListener('pagehide', arm);
        done('재시작 취소 또는 지연 · 예약을 해제했어요.');
    }, 1200);
    try {
        location.reload();
    } catch {
        clear(timer);
        window.removeEventListener('pagehide', arm);
        done('새로고침 불가');
    }
}

export function begin(mode, options, finish) {
    const r = report(mode),
        rulesOnly = mode === 'rules',
        quick = mode === 'quick' || rulesOnly;
    const stops = [],
        hidden = [],
        lines = [],
        marks = [];
    const start = now();
    let hiddenAt = document.hidden ? start : null,
        stopped = false;
    const s = {
        r,
        start,
        stops,
        name: aliases(),
        chatAt: () => '',
        visible: (a, b) => quick || !hidden.some(([x, y]) => a < y && b > x),
        line(t, text, end = t) {
            if (!quick && lines.length < 8000) lines.push({ t, end, text });
        },
        mark(time) {
            const t = now();
            marks.push({ t: Number.isFinite(time) && time >= start && time <= t ? time : t, click: t });
            if (marks.length > 5) marks.shift();
            return marks.length;
        },
    };
    let perf, live, advanced;
    s.stop = () => {
        if (stopped) return;
        stopped = true;
        s.end = now();
        if (hiddenAt !== null) hidden.push([hiddenAt, s.end]);
        r.duration = s.end - start;
        r.hidden = Math.min(
            r.duration,
            hidden.reduce((n, [a, b]) => n + b - a, 0),
        );
        cleanup(stops);
    };
    try {
        if (!quick) {
            const visibility = () => {
                const t = now();
                if (document.hidden && hiddenAt === null) hiddenAt = t;
                if (!document.hidden && hiddenAt !== null) {
                    hidden.push([hiddenAt, t]);
                    hiddenAt = null;
                }
            };
            document.addEventListener('visibilitychange', visibility);
            stops.push(() => document.removeEventListener('visibilitychange', visibility));
            live = activity(s, options);
            if (!options.format) r.notes.push('실제 표시 가공 측정 꺼짐');
            if (!options.timers && !options.observers) r.notes.push('등록 주체 추적 꺼짐 · 이전 등록은 소급 불가');
        }
        if (!rulesOnly) perf = monitor(s);
        const timer = later(finish, quick ? 140 : options.sec * 1000);
        stops.push(() => clear(timer));
        if (mode === 'boot' && (options.timers || options.observers)) advanced = instrument(stops, r, s.name, options);
    } catch (err) {
        s.stop();
        throw err;
    }
    s.analyze = async (signal, loading) => {
        s.stop();
        const before = now();
        const target = currentChat();
        let changed = false;
        const remove = [];
        listen(remove, 'CHAT_CHANGED', () => {
            changed = true;
        });
        const moved = () => changed || target !== currentChat();
        async function part(label, fn) {
            signal.throwIfAborted();
            try {
                return await fn();
            } catch (error) {
                signal.throwIfAborted();
                r.notes.push(label + ' 측정 실패 · ' + failureHint(error));
            }
        }
        try {
            if (rulesOnly) {
                if (target !== options.target) throw Error();
                await part('정규식', () => regex(r, options, signal));
                if (moved()) throw Error();
                return r;
            }
            s.marks = marks;
            const resources = await part('성능 기록', perf);
            if (live) await part('실시간', () => live(resources || []));
            if (advanced) await part('등록', advanced);
            if (hidden.length)
                r.notes.push(
                    '숨김 ' + hidden.length + '회 · 긴 작업·프레임·입력은 숨김과 겹치면 제외. 통신·생성·등록은 포함',
                );
            if (lines.length >= 8000) r.notes.push('시간순 기록 8천 건 제한');
            for (const [i, m] of marks.entries()) {
                const recent = lines
                    .filter((x) => x.end >= m.t - 5000 && x.t <= m.click + 1000)
                    .sort((a, b) => a.t - b.t);
                const past = recent.filter((x) => x.t <= m.t);
                const gap = past
                    .filter((x) => x.text.startsWith('스크롤 프레임 간격 '))
                    .reduce((a, x) => (!a || x.end - x.t > a.end - a.t ? x : a), null);
                add(
                    r,
                    '지연',
                    '방금 버벅였어요 ' + (i + 1),
                    '시작 후 ' +
                        ms(m.t - start) +
                        ' · 버튼 처리까지 ' +
                        ms(m.click - m.t) +
                        '\n' +
                        (recent
                            .slice(-14)
                            .map((x) => (x.t >= m.t ? '+' : '') + ms(x.t - m.t) + ' ' + x.text)
                            .join('\n') || '주변 기록 없음'),
                    '버튼 시각 기준 직전 5초부터 처리 후 최대 1초까지 ' +
                        recent.length +
                        '건 중 최근 14건. 시간 중복에 주의하세요.',
                    1,
                    '',
                    {
                        at: m.t - start,
                        delay: m.click - m.t,
                        events: past.length,
                        before: gap ? m.t - gap.t : null,
                        scrollDelay: gap ? gap.end - gap.t : null,
                    },
                );
            }
            if (mode !== 'live') await part('시작', () => loading(r, s.name));
            await sleep(0);
            if (!moved()) await part('화면', () => screen(r, s.name, signal));
            if (options.settings) await part('설정', () => settings(r, s.name, signal));
            if (!moved()) await part('정규식', () => regex(r, options, signal));
            if (moved()) {
                r.notes.push('분석 중 대화 전환 · 종료 화면 및 규칙 결과 제외');
                r.cards = r.cards.filter((c) => !['화면', '정규식'].includes(c.section));
                delete r.metrics.chat;
                delete r.metrics.frames;
                delete r.next;
            }
            r.notes.push('50ms 미만 개별 작업·다른 출처·사라진 iframe·기기 발열 및 서버 내부는 확인이 제한돼요.');
            add(r, '검사 비용', '결과 분석', ms(now() - before) + ' (Worker·화면 양보 포함, 표시·저장 제외)');
            r.cards.sort((a, b) => b.level - a.level);
            return r;
        } finally {
            cleanup(remove);
            exclude(quick ? start : before, now());
        }
    };
    return s;
}
