// v0.2 saved prose, not numeric evidence. Only recognize known fields from
// those snapshots. Do not guess missing names or merge IDs across scans.
export function readLegacy(r) {
    for (const c of r.cards) {
        const text = c.detail;
        const n = (pattern) => {
            const match = text.match(pattern);
            if (match && Number.isFinite(Number(match[1]))) return Number(match[1]);
        };
        const f = {};
        if (c.section === '지연' && text.includes('개별 최장')) {
            f.max = n(/개별 최장 ([\d.]+)ms/);
            f.code = n(/안 코드 \d+건 ([\d.]+)ms/);
            f.task = n(/iframe 긴 작업 \d+회 ([\d.]+)ms/);
            f.frames = n(/긴 프레임 (\d+)개/);
            f.forced = n(/강제 레이아웃 ([\d.]+)ms/);
            if (/^(미선택|대화 [A-Z])/.test(text)) f.beforeChat = Number(text.startsWith('미선택'));
        } else if (c.alias.startsWith('방금 버벅였어요 ')) {
            for (const match of text.matchAll(/^-([\d.]+)ms 스크롤 프레임 간격 ([\d.]+)ms/gm)) {
                if (Number(match[2]) > (f.scrollDelay || 0)) {
                    f.before = Number(match[1]);
                    f.scrollDelay = Number(match[2]);
                }
            }
        } else if (c.alias === '긴 작업') {
            f.max = n(/최장 ([\d.]+)ms/);
            f.tasks = n(/^(\d+)건/);
        } else if (c.alias === '스크롤 프레임 간격') {
            f.gaps = n(/^(\d+)개/);
            f.typical = n(/중앙 ([\d.]+)ms/);
            r.metrics.scrollMax = n(/최악 ([\d.]+)ms/);
        } else if (c.alias === '페이지 시작부터') {
            f.span = n(/병렬 구간 ([\d.]+)ms/);
        } else if (c.section === '시작') {
            f.load = n(/JS 로드 ([\d.]+)ms/);
        } else if (c.section === '저장·통신') {
            f.longest = n(/최장 ([\d.]+)ms/);
            f.body = n(/응답 본문 ([\d.]+)KB/) * 1024;
            f.chars = n(/문자열 약 (\d+)자/);
            if (c.alias === '설정 읽기') r.metrics.config = f.longest;
            if (c.alias === '대화 읽기') r.metrics.chatRead = f.longest;
        } else if (c.alias === '검사 대상') {
            f.switches = n(/전환 이벤트 (\d+)회/);
            if (text.includes('→ 미선택')) f.selected = 0;
        } else if (c.alias === '메시지 렌더') {
            f.starts = n(/시작 (\d+)/);
            f.repeats = n(/반복 (\d+)/);
            f.outside = n(/화면 밖 시작 (\d+)/);
            f.longest = n(/최장 ([\d.]+)ms/);
        } else if (c.section === '채팅 전환' && c.alias.startsWith('대화 ')) {
            f.draw = n(/수신 끝→전환 이벤트 ([\d.]+)ms/);
            f.settle = n(/마지막 변화까지 ([\d.]+)ms/);
            const a = n(/응답 시작까지 ([\d.]+)ms/),
                b = n(/수신 ([\d.]+)ms/);
            f.read = a + b;
            if (Number.isFinite(f.draw)) r.metrics.chatDraw = Math.max(r.metrics.chatDraw || 0, f.draw);
        } else if (c.alias === '예상 밖 화면 이동') f.chatMoves = n(/채팅 관련 (\d+)회/);
        else if (c.alias === '채팅과 페이지') f.messages = n(/표시 목록 (\d+)개/);
        else if (c.alias.startsWith('격리 모의시험')) {
            f.ok = n(/완료 (\d+)/);
            f.failed = n(/실패 (\d+)/);
            f.available = n(/활성 (\d+)/);
        } else if (c.section === '정규식') {
            f.score = n(/단일 최악 ([\d.]+)ms/);
            f.skipped = Number(!Number.isFinite(f.score));
        }
        c.facts = Object.fromEntries(Object.entries(f).filter(([, v]) => Number.isFinite(v)));
    }
    return r;
}
