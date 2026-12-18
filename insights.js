import { featureTitle, hintReason } from './features.js';
// The same local interpretation powers the first screen and the short copy.
// Priority controls reading order, not a probability or a share of CPU usage.
export const time = (value) => {
    if (!Number.isFinite(value)) return '확인 불가';
    if (value > 0 && value < 1) return '0.001초 미만';
    return Number((value / 1000).toFixed(value < 100 ? 3 : 2)) + '초';
};
export const count = (n) => n.toLocaleString('ko-KR');
const named = /^(?:기본 확장|확장|스크립트|메시지 프레임) \d+$/;
const screenTest =
    '지금 대화를 그대로 두고 30초 동안 위아래로만 움직여 보세요. 대화를 바꿀 때만 끊기는지 구분할 수 있어요.';
const embeddedTest =
    '상태창을 표시하는 확장에서 ‘렌더링 깊이’ 옵션을 찾아보세요. 0(전체)이나 3 이상이면 원래 값을 적어 두고 2로 줄여 같은 대화를 다시 열어 보세요. 비교 후 원래대로 돌리세요.';
const extTest =
    '작업을 저장하고 확장 관리에서 이 항목만 잠깐 끈 뒤 같은 동작을 반복해 보세요. 다시 켰을 때도 비교하세요.';
const scriptTest =
    '사용 중인 스크립트 목록에서 이 스크립트만 잠시 끄고 같은 동작을 해보세요. 비교가 끝나면 원래대로 돌리세요.';
const themeTest =
    '테마를 직접 꾸몄다면 먼저 저장하세요. 기본 테마로 바꿔 같은 대화에서 스크롤해 보세요. 끝나면 원래 테마로 돌리세요.';
const liveTest =
    '실시간 검사를 시작한 뒤 평소 느렸던 동작 하나만 반복하세요. 끊기는 순간에 ‘방금 버벅였어요’를 눌러 주세요.';
export function label(c) {
    if (c.alias === '본체·공용 코드') return '실리태번의 여러 기능이 함께 쓰는 작업';
    if (c.alias === '미선택' || c.alias === '대화 확인 전') return '어떤 대화가 열렸는지 확인되지 않은 때';
    if (c.alias === '미분류') return '실행한 기능을 확인할 수 없는 작업';
    if (c.alias === '검사기 경유') return '검사기를 거쳐 실행된 작업';
    if (c.alias.startsWith('메시지 프레임 '))
        return c.displayName
            ? '메시지 ' + c.displayName + ' 안의 작은 화면'
            : c.alias.replace('메시지 프레임', '메시지 속 화면');
    if (c.alias.startsWith('스크립트 ') && c.displayName) return '스크립트 · ' + c.displayName;
    return c.displayName || c.alias;
}
const peak = (rows, key) =>
    rows.reduce((a, c) => (Number.isFinite(c.facts[key]) && (!a || c.facts[key] > a.facts[key]) ? c : a), undefined);
const sourceAction = (c) =>
    c.alias.startsWith('메시지 프레임') ? embeddedTest : c.alias.startsWith('스크립트') ? scriptTest : extTest;
function sourceRow(c) {
    const f = c.facts;
    const kind =
        c.section === '등록'
            ? '예약된 작업을 실행할 때'
            : f.beforeChat
              ? '대화가 열리기 전이나 전환 중에'
              : f.beforeChat === 0
                ? '대화가 열린 동안'
                : '이 페이지에서';
    const feature = featureTitle(f.feature);
    const nearby = featureTitle(f.nearMenu);
    const extra = feature
        ? hintReason(f.feature)
        : nearby
          ? '같은 때 누른 메뉴는 ‘' + nearby + '’로 보입니다. 어떤 기능이 이 작업을 실행했는지는 확인되지 않았어요.'
          : /^(?:기본 확장|확장) /.test(c.alias)
            ? '가장 오래 걸린 작업이 어느 기능인지는 확인되지 않았어요.'
            : '';
    const context = f.scroll ? '스크롤이 끊긴 구간과 겹쳤어요.' : f.inputs ? '입력을 처리한 구간과 겹쳤어요.' : '';
    const repeats = f.frames >= 2 ? '화면이 늦게 바뀐 구간 중 ' + f.frames + '곳에서 보였어요.' : '';
    return {
        feature,
        name: label(c) + (feature ? ' · ' + feature + ' 추정' : ''),
        when: kind,
        max: f.max,
        why: [extra, context || repeats].filter(Boolean).join(' ') || '한 번의 실행만으로는 원인을 확정하기 어려워요.',
        test: feature
            ? '같은 대화에서 ‘' +
              feature +
              '’ 동작만 다시 해보세요. 해당 기능을 따로 끌 수 있다면 원래 값을 메모한 뒤 그 기능만 껐다 켜며 비교하세요.'
            : nearby
              ? '같은 화면에서 해당 버튼을 누른 경우와 누르지 않은 경우를 따로 재 보세요.'
              : sourceAction(c),
        alias: c.alias,
    };
}
function explainMarkers(cards, owners) {
    return cards
        .filter((c) => c.alias.startsWith('방금 버벅였어요 '))
        .map((c) => {
            const k = 'mark' + c.alias.split(' ').at(-1);
            const found = peak(owners, k);
            const gap =
                c.facts.scrollDelay >= 50 && Number.isFinite(c.facts.before)
                    ? '누르기 약 ' +
                      time(c.facts.before) +
                      ' 전에 스크롤 화면이 ' +
                      time(c.facts.scrollDelay) +
                      ' 동안 바뀌지 않았어요. '
                    : '';
            const msg =
                gap +
                (c.facts.events === 0
                    ? '누르기 전 5초 안에 기록된 작업이 없어요.'
                    : found
                      ? label(found) + '에서 가장 길게 잡힌 작업은 ' + time(found.facts[k]) + '예요.'
                      : '어떤 기능 때문에 느렸는지는 확인되지 않았어요.');
            const lines = c.detail
                .split('\n')
                .slice(1)
                .map((line) => {
                    const match = line.match(/^([+-])([\d.]+)ms (.*)/);
                    if (!match) return line;
                    const text = match[3]
                        .replace('미선택 전환', '열린 대화를 확인하지 못한 때')
                        .replace('미귀속 긴 작업', '출처를 모르는 긴 작업')
                        .replace('본체·공용 코드', '실리태번 공통 작업');
                    return time(Number(match[2])) + (match[1] === '-' ? ' 전' : ' 후') + '  ' + text;
                });
            return { title: c.alias.replace('방금 버벅였어요', '표시한 순간'), msg, lines };
        });
}
function rules(cards) {
    const summary = cards.find((c) => c.alias.startsWith('격리 모의시험'))?.facts;
    if (!summary) {
        if (cards.some((c) => c.alias === '모의시험' && c.detail.includes('비활성')))
            return {
                title: '글자 바꾸기 규칙(정규식)',
                text: '실리태번의 정규식 확장이 꺼져 있어 규칙을 시험하지 않았어요.',
                details: [],
            };
        return null;
    }
    const rows = cards.filter((c) => c.section === '정규식' && c.facts.skipped != null);
    const skipped = rows.filter((c) => c.facts.skipped);
    const slow = peak(rows, 'score');
    const details = skipped.slice(0, 3).map((c) => {
        const reason =
            {
                '규칙 크기 한도': '검사기가 한 번에 다룰 수 있는 크기를 넘어 건너뛰었어요. 느리다는 뜻은 아니에요.',
                '시간 초과': '시간 안에 끝나지 않아 시험을 멈췄어요. 실제 대화에서도 같은지 확인이 필요해요.',
                '매치·출력 한도': '바뀌는 글자가 너무 많아 시험을 중단했어요.',
                'Worker 생성 차단': '브라우저가 채팅 복사본을 따로 시험하는 기능을 차단했어요.',
                'Worker 실행 실패': '브라우저에서 채팅 복사본 시험을 시작하지 못했어요.',
            }[c.detail] || '시험을 마치지 못해 속도를 판단할 수 없어요.';
        return label(c) + ' — ' + reason;
    });
    const ok = summary.ok || 0;
    return {
        slow,
        title: '글자 바꾸기 규칙(정규식)',
        text:
            '채팅 복사본으로 ' +
            ok +
            '개를 시험했어요.' +
            (summary.failed ? ' 끝내지 못한 규칙은 ' + summary.failed + '개예요.' : '') +
            (summary.remaining ? ' 아직 ' + summary.remaining + '개가 남았어요.' : '') +
            (summary.empty ? ' 적용할 메시지가 없는 규칙은 ' + summary.empty + '개예요.' : '') +
            (ok && slow?.facts.score < 12 ? ' 시험을 마친 규칙에서 큰 지연은 보이지 않았어요.' : ''),
        details,
    };
}

export function diagnose(r) {
    const { cards, metrics: m } = r;
    const by = (alias) => cards.find((c) => c.alias === alias)?.facts || {};
    const suggestions = [];
    function offer(priority, topic, title, reason, action, preset) {
        suggestions.push({ priority, topic, title, reason, action, preset });
    }
    const boot = r.mode === 'boot',
        live = r.mode === 'live',
        quick = r.mode === 'quick';
    const owners = cards.filter(
        (c) => ['지연', '등록'].includes(c.section) && c.facts.max > 0 && c.alias !== '긴 작업',
    );
    const markers = explainMarkers(cards, owners);
    const sources = owners.filter((c) => named.test(c.alias)).sort((a, b) => b.facts.max - a.facts.max);
    const seen = new Set();
    const measured = sources.filter((c) => !seen.has(c.alias) && seen.add(c.alias));
    const rows = measured.map(sourceRow);
    for (const row of rows) {
        const other = new Map();
        for (const c of sources.filter((c) => c.alias === row.alias)) {
            for (let i = 0; i <= 3; i++) {
                const id = i ? c.facts['part' + i] : c.facts.feature;
                const cost = i ? c.facts['cost' + i] : c.facts.max;
                const label = featureTitle(id);
                if (label && cost > 0 && label !== row.feature) other.set(label, Math.max(other.get(label) || 0, cost));
            }
        }
        if (other.size && !row.feature && row.max >= 50)
            row.test =
                '이 확장의 다른 작업도 일부 보였어요. 자주 쓰는 기능 하나만 잠시 끄고 같은 동작을 반복한 뒤 원래 설정으로 되돌리세요.';
        row.other = [...other]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([k, v]) => k + ' 추정 · 최장 ' + time(v));
    }
    const menus = cards
        .filter((c) => c.facts.menu && featureTitle(c.facts.menu))
        .map(
            (c) =>
                featureTitle(c.facts.menu) +
                (c.facts.menuGap
                    ? ' · 같은 순간의 화면 갱신 구간 ' + time(c.facts.menuGap)
                    : ' · 오래 걸린 화면 갱신을 확인하지 못했어요'),
        );
    const common = peak(
        owners.filter((c) => c.alias === '본체·공용 코드'),
        'max',
    );
    const longest = by('긴 작업');
    const frames = by('메시지 렌더');
    const page = by('채팅과 페이지');
    const scroll = by('스크롤 프레임 간격');
    const transition = peak(
        cards.filter((c) => c.section === '채팅 전환'),
        'draw',
    )?.facts;
    const opening = by('페이지 시작부터');
    const input = by('키·터치 반응');
    const rx = rules(cards);
    const settingRows = cards
        .filter((c) => Number.isFinite(c.facts.chars))
        .sort((a, b) => (b.facts.bytes ?? b.facts.chars) - (a.facts.bytes ?? a.facts.chars));
    const settings = settingRows.map((c) => {
        const f = c.facts;
        const bytes = f.bytes;
        const size =
            bytes >= 1048576
                ? (bytes / 1048576).toFixed(2) + ' MB'
                : bytes >= 1024
                  ? (bytes / 1024).toFixed(1) + ' KB'
                  : bytes + ' B';
        const chars = count(f.chars) + '자';
        return {
            name: label(c),
            chars,
            size: bytes != null ? '약 ' + size : chars,
            estimate: bytes != null,
            partial: !!f.partial,
            media: f.media || 0,
        };
    });
    const settingsNote = settings[0]?.estimate
        ? 'settings.json에 들어갈 현재 확장 설정만 살펴봤습니다. 별도 파일과 브라우저 저장소는 제외해요.' +
          (by('설정 표본').incomplete ? ' 검사 한도나 자료 형식 때문에 빠진 부분이 있습니다.' : '')
        : '이전 기록은 확장 설정의 이름과 글자 수만 셌습니다. 용량을 보려면 다시 검사하세요.';
    const slowLoad = peak(
        cards.filter((c) => c.section === '시작'),
        'load',
    );
    const config = by('설정 읽기');
    const startupSpan = opening.span;
    const best = measured[0];
    const info = peak(
        cards.filter((c) => c.section === '시작'),
        'infoMs',
    );
    const openingTimes = cards
        .filter((c) => c.section === '시작' && named.test(c.alias) && (c.facts.infoMs >= 100 || c.facts.load >= 100))
        .sort(
            (a, b) =>
                Math.max(b.facts.load || 0, b.facts.infoMs || 0) - Math.max(a.facts.load || 0, a.facts.infoMs || 0),
        )
        .map((c) => ({ name: label(c), info: c.facts.infoMs, load: c.facts.load }));
    const hasName = (c) => !!c.displayName;
    const maskedAction =
        '이 결과에서는 이름이 가려져 있어요. 같은 동작으로 다시 검사하고 이름이 보이는 결과에서 확인하세요. 번호는 검사마다 바뀌어요.';
    const note = [];
    for (let i = 0; i < rows.length; i++) if (!hasName(measured[i])) rows[i].test = maskedAction;
    const unmeasured = r.notes.some((n) => /성능 기록 측정 실패|longtask 미지원|long-animation-frame 미지원/.test(n));
    const enough = best && best.facts.max >= 100;
    if (best && (enough || best.facts.scroll >= 50 || (best.facts.max >= 50 && best.facts.frames >= 2))) {
        const top = rows[0];
        offer(
            enough && (best.facts.scroll || best.facts.max >= 200 || best.facts.mark1 >= 100) ? 110 : 86,
            '실행 시간',
            hasName(best)
                ? top.feature
                    ? label(best) + '의 ‘' + top.feature + '’ 동작을 비교해 보세요'
                    : top.name + '부터 비교해 보세요'
                : '이름을 가린 항목에 오래 걸린 작업이 있어요',
            top.when + ' 한 번에 ' + time(top.max) + ' 걸린 작업이 있었어요. ' + top.why,
            hasName(best) ? top.test : maskedAction,
        );
    }
    if (boot && m.ready >= 2000) {
        const slowInfo = info?.facts.infoMs >= 500;
        const reason =
            startupSpan >= 1000
                ? '여러 확장의 기본 정보를 요청한 구간은 ' +
                  time(startupSpan) +
                  '예요. 여러 요청이 동시에 진행돼요.' +
                  (slowInfo
                      ? ' 가장 오래 기다린 요청은 ' + label(info) + '의 ' + time(info.facts.infoMs) + '예요.'
                      : ' 이 시간 전체를 어느 한 확장 탓으로 볼 수 없어요.')
                : '페이지를 연 순간부터 실리태번이 준비됐다고 알릴 때까지 쟀어요. 검사 종료까지 걸린 시간과 달라요.';
        const action =
            config.longest >= 800 && !settings.length
                ? '설정을 받는 데도 ' +
                  time(config.longest) +
                  ' 걸렸어요. ‘settings.json에서 큰 확장 설정 찾기’를 켜고 빠른 검사를 해보세요.'
                : '작업을 저장한 뒤 같은 조건에서 시작 검사를 한 번 더 해보세요. ' +
                  (slowInfo
                      ? '같은 요청이 계속 늦는지 아래 목록에서 확인하세요. 연결 상태도 영향을 줘요.'
                      : '두 번 모두 오래 걸리면 사용하지 않는 확장 하나만 잠깐 끄고 준비 시간을 비교하세요.');
        offer(
            108,
            '처음 켤 때',
            '실리태번이 준비되기까지 ' + time(m.ready),
            reason,
            action,
            config.longest >= 800 && !settings.length ? 'settings' : null,
        );
    }
    if (boot && !Number.isFinite(m.ready))
        note.push('실리태번이 준비됐다는 신호를 받지 못했어요. 시작 검사 시간을 늘려 다시 확인하세요.');
    if (!live && info?.facts.infoMs >= 500 && !(boot && m.ready >= 2000 && startupSpan >= 1000))
        offer(
            78,
            '확장 정보 요청',
            label(info) + '의 기본 정보를 기다렸어요',
            '가장 긴 요청에 ' + time(info.facts.infoMs) + ' 걸렸어요. 요청 순서를 기다린 시간과 통신이 포함돼요.',
            '같은 조건에서 시작 검사를 반복해 같은 요청이 매번 늦는지 확인하세요.',
        );
    if (!live && config.longest >= 800) {
        offer(
            99,
            '설정 불러오기',
            '설정을 받는 데 ' + time(config.longest) + ' 걸렸어요',
            '가장 오래 걸린 요청 기준이에요.' +
                (config.body
                    ? ' 설정 관련 응답은 총 약 ' + Number((config.body / 1048576).toFixed(1)) + 'MB예요.'
                    : '') +
                ' 다른 정보도 포함돼 설정 파일의 실제 크기는 알 수 없어요.',
            settings.length
                ? '아래 큰 설정 목록을 보세요. 원본을 백업한 뒤 해당 확장에 기록 보관량을 줄이는 옵션이 있는지 확인하세요.'
                : '‘settings.json에서 큰 확장 설정 찾기’를 켜고 빠른 검사를 하세요. 큰 설정을 찾더라도 파일을 직접 지우지 마세요.',
            settings.length || (boot && m.ready >= 2000) ? null : 'settings',
        );
    }
    if (!live && slowLoad?.facts.load >= 500) {
        offer(
            76,
            '확장을 켤 때',
            label(slowLoad) + ' 파일을 여는 데 ' + time(slowLoad.facts.load),
            '가져와서 실행하는 시간까지 포함해요. 대화 중에도 계속 느리다는 근거는 없어요.',
            hasName(slowLoad)
                ? '처음에만 느리면 시작 검사를 한 번 더 하세요. 매번 이 항목이 오래 걸릴 때만 껐다 켜며 비교하세요.'
                : maskedAction,
        );
    }
    if (m.scrollMax >= 100 || (scroll.gaps >= 10 && m.scroll >= 40)) {
        const factor = scroll.gaps >= 5 && scroll.typical > 0 ? Math.round(m.scrollMax / scroll.typical) : 0;
        const why =
            (factor >= 2 ? '이번에 잰 보통 간격의 약 ' + factor + '배예요. ' : '') +
            (boot ? '대화가 자동으로 움직인 경우도 포함돼요. ' : '');
        const overlap = peak(sources, 'scroll');
        const tail =
            overlap?.facts.scroll >= 50
                ? label(overlap) + '의 ' + time(overlap.facts.scroll) + ' 작업이 끊김과 겹쳤어요.'
                : transition
                  ? '검사 중 대화도 열었으니 대화를 바꾸지 않을 때와 비교해 보세요.'
                  : '화면을 그리는 작업이나 다른 기능이 동시에 실행될 수 있어요.';
        offer(
            live ? 103 : 74,
            '스크롤',
            '스크롤 중 화면이 바뀌기까지 ' + (m.scrollMax ? '최대 ' : '약 ') + time(m.scrollMax ?? m.scroll),
            why + tail,
            overlap?.facts.scroll >= 50
                ? hasName(overlap)
                    ? sourceAction(overlap)
                    : maskedAction
                : transition
                  ? screenTest
                  : themeTest,
        );
    }
    if (transition && (transition.draw >= 250 || transition.read >= 400 || transition.settle >= 450)) {
        const { read, draw, settle } = transition;
        const extra = settle >= 100 ? ' 열린 뒤에도 ' + time(settle) + ' 동안 화면이 바뀌었어요.' : '';
        const why =
            (Number.isFinite(read) ? '대화를 받는 데 ' + time(read) + ', 그 뒤 ' : '받은 뒤 ') +
            '실리태번이 대화를 열었다고 알리기까지 ' +
            time(draw) +
            ' 걸렸어요.' +
            extra;
        offer(
            live ? 101 : 81,
            '대화 열기',
            draw > read ? '대화를 받은 뒤에도 시간이 걸렸어요' : '대화가 열릴 때 기다림이 있어요',
            why,
            frames.repeats >= 2
                ? '같은 대화를 다시 열어 보세요. 아래 메시지 표시 항목에서 반복 횟수가 줄 때 여는 시간도 줄어드는지 비교하세요.'
                : draw >= 250
                  ? '짧은 대화와 이 대화를 번갈아 열어 보세요. 긴 대화만 느리다면 한 번에 표시할 메시지 수를 줄여서 확인하세요.'
                  : '같은 대화를 두 번 열어 보세요. 두 번째에도 오래 걸리면 다른 짧은 대화와 불러오는 시간을 비교하세요.',
        );
    }
    if (frames.repeats >= 2 || frames.longest >= 500) {
        offer(
            89,
            '메시지 속 화면',
            '메시지 속 작은 화면을 ' + (frames.repeats ? '다시 만들었어요' : '불러왔어요'),
            '상태창처럼 메시지 안에 따로 그리는 화면을 ' +
                frames.starts +
                '번 열기 시작했고, 그중 ' +
                frames.repeats +
                '번은 같은 화면이었어요. ' +
                (frames.outside === frames.starts ? '모두 보이는 영역 밖에서 시작했어요. ' : '') +
                '기다린 시간도 섞여 있어 끊김의 원인인지는 비교가 필요해요.',
            embeddedTest,
        );
    }
    if (input.worst >= 100 || m.input >= 50) {
        offer(
            90,
            '누르거나 입력할 때',
            '반응이 늦은 입력이 있어요',
            (input.worst >= 100 ? '누른 뒤 표시될 때까지 최대 ' + time(input.worst) + ' 걸렸어요. ' : '') +
                (input.work > input.wait && input.work > input.after
                    ? '누른 뒤 작업을 처리하는 데 가장 오래 걸렸어요.'
                    : input.after > input.wait
                      ? '처리가 끝난 뒤 화면에 표시되기까지가 길었어요.'
                      : '입력을 처리하기 전에 최대 ' + time(m.input) + ' 기다렸어요.'),
            '같은 버튼을 다시 누르거나 같은 길이로 입력해 보세요. 대화를 열 때만 늦는지, 가만히 둔 뒤에도 늦는지 확인하세요.',
        );
    }
    const gap = peak(cards, 'gap')?.facts;
    if (gap?.gap >= 500)
        offer(
            92,
            '답변이 오는 동안',
            '답변이 이어지기까지 최대 ' + time(gap.gap) + ' 간격이 있었어요',
            Number.isFinite(gap.busy)
                ? '그중 ' +
                      time(gap.busy) +
                      ' 동안 브라우저가 긴 작업을 처리했어요. 통신이나 모델의 대기도 섞일 수 있어요.'
                : '브라우저 작업과 겹쳤는지 확인하지 못했어요.',
            '답변을 받을 때만 끊기면 ‘답변을 화면에 띄우는 시간 재기’를 켜고 같은 길이의 답변에서 다시 확인하세요.',
            'format',
        );
    if (m.first >= 1500)
        offer(
            79,
            '첫 답변',
            '답변이 시작되기까지 ' + time(m.first) + ' 걸렸어요',
            '마지막으로 확인된 첫 응답 기준이에요. 전송 준비와 서버 대기가 모두 들어가요.',
            '짧은 대화에서 같은 모델로 비교해 보세요. 첫 글자만 늦고 이후 매끄러우면 화면 효과부터 바꿀 필요는 없어요.',
        );
    const formatter = peak(
        cards.filter((c) => c.facts.formatted),
        'max',
    );
    if (formatter && (formatter.facts.max >= 40 || m.format >= 16)) {
        const f = formatter.facts;
        offer(
            94,
            '메시지를 표시할 때',
            '글과 서식을 처리할 때 시간이 걸렸어요',
            formatter.alias +
                ' 메시지에서 한 번에 최대 ' +
                time(f.max) +
                ' 걸렸어요. 이 길이에서는 ' +
                (f.rx > f.md ? '글자 바꾸기 규칙' : '서식 변환') +
                ' 쪽 합계가 더 컸어요.',
            f.rx > f.md
                ? '규칙별 속도를 켜고 다시 검사하세요. 표시용 규칙 하나만 잠시 끄고 비교하세요.'
                : '표와 코드 블록이 적은 대화에서도 같은 길이의 답변이 느린지 확인하세요.',
        );
    }
    const formatRows = cards.filter((c) => c.facts.formatted);
    let format;
    if (formatRows.length) {
        const sum = (k) => formatRows.reduce((total, c) => total + c.facts[k], 0);
        const n = sum('formatted');
        format =
            '메시지를 표시할 때 ' +
            n +
            '번 쟀어요. 한 번에 평균 ' +
            time(m.format) +
            ' 걸렸어요. 이 중 글자 바꾸기는 평균 ' +
            time(sum('rx') / n) +
            ', 표와 글씨를 꾸미는 데는 평균 ' +
            time(sum('md') / n) +
            ' 걸렸어요.';
    } else if (cards.some((c) => c.alias === '실제 표시 가공'))
        format =
            '검사 중 시간을 잴 수 있는 메시지가 없었어요. 실시간 검사를 누른 뒤 다른 대화를 열거나 새 답변을 받아 보세요.';
    if (rx?.slow?.facts.score >= 12)
        offer(
            80,
            '글자 바꾸기 규칙',
            label(rx.slow) + ' 규칙을 확인하세요',
            '복사본에서 글 한 건을 처리할 때 최대 ' +
                time(rx.slow.facts.score) +
                ' 걸렸어요. 실제 대화에서는 다를 수 있어요.',
            !hasName(rx.slow)
                ? maskedAction
                : '이 규칙의 원래 상태를 기록하세요. 표시용 규칙이라면 잠시 끈 뒤 같은 대화를 다시 열어 보고 원래대로 돌리세요.',
        );
    const heavy = cards.find((c) => c.facts.heavy > 0);
    const pictures = by('미디어·배경');
    const effect = cards.find((c) => c.facts.area >= 30 && /블러|그림자/.test(c.detail));
    if (page.nodes >= 8000 || page.messages >= 100)
        offer(
            70,
            '채팅 화면',
            '한 번에 표시한 메시지가 복잡해요',
            '현재 ' +
                page.messages +
                '개 메시지를 구성하는 화면 항목이 ' +
                count(page.nodes) +
                '개예요. 숨은 설정창은 뺐어요.',
            '사용자 설정에서 한 번에 불러올 메시지 수를 절반 정도로 줄이고 같은 대화를 다시 여세요. 저장된 메시지는 그대로예요.',
        );
    if (m.shift >= 0.1 && by('예상 밖 화면 이동').chatMoves)
        offer(
            68,
            '화면 위치',
            '채팅 내용의 위치가 바뀌었어요',
            '입력 직후를 제외하고도 메시지 주변이 밀렸어요. 이미지나 상태창이 늦게 나타날 때 이런 일이 생겨요.',
            '같은 대화에서 이미지와 상태창이 다 뜰 때까지 기다린 뒤 스크롤해 보세요. 그때 괜찮다면 처음 열 때의 표시 과정을 비교하세요.',
        );
    if (effect || heavy || pictures.large || pictures.playing)
        offer(
            58,
            '화면 구성',
            '화면 효과나 미디어도 비교해 보세요',
            (effect
                ? '큰 영역에 흐림이나 그림자 효과가 있어요.'
                : heavy
                  ? '움직일 때 크기나 효과가 바뀌는 항목이 있어요.'
                  : '큰 이미지나 재생 중인 영상이 있어요.') + ' 이것만으로 느리다고 판정할 수는 없어요.',
            effect || heavy ? themeTest : '영상 재생을 잠시 멈추거나 배경을 작은 이미지로 바꾼 뒤 다시 스크롤하세요.',
        );
    if ((settingRows[0]?.facts.bytes ?? settingRows[0]?.facts.chars) >= 100000)
        offer(
            65,
            '확장 설정',
            '용량이 큰 확장 설정이 있어요',
            settings[0].name +
                ' 항목은 ' +
                settings[0].size +
                (settings[0].partial ? '까지 확인했고 더 있을 수 있어요.' : '로 추정됩니다.') +
                (settings[0].media ? ' 이미지·소리·영상으로 보이는 긴 문자열이 들어 있습니다.' : '') +
                ' 용량만으로 지연 원인을 확정할 수는 없습니다.',
            hasName(settingRows[0])
                ? '직접 지우지 말고 이 확장의 기록 보관량 설정을 확인하세요. 줄여 볼 때는 먼저 백업하세요.'
                : maskedAction,
        );
    const save = cards.find(
        (c) =>
            ['설정 저장', '대화 저장'].includes(c.alias) &&
            c.facts.requests >= 5 &&
            r.duration > 0 &&
            c.facts.requests * 2000 >= r.duration,
    );
    if (!quick && save)
        offer(
            71,
            '저장',
            save.alias + ' 요청이 자주 끝났어요',
            '검사 중 ' + save.facts.requests + '회 확인했어요. 누가 저장을 요청했는지는 알 수 없어요.',
            '30초 동안 아무것도 하지 않고 다시 재 보세요. 그래도 반복되면 자동 저장이나 기록 기능을 한 가지씩 비교하세요.',
        );
    if (cards.some((c) => c.facts.growing))
        offer(
            66,
            '대화를 여러 번 열 때',
            '다시 열 때마다 늘어난 항목이 있어요',
            '세 번 연속 증가한 항목이 있지만 화면에 표시한 양이 바뀌어도 늘 수 있어요.',
            '같은 메시지 수를 유지하고 두 대화를 번갈아 다시 열어 보세요. 시간이 갈수록 느려질 때만 관련 확장을 하나씩 비교하세요.',
        );
    const commonText = common ? explainCommon(common) : '';
    if (common?.facts.max >= 50 || longest.max >= 50) {
        const shared = common?.facts.max >= 50;
        const action = live && by('검사 대상').switches ? screenTest : liveTest;
        if (!shared || !suggestions.length) {
            offer(
                64,
                '화면이 바쁠 때',
                shared ? '여러 기능이 함께 쓰는 작업이 오래 걸렸어요' : '한 작업이 오래 걸렸어요',
                shared
                    ? commonText
                    : '브라우저가 한 작업에 최대 ' + time(longest.max) + ' 썼어요. 맡은 기능은 확인되지 않았어요.',
                action,
            );
            if (shared) suggestions.at(-1).common = true;
        }
    }
    if (r.mode === 'rules' && !suggestions.length)
        offer(
            0,
            '글자 바꾸기 규칙',
            '남은 규칙만 따로 확인했습니다',
            rx?.text || '시험할 수 있는 규칙을 확인하지 못했어요.',
            '처음 검사한 규칙과 화면 분석은 원래 검사 결과에서 확인하세요.',
        );
    if (!suggestions.length)
        offer(
            0,
            '이번 기록',
            unmeasured ? '확인하지 못한 구간이 있어요' : '이번에는 원인을 좁힐 단서가 적어요',
            quick
                ? '지금 보이는 화면과 남아 있는 기록만 살펴봤어요.'
                : '짧은 작업이 쌓이거나 기록을 시작하기 전에 끊기면 놓칠 수 있어요.',
            liveTest,
        );
    suggestions.sort((a, b) => b.priority - a.priority);
    if (!r.version || r.version === '0.2.0')
        note.push('이전 기록에는 확장과 규칙 이름이 남아 있지 않아요. 번호는 검사마다 달라져요.');
    else if (r.named === false) note.push('이름이 가려진 결과예요. 번호는 검사마다 달라져요.');
    for (const text of r.notes)
        if (text.startsWith('시작 파일이 확인된') || text.includes(' 측정 실패 · ')) note.push(text);
    if (r.hidden > 1000) note.push('이 탭을 가린 동안에는 화면 끊김과 입력 지연을 빼고 계산했어요.');
    if (quick) note.push('처음 켰을 때와 이전 작업도 섞인 기록이에요. 지금 느린 동작은 실시간 검사에서 확인하세요.');
    if (boot && by('검사 대상').selected === 0)
        note.push('검사 끝에 열린 대화를 확인하지 못했어요. 원하는 대화를 열고 실시간 검사를 해보세요.');
    if (!boot && by('검사 대상').switches > 0)
        note.push('검사 중 대화가 바뀌었어요. 화면과 규칙은 마지막에 열린 대화를 기준으로 살펴봤어요.');
    if (r.notes.some((n) => /포맷 단계 API 미지원|포맷 훅 등록 불완전/.test(n)))
        note.push('이 버전에서는 글과 서식을 처리한 시간을 따로 확인할 수 없어요.');
    if (r.notes.some((n) => /확장 설정 접근 불가|설정 측정 실패/.test(n)))
        note.push('확장에 쌓인 설정은 확인할 수 없었어요.');
    if (r.notes.some((n) => /정규식 측정 실패|규칙 허용 여부 미확인/.test(n)))
        note.push('글자 바꾸기 규칙을 시험할 수 없었어요.');
    if (unmeasured) note.push('이 브라우저에서는 긴 작업 일부를 확인할 수 없어 빠진 원인이 있을 수 있어요.');
    if (r.notes.some((t) => t.includes('분석 중 대화 전환')))
        note.push('결과를 정리할 때 대화가 바뀌어 화면과 규칙 검사를 뺐어요.');
    const warning = r.notes.some((t) => /복구 미확인|전역 추적 설치 실패/.test(t))
        ? '추가 추적을 정상적으로 끝냈는지 확인하지 못했어요. 작업을 저장한 뒤 일반 새로고침을 해주세요.'
        : '';
    return {
        suggestions,
        rows,
        menus,
        openingTimes,
        format,
        commonText,
        settings,
        settingsNote,
        rx,
        markers,
        note,
        warning,
        verdict: !rows.length
            ? '이름까지 확인된 확장이나 스크립트 작업이 없어요.'
            : !enough
              ? '지금 기록으로는 특정 확장을 끄라고 권할 근거가 약해요.'
              : '시간이 길었던 작업부터 한 가지씩 비교하세요. 함께 실행된 다른 기능의 영향도 있어요.',
    };
}

function explainCommon(c) {
    const f = c.facts;
    const feature =
        ['공통 작업을 하는', '메시지를 표시하는', '대화를 불러오는', '캐릭터 목록을 불러오는', '설정을 저장하는'][
            f.area
        ] || '공통 작업을 하는';
    const where = f.beforeChat ? '대화를 열기 전이나 바꾸는 중에 ' : '';
    return (
        where +
        '실리태번에서 ' +
        feature +
        ' 데 한 번에 최대 ' +
        time(f.max) +
        ' 걸렸어요.' +
        (f.forced >= 50 ? ' 화면의 위치와 크기를 다시 계산한 시간도 포함돼요.' : '') +
        ' 여러 확장이 함께 쓰는 기능이라 어떤 확장이 요청했는지는 알 수 없어요.'
    );
}
