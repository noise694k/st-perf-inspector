// Estimate each member of extension_settings using ST's UTF-8 four-space JSON layout.
// Read data descriptors only. Never stringify an extension object or call its serializer.
import { add, ctx, ms, now, sleep } from './common.js';

const known = new Map([['regex', '정규식 (글자 바꾸기 규칙)']]);
const chunkSize = 16384;
const ascii = /^[ -!#-\x5b\x5d-~]*$/;

function* stringCost(text, row, budget) {
    row.chars += text.length;
    row.bytes += 2; // quotes
    for (let start = 0; start < text.length;) {
        if (budget.chars <= 0) {
            row.partial = true;
            return;
        }
        let end = Math.min(text.length, start + chunkSize);
        const last = text.charCodeAt(end - 1);
        if (end < text.length && last >= 0xd800 && last <= 0xdbff) end++;
        const part = text.slice(start, end);
        budget.chars -= part.length;
        if (ascii.test(part)) row.bytes += part.length;
        else
            for (let i = 0; i < part.length; i++) {
                const c = part.charCodeAt(i);
                if (c === 34 || c === 92) row.bytes += 2;
                else if (c < 32) row.bytes += c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 2 : 6;
                else if (c < 128) row.bytes++;
                else if (c < 2048) row.bytes += 2;
                else if (c >= 0xd800 && c <= 0xdfff) {
                    const lo = part.charCodeAt(i + 1);
                    if (c < 0xdc00 && lo >= 0xdc00 && lo <= 0xdfff) {
                        i++;
                        row.bytes += 4;
                    } else row.bytes += 6;
                } else row.bytes += 3;
            }
        start = end;
        if (text.length >= chunkSize) yield;
    }
}
function* member(object, key, depth, row, path, budget, array = false) {
    budget.visits++;
    if (budget.visits % 64 === 0) yield;
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor || !('value' in descriptor) || (!array && !descriptor.enumerable)) {
        row.partial = true;
        budget.skipped++;
        return;
    }
    const v = descriptor.value;
    const kind = typeof v;
    if (['undefined', 'function', 'symbol'].includes(kind)) {
        if (array) row.bytes += 1 + 4 * depth + 4; // array skips are serialized as null
        return;
    }
    // Newline + indentation + optional key and colon. The outer comma is excluded.
    row.bytes += 1 + 4 * depth;
    if (!array) {
        yield* stringCost(key, row, budget);
        row.bytes += 2;
    }
    if (kind === 'string') {
        row.max = Math.max(row.max, v.length);
        if (v.length > 1024 && /^data:(image|audio|video)\//i.test(v.slice(0, 14))) row.media += v.length;
        yield* stringCost(v, row, budget);
    } else if (kind === 'number') row.bytes += Number.isFinite(v) ? String(v).length : 4;
    else if (kind === 'boolean') row.bytes += v ? 4 : 5;
    else if (v === null) row.bytes += 4;
    else {
        const list = Array.isArray(v);
        const proto = Object.getPrototypeOf(v);
        if (
            kind !== 'object' ||
            depth > 11 ||
            path.has(v) ||
            (!list && proto !== null && proto !== Object.prototype) ||
            Object.hasOwn(v, 'toJSON')
        ) {
            row.partial = true;
            budget.skipped++;
            return;
        }
        path.add(v);
        row.bytes += 2;
        const length = list ? Object.getOwnPropertyDescriptor(v, 'length').value : 0;
        if (list) row.array = Math.max(row.array, length);
        let n = 0,
            inspected = 0;
        // Avoid allocating a list of every property or dereferencing inherited values.
        for (const k in v) {
            if (inspected++ >= 2500 || budget.visits >= 30000 || budget.chars <= 0) {
                row.partial = true;
                budget.skipped++;
                break;
            }
            if (list && (!/^(0|[1-9]\d*)$/.test(k) || Number(k) >= length)) continue;
            const before = row.bytes;
            yield* member(v, k, depth + 1, row, path, budget, list);
            if (row.bytes > before && n++) row.bytes++;
        }
        if (n) row.bytes += 1 + 4 * depth;
        if (list && n !== length) row.partial = true;
        path.delete(v);
    }
}
export async function settings(r, name, signal) {
    const { extensionSettings: data, getExtensionManifest } = ctx();
    if (!data) {
        r.notes.push('확장 설정 접근 불가');
        return;
    }
    const rows = [],
        budget = { visits: 0, skipped: 0, chars: 12000000 };
    const start = now();
    let slice = start,
        spent = 0,
        limited = false;
    // Round-robin, so a deep branch doesn't starve unrelated top-level keys.
    const pending = [];
    for (const key in data) {
        if (rows.length >= 250) {
            limited = true;
            break;
        }
        const row = { key, chars: 0, max: 0, array: 0, bytes: 0, media: 0, partial: false };
        rows.push(row);
        pending.push({ row, iterator: member(data, key, 2, row, new WeakSet([data]), budget) });
    }
    while (pending.length) {
        signal.throwIfAborted();
        if (budget.visits >= 30000 || budget.chars <= 0 || spent > 80 || now() - start > 400) {
            limited = true;
            for (const job of pending) job.row.partial = true;
            break;
        }
        const job = pending.shift();
        try {
            if (!job.iterator.next().done) pending.push(job);
        } catch {
            job.row.partial = true;
            budget.skipped++;
        }
        if (now() - slice > 5) {
            spent += now() - slice;
            await sleep(0);
            slice = now();
        }
    }
    const incomplete = limited || rows.some((x) => x.partial);
    const top = rows
        .filter((row) => row.bytes > 0)
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 12);
    for (const row of top) {
        let display = known.get(row.key);
        try {
            if (!display && /^[a-z0-9_-]{1,80}$/i.test(row.key))
                display = getExtensionManifest?.(row.key)?.display_name;
        } catch {
            /* keep the internal name local */
        }
        const { alias, label } = name('setting:' + row.key, '설정 항목', display || row.key);
        add(
            r,
            '저장·통신',
            alias,
            'settings.json 예상 ' +
                row.bytes +
                '바이트' +
                (row.partial ? ' (일부만 확인)' : '') +
                ' · 이름·문자열 ' +
                row.chars +
                '자 · 최장 문자열 ' +
                row.max +
                '자 · 최대 목록 ' +
                row.array +
                '개',
            '현재 확장 설정을 저장할 때의 추정치입니다. 별도 파일과 브라우저 저장소는 제외합니다.',
            row.bytes >= 100000 ? 1 : 0,
            label,
            {
                chars: row.chars,
                bytes: row.bytes,
                array: row.array,
                partial: Number(row.partial),
                media: row.media,
                publicName: Number(typeof display === 'string' && !!display.trim()),
            },
        );
    }
    add(
        r,
        '검사 비용',
        '설정 표본',
        ms(now() - start) +
            ' · 확인 ' +
            budget.visits +
            '개 · 건너뛴 부분 ' +
            budget.skipped +
            '곳 · 상위 ' +
            top.length +
            ' / ' +
            rows.length +
            '개' +
            (limited ? ' · 한도 도달' : ''),
        '',
        0,
        '',
        { incomplete: Number(incomplete) },
    );
}
