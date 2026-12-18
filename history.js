import { metricNames, modes, sections, version, bounded, later, clear } from './common.js';
import { diagnose, label, time } from './insights.js';
import { readLegacy } from './legacy.js';

const number = (value, max = 1e12) => Number.isFinite(value) && value >= 0 && value <= max;
const string = (value, limit = 500) => (typeof value === 'string' ? value.slice(0, limit) : '');
// Group keys, transient source references and extension settings never leave the collector.
// Names are kept separately and are projected out BEFORE generating any narrative.
export function canName(c) {
    return (
        !!c.displayName &&
        (/^(기본 확장|확장|스크립트|메시지 프레임|전역 규칙|캐릭터 규칙|프리셋 규칙) \d+/.test(c.alias) ||
            (/^설정 항목 \d+$/.test(c.alias) && c.facts?.publicName === 1))
    );
}
export function portable(r, names = false) {
    if (
        !r ||
        typeof r.mode !== 'string' ||
        !Object.hasOwn(modes, r.mode) ||
        !number(r.at, 8.64e15) ||
        !number(r.duration) ||
        !number(r.hidden, r.duration) ||
        !Array.isArray(r.cards) ||
        !Array.isArray(r.notes)
    )
        return null;
    const metrics = {};
    for (const k of Object.keys(metricNames)) if (number(r.metrics?.[k])) metrics[k] = r.metrics[k];
    const cards = [];
    for (const c of r.cards.slice(0, 300)) {
        if (!sections.includes(c?.section) || !Number.isInteger(c.level) || !number(c.level, 3)) continue;
        const facts = Object.fromEntries(
            Object.entries(c.facts || {})
                .slice(0, 32)
                .filter(([k, v]) => /^[a-z][a-zA-Z0-9]{0,28}$/.test(k) && number(v)),
        );
        const card = {
            section: c.section,
            alias:
                c.section === '채팅 전환' && string(c.alias).endsWith(' 메시지 렌더')
                    ? '메시지 렌더'
                    : string(c.alias, 100),
            detail: string(c.detail, 1200),
            hint: string(c.hint),
            level: c.level,
            facts,
        };
        // Never export raw DOM identifiers or arbitrary key names from settings.
        if (names && canName(c))
            card.displayName = string(c.displayName, 80)
                .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
                .trim();
        cards.push(card);
    }
    const notes = r.notes.slice(0, 70).map((n) => string(n));
    if (r.cards.length > 300) notes.push('세부 기록은 300개까지만 남겼어요.');
    const row = {
        version: [version, '0.4.1', '0.4.0', '0.3.0'].includes(r.version) ? r.version : '0.2.0',
        mode: r.mode,
        at: r.at,
        duration: r.duration,
        hidden: r.hidden,
        cards,
        notes,
        metrics,
        named: !!names,
    };
    if (row.mode === 'rules' && number(r.originAt, 8.64e15) && r.originAt < row.at) row.originAt = r.originAt;
    return row.version === '0.2.0' ? readLegacy(row) : row;
}
export function title(r) {
    const date = new Date(r.at).toLocaleString('ko-KR', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
    return (
        modes[r.mode] +
        ' 검사 · ' +
        date +
        (r.mode === 'quick' ? '' : ' · ' + Number((r.duration / 1000).toFixed(1)) + '초') +
        (r.hidden >= 100 ? ' (다른 화면 ' + time(r.hidden) + ')' : '')
    );
}
export function copyText(r, names = false, full = false) {
    const a = portable(r, names);
    const g = diagnose(a);
    const lines = [
        '실리 검사기 ' + a.version + ' · ' + title(a),
        names ? '확장·스크립트·규칙 이름 포함' : '확장·스크립트·규칙 이름 숨김',
        g.warning,
    ];
    for (const [i, x] of g.suggestions.slice(0, 3).entries()) {
        lines.push('\n' + (i + 1) + '. ' + x.title, x.reason, '해볼 일 → ' + x.action);
    }
    if (g.markers.length) lines.push('\n끊겼다고 표시한 순간', ...g.markers.map((x) => x.title + ' · ' + x.msg));
    if (a.mode !== 'rules')
        lines.push(
            '\n확장과 스크립트',
            g.verdict,
            ...g.rows
                .slice(0, 5)
                .flatMap((x) => [
                    x.name + ' · ' + x.when + ' 한 번에 최대 ' + time(x.max) + ' · ' + x.why,
                    ...x.other.map((line) => '  ↳ ' + line),
                ]),
        );
    if (g.menus.length) lines.push('\n누른 메뉴 추정 (기능 실행 시간과 다를 수 있습니다)', ...g.menus);
    if (g.commonText && !lines.includes(g.commonText)) lines.push(g.commonText);
    if (a.mode === 'boot' && g.openingTimes.length)
        lines.push(
            '\n열 때 가장 오래 기다린 파일 (실행 시간과 구분해 보세요)',
            ...g.openingTimes
                .slice(0, 3)
                .map((x) =>
                    [
                        x.name,
                        x.info >= 100 ? '기본 정보 ' + time(x.info) : '',
                        x.load >= 100 ? '실행·꾸밈 파일 ' + time(x.load) : '',
                    ]
                        .filter(Boolean)
                        .join(' · '),
                ),
        );
    if (g.format) lines.push('\n답변을 표시할 때', g.format);
    if (g.settings.length)
        lines.push(
            '\nsettings.json 안의 확장 설정',
            g.settingsNote,
            ...g.settings
                .slice(0, 5)
                .map(
                    (x) =>
                        x.name +
                        ' · ' +
                        x.size +
                        (x.estimate ? ' · ' + x.chars : '') +
                        (x.partial ? ' · 일부만 확인' : ''),
                ),
        );
    if (g.rx) lines.push('\n' + g.rx.title, g.rx.text, ...g.rx.details);
    if (g.note.length) lines.push('\n참고', ...g.note);
    if (full) {
        lines.push('\n세부 측정값', ...a.notes);
        for (const c of a.cards)
            lines.push(
                '[' +
                    c.section +
                    '] ' +
                    (c.displayName ? label(c) + ' (' + c.alias + ')' : label(c)) +
                    ' — ' +
                    c.detail,
            );
    }
    return lines.filter(Boolean).join('\n');
}
export function compare(base, r) {
    const mixed =
        base.mode !== r.mode ||
        base.mode === 'quick' ||
        r.metrics.chat !== base.metrics.chat ||
        Math.abs(base.duration - base.hidden - (r.duration - r.hidden)) > 3000;
    const rows = [];
    for (const [k, label] of Object.entries(metricNames)) {
        const a = base.metrics[k],
            b = r.metrics[k];
        if (!number(a) || !number(b)) continue;
        const timed = !['chat', 'frames', 'shift'].includes(k);
        const format = timed ? time : (x) => String(Number(x.toFixed(3)));
        const diff = Number((b - a).toFixed(3));
        const text =
            diff === 0
                ? '같아요'
                : format(Math.abs(diff)) +
                  (timed ? (diff > 0 ? ' 더 걸렸어요' : ' 줄었어요') : diff > 0 ? ' 늘었어요' : ' 줄었어요');
        rows.push({ label, a: format(a), b: format(b), text });
    }
    return {
        rows,
        notice: !rows.length
            ? '두 검사에서 함께 잰 항목이 없어요. 같은 종류로 다시 검사하세요.'
            : mixed
              ? '검사 종류나 조건이 다르거나 이전 기록이 섞였어요. 같은 대화에서 같은 동작으로 다시 확인하세요.'
              : '기준 → 현재 순서예요. 시간이 줄었다면 원래 조건으로 한 번 더 확인해 보세요.',
    };
}
async function account() {
    const user = await bounded(import('../../../user.js'));
    if (user.accountsEnabled !== false && !user.currentUser?.handle) throw Error();
    const handle = user.getCurrentUserHandle();
    if (!handle) throw Error();
    const bytes = new TextEncoder().encode(location.pathname + '\n' + handle);
    if (!globalThis.crypto?.subtle) {
        const { sha256 } = await bounded(import('../../../../lib.js'));
        const key = sha256(bytes);
        if (!/^[a-f0-9]{64}$/.test(key)) throw Error();
        return key;
    }
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('');
}
// One transaction for read / trim / write. Late opens after timeout never write.
export async function history(action, report, names = false) {
    const key = await account();
    return new Promise((resolve, reject) => {
        let db,
            tx,
            closed = false,
            rows = [];
        const timer = later(() => end(false), 2500);
        function end(success, error) {
            if (closed) return;
            closed = true;
            clear(timer);
            if (!success)
                try {
                    tx?.abort();
                } catch {
                    /* already aborted */
                }
            db?.close();
            if (success) resolve(rows);
            else reject(error || new Error('storage unavailable'));
        }
        const req = indexedDB.open('st-perf-inspector-v2', 1);
        req.onblocked = () => end(false);
        req.onerror = () => end(false, req.error);
        req.onupgradeneeded = () => req.result.createObjectStore('history');
        req.onsuccess = () => {
            db = req.result;
            if (closed) {
                db.close();
                return;
            }
            try {
                tx = db.transaction('history', action === 'load' ? 'readonly' : 'readwrite');
                tx.oncomplete = () => end(true);
                tx.onerror = tx.onabort = (e) => end(false, e.target.error);
                const store = tx.objectStore('history');
                if (action === 'clear') {
                    store.delete(key);
                    return;
                }
                const read = store.get(key);
                read.onsuccess = () => {
                    try {
                        if (Array.isArray(read.result))
                            rows = read.result
                                .slice(0, 5)
                                .map((row) => portable(row, row?.named === true))
                                .filter(Boolean);
                        if (action === 'save') {
                            rows = [portable(report, names), ...rows.filter((x) => x.at !== report.at)].slice(0, 5);
                            store.put(rows, key);
                        }
                    } catch {
                        end(false);
                    }
                };
            } catch {
                end(false);
            }
        };
    });
}
