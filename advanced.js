import { codeHint } from './features.js';
// Only installed on an explicitly requested startup run. A retained callback gets
// a small cell, never the session, result, or a reference to the original DOM.
import { now, owner, self, add, ms, cleanup } from './common.js';

const watched = new Set(['scroll', 'resize', 'touchmove', 'wheel', 'pointermove', 'mousemove']);
const stackURLs = /(?:blob:)?https?:\/\/[^\s()]+?(?=:\d+:\d+)/g;
function source() {
    let fallback;
    for (const url of (new Error().stack || '').match(stackURLs) || []) {
        const key = owner(url);
        if (key === self) continue;
        if (key.startsWith('third-party/') || (!key.includes(' ') && key !== '미분류'))
            return { key, hint: codeHint(url) };
        fallback ||= key;
    }
    return { key: fallback || '미분류', hint: 0 };
}
function timed(fn, cell, kind, hint = cell.pending) {
    return function (...args) {
        if (!cell.active) return Reflect.apply(fn, this, args);
        const t = now();
        try {
            return Reflect.apply(fn, this, args);
        } finally {
            const d = now() - t;
            cell.ms += d;
            cell.calls[kind]++;
            if (d > cell.max) {
                cell.max = d;
                cell.feature = hint ? 200 + (hint % 100) : 0;
            }
        }
    };
}

// A retained constructor must not close over the report or its DOM alias map.
function attach(options) {
    const cells = new Map(),
        intervals = new Map(),
        restore = [];
    const issues = [];
    let active = true,
        windowStart = now(),
        cost = 0,
        count = 0,
        missed = 0,
        sliceCost = 0,
        samples = 0;
    function sample() {
        if (!active) return;
        const t = now();
        if (t - windowStart >= 250) {
            windowStart = t;
            sliceCost = 0;
            samples = 0;
        }
        if (samples >= 48 || sliceCost >= 3 || cells.size >= 200) {
            missed++;
            return;
        }
        try {
            samples++;
            count++;
            const { key, hint } = source();
            if (!cells.has(key))
                cells.set(key, {
                    active: true,
                    ms: 0,
                    max: 0,
                    wide: 0,
                    attempts: 0,
                    calls: { setTimeout: 0, setInterval: 0, requestAnimationFrame: 0, observer: 0 },
                    registrations: 0,
                });
            const cell = cells.get(key);
            cell.pending = hint;
            return cell;
        } catch {
            missed++;
        } finally {
            const d = now() - t;
            cost += d;
            sliceCost += d;
        }
    }
    function replace(target, key, factory) {
        const original = target[key];
        if (typeof original !== 'function') return;
        const mine = factory(original);
        restore.push(() => {
            try {
                if (target[key] === mine) target[key] = original;
                else issues.push(key);
            } catch {
                issues.push(key);
            }
        });
        target[key] = mine;
    }
    function detach() {
        active = false;
        cleanup(restore);
        for (const c of cells.values()) c.active = false;
        const result = { cells: new Map(cells), intervals: [...intervals.values()], count, cost, missed, issues };
        cells.clear();
        intervals.clear();
        return result;
    }
    try {
        if (options.timers) {
            for (const kind of ['setTimeout', 'setInterval', 'requestAnimationFrame']) {
                replace(
                    window,
                    kind,
                    (original) =>
                        function (...args) {
                            const cell = typeof args[0] === 'function' && sample();
                            if (cell) {
                                cell.registrations++;
                                args[0] = timed(args[0], cell, kind);
                            }
                            const id = Reflect.apply(original, this, args);
                            if (cell && kind === 'setInterval' && intervals.size >= 2000) missed++;
                            if (cell && kind === 'setInterval' && intervals.size < 2000) {
                                const delay = args.length < 2 ? 0 : args[1];
                                intervals.set(id, { cell, delay: Number.isFinite(delay) ? Math.max(0, delay) : null });
                            }
                            return id;
                        },
                );
            }
            for (const kind of ['clearTimeout', 'clearInterval']) {
                replace(
                    window,
                    kind,
                    (original) =>
                        function (...args) {
                            const result = Reflect.apply(original, this, args);
                            if (active && ['string', 'number'].includes(typeof args[0]))
                                intervals.delete(Number(args[0]));
                            return result;
                        },
                );
            }
            replace(
                EventTarget.prototype,
                'addEventListener',
                (original) =>
                    function (...args) {
                        if (active && watched.has(args[0])) {
                            const cell = sample();
                            if (cell) cell.attempts++;
                        }
                        return Reflect.apply(original, this, args);
                    },
            );
        }
        if (options.observers) {
            const metadata = new WeakMap();
            replace(
                window,
                'MutationObserver',
                (Base) =>
                    class TracedObserver extends Base {
                        static [Symbol.hasInstance](obj) {
                            return this === TracedObserver
                                ? obj instanceof Base
                                : Function.prototype[Symbol.hasInstance].call(this, obj);
                        }
                        constructor(...args) {
                            const cell = typeof args[0] === 'function' && sample();
                            if (cell) args[0] = timed(args[0], cell, 'observer');
                            super(...args);
                            if (cell) metadata.set(this, { cell, targets: new WeakSet(), size: 0 });
                        }
                        observe(...args) {
                            const result = super.observe(...args);
                            const meta = active && metadata.get(this);
                            if (meta)
                                try {
                                    const [node, config] = args;
                                    // Avoid invoking an options getter a second time.
                                    const subtree = Object.getOwnPropertyDescriptor(config, 'subtree')?.value;
                                    const wide =
                                        node === document ||
                                        node === document.body ||
                                        node === document.documentElement ||
                                        ['chat', 'sheld', 'top-settings-holder'].includes(node.id);
                                    if (wide && subtree && !meta.targets.has(node)) {
                                        meta.targets.add(node);
                                        if (!meta.size++) meta.cell.wide++;
                                    } else if (meta.targets.has(node) && !subtree) {
                                        meta.targets.delete(node);
                                        if (!--meta.size) meta.cell.wide--;
                                    }
                                } catch {
                                    missed++;
                                }
                            return result;
                        }
                        disconnect() {
                            const result = super.disconnect();
                            const meta = active && metadata.get(this);
                            if (meta?.size) {
                                meta.cell.wide--;
                                meta.size = 0;
                                meta.targets = new WeakSet();
                            }
                            return result;
                        }
                    },
            );
        }
    } catch {
        const { issues } = detach();
        return () => ({ failed: true, issues });
    }
    return detach;
}

export function instrument(stops, r, name, options) {
    const detach = attach(options);
    let snapshot;
    stops.push(() => {
        snapshot = detach();
        if (snapshot.failed) r.notes.push('전역 추적 설치 실패');
        if (snapshot.issues.length)
            r.notes.push('전역 참조 복구 미확인 (추가 변경 보호) ' + snapshot.issues.join(', '));
    });
    return () => {
        if (!snapshot || snapshot.failed) return;
        const { cells, intervals, count, cost, missed } = snapshot;
        for (const [key, c] of cells) {
            const ids = intervals.filter((x) => x.cell === c);
            const delays = ids.map((x) => x.delay).filter(Number.isFinite);
            const { alias, label } = name(key);
            const a = c.calls;
            add(
                r,
                '등록',
                alias,
                '동기 콜백 ' +
                    ms(c.ms) +
                    ' · 최장 ' +
                    ms(c.max) +
                    (options.timers
                        ? ' · 타이머·rAF 등록 ' +
                          c.registrations +
                          ' · 단발 실행 ' +
                          a.setTimeout +
                          ' · 반복 실행 ' +
                          a.setInterval +
                          ' · rAF 실행 ' +
                          a.requestAnimationFrame +
                          ' · 남은 반복 추정 ' +
                          ids.length +
                          (delays.length ? ' (최단 요청 ' + ms(Math.min(...delays)) + ')' : '') +
                          ' · 연속 이벤트 등록 시도 ' +
                          c.attempts +
                          '회'
                        : '') +
                    (options.observers ? ' · DOM 감시 호출 ' + a.observer + ' · 넓은 감시 추정 ' + c.wide : ''),
                '등록자 단서예요. 이벤트 활성 여부·비동기 후속 작업은 미측정이며 긴 프레임과 겹쳐요. 넓은 감시 수와 전체 감시 콜백 비용은 별개예요.',
                c.max >= 50 ? 2 : 0,
                label,
                { callback: c.ms, max: c.max, intervals: ids.length, feature: c.feature },
            );
        }
        add(
            r,
            '검사 비용',
            '등록 추적',
            '스택 ' + count + '회 · ' + ms(cost) + ' · 표본 생략 ' + missed + '회',
            '250ms당 최대 48건 또는 약 3ms. 기록 중 생긴 장기 콜백에 비활성 래퍼가 남을 수 있어요.',
        );
        snapshot = null;
    };
}
