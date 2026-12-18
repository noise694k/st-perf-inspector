import { ctx, add, now, ms, bounded, later, clear, cap } from './common.js';

function sample(chat) {
    const rows = [];
    let chars = 0,
        depth = 0,
        omitted = 0;
    for (const m of chat.slice(-40).reverse()) {
        if (!m || m.is_system) continue;
        for (const [text, pos] of [
            [m.mes, m.is_user ? 1 : m.extra?.type === 'narrator' ? 3 : 2],
            [m.extra?.reasoning, 6],
        ]) {
            if (typeof text !== 'string' || !text || pos === 3) continue;
            if (chars + text.length > 500000 || text.length > 120000) {
                omitted++;
                continue;
            }
            chars += text.length;
            rows.push({ text, pos, depth, index: rows.length });
        }
        depth++;
    }
    return { rows, chars, omitted };
}
function runner(rows, signal) {
    let worker,
        sent = 0;
    function stop() {
        worker?.terminate();
        worker = null;
    }
    return {
        stop,
        sent: () => sent,
        run(data, timeout) {
            signal.throwIfAborted();
            if (!worker) {
                try {
                    worker = new Worker(new URL('./regex-worker.js', import.meta.url));
                } catch {
                    return { error: 'create' };
                }
                try {
                    worker.postMessage({ texts: rows.map((x) => x.text) });
                    sent++;
                } catch {
                    stop();
                    return { error: 'send' };
                }
            }
            return new Promise((resolve) => {
                const timer = later(() => finish({ error: 'timeout' }), timeout);
                const abort = () => finish({ error: 'cancel' });
                function finish(result) {
                    clear(timer);
                    signal.removeEventListener('abort', abort);
                    if (result.error) stop();
                    resolve(result);
                }
                signal.addEventListener('abort', abort, { once: true });
                worker.onmessage = (e) => finish(e.data);
                worker.onerror = worker.onmessageerror = () => finish({ error: 'worker' });
                try {
                    worker.postMessage(data);
                } catch {
                    finish({ error: 'send' });
                }
            });
        },
    };
}
const failures = {
    create: 'Worker 생성 차단',
    send: '전송 실패',
    worker: 'Worker 실행 실패',
    timeout: '시간 초과',
    invalid: '유효하지 않은 패턴 또는 규칙',
    limit: '매치·출력 한도',
    size: '규칙 크기 한도',
};
export async function regex(r, options, signal) {
    const start = now();
    if (ctx().extensionSettings?.disabledExtensions?.includes('regex')) {
        add(r, '정규식', '모의시험', '확장 비활성 · 시험 0개');
        return;
    }
    if (!options.regex) {
        r.notes.push('정규식 모의시험 선택 안 함');
        return;
    }
    const eng = await bounded(import('../../regex/engine.js'));
    signal.throwIfAborted();
    if (!eng.SCRIPT_TYPES || !eng.getScriptsByType) {
        r.notes.push('규칙 허용 여부 미확인 · 시험 안 함');
        return;
    }
    const scripts = [];
    let omitted = 0;
    for (const [key, scope] of [
        ['GLOBAL', '전역'],
        ['PRESET', '프리셋'],
        ['SCOPED', '캐릭터'],
    ]) {
        if (eng.SCRIPT_TYPES[key] === undefined) {
            r.notes.push(scope + ' 규칙 API 없음');
            continue;
        }
        const all = eng.getScriptsByType(eng.SCRIPT_TYPES[key], { allowedOnly: true });
        for (const s of all.slice(0, 1000)) {
            if (s && !s.disabled && typeof s.findRegex === 'string' && s.findRegex) scripts.push({ s, scope });
        }
        omitted += Math.max(0, all.length - 1000);
    }
    cap(r, omitted, '규칙 탐색');
    const { rows, chars, omitted: long } = sample(ctx().chat || []);
    const worker = runner(rows, signal);
    let i = options.offset || 0,
        ok = 0,
        failed = 0,
        empty = 0,
        streak = 0,
        unsupported = 0;
    const results = [];
    const isEdit = options.edit;
    try {
        for (; i < scripts.length && i < (options.offset || 0) + 200 && now() - start < 5000; i++) {
            const { s, scope } = scripts[i];
            if (
                !Array.isArray(s.placement) ||
                !s.placement.some((n) => [1, 2, 6].includes(n)) ||
                (isEdit && !s.runOnEdit)
            ) {
                unsupported++;
                continue;
            }
            const indices = rows
                .filter(
                    (x) =>
                        s.placement.includes(x.pos) &&
                        !(s.minDepth != null && s.minDepth >= -1 && x.depth < s.minDepth) &&
                        !(s.maxDepth != null && s.maxDepth >= 0 && x.depth > s.maxDepth),
                )
                .map((x) => x.index);
            if (!indices.length) {
                empty++;
                continue;
            }
            const data = { indices, pattern: s.findRegex, replace: s.replaceString || '', trim: s.trimStrings || [] };
            const invalid =
                data.pattern.length > 8192 ||
                typeof data.replace !== 'string' ||
                data.replace.length > 16000 ||
                !Array.isArray(data.trim) ||
                data.trim.length > 32 ||
                data.trim.some((t) => typeof t !== 'string' || t.length > 1024);
            const result = invalid
                ? { error: 'size' }
                : await worker.run(data, Math.min(500, Math.max(1, 5000 - (now() - start))));
            signal.throwIfAborted();
            const kind = [s.markdownOnly ? '표시' : '', s.promptOnly ? '전송' : ''].filter(Boolean).join('·') || '원본';
            const title = scope + ' 규칙 ' + (i + 1) + ' (' + kind + (s.runOnEdit ? ' · 편집' : '') + ')';
            const display = s.scriptName;
            if (result.error) {
                failed++;
                results.push({ title, display, detail: failures[result.error], score: Infinity, error: result.error });
                streak = result.error === 'timeout' ? streak + 1 : 0;
                if (streak >= 2 || ['create', 'send', 'worker'].includes(result.error)) {
                    i++;
                    break;
                }
                continue;
            }
            streak = 0;
            ok++;
            const { first: a, repeat: b } = result;
            const score = Math.max(a.worst, b.worst, b.duration / indices.length);
            results.push({
                title,
                display,
                score,
                detail:
                    indices.length +
                    '건 ' +
                    a.input +
                    '자 · 매치 ' +
                    a.matches +
                    '회 · 첫 합계 ' +
                    ms(a.duration) +
                    ' / 반복 ' +
                    ms(b.duration) +
                    ' · 단일 최악 ' +
                    ms(Math.max(a.worst, b.worst)),
            });
        }
    } finally {
        worker.stop();
    }
    const remaining = Math.max(0, scripts.length - i);
    if (remaining) r.next = i;
    add(
        r,
        '정규식',
        '격리 모의시험' + (isEdit ? ' · 편집 조건' : ''),
        '허용·활성 ' +
            scripts.length +
            '개 · 완료 ' +
            ok +
            ' / 실패 ' +
            failed +
            ' / 표본 없음 ' +
            empty +
            ' / 조건 외 ' +
            unsupported +
            ' / 남음 ' +
            remaining +
            ' · 입력 ' +
            chars +
            '자 중 1만 자 이상 ' +
            rows.filter((x) => x.text.length >= 10000).length +
            '건 · 크기 제외 ' +
            long +
            '건',
        '본문·추론 복사본에 규칙별 독립 적용. 매크로·앞선 치환·슬래시 명령·월드 인포 미재현. 실제 표시는 실시간 포맷 옵션으로 비교하세요.',
        0,
        '',
        {
            ok,
            failed,
            empty,
            unsupported,
            remaining,
            long,
            available: scripts.length,
            largest: Math.max(0, ...results.map((x) => (x.error ? 0 : x.score))),
        },
    );
    if (failed || remaining || long)
        r.notes.push('정규식 일부 미측정 · 실패 ' + failed + ' / 남음 ' + remaining + ' / 큰 표본 제외 ' + long);
    for (const x of results.sort((a, b) => b.score - a.score).slice(0, 40))
        add(
            r,
            '정규식',
            x.title,
            x.detail,
            '실제 채팅 지연과 다를 수 있어요. 이 규칙만 끄고 같은 동작을 비교하세요.',
            !x.error && x.score >= 12 ? 1 : 0,
            x.display,
            { score: x.score, skipped: Number(!!x.error) },
        );
    cap(r, results.length - 40, '규칙 카드');
    add(
        r,
        '검사 비용',
        'Worker',
        '경과 ' + ms(now() - start) + ' · 표본 전달 ' + worker.sent() + '회 / ' + worker.sent() * chars + '자',
    );
}
