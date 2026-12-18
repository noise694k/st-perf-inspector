import { sections, modes, version } from './common.js';
import { diagnose, label, time } from './insights.js';
import { compare, title } from './history.js';

export function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
}
export function button(text, act, cls = 'pi-btn') {
    const el = node('button', cls, text);
    el.type = 'button';
    if (typeof act === 'function') el.addEventListener('click', act);
    else el.dataset.act = act;
    return el;
}
const paths = {
    moon: 'M20.9 13.4A9 9 0 0 1 10.6 3.1 9.1 9.1 0 1 0 20.9 13.4Z',
    sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    pulse: 'M2 12h5l3-8 4 16 3-8h5',
    play: 'M5 5a1.5 1.5 0 0 1 2-1l13 7a1.2 1.2 0 0 1 0 2L7 20a1.5 1.5 0 0 1-2-1Z',
    quick: 'M13 2 4 14h7l-1 8 10-13h-8Z',
    boot: 'M4 10a8 8 0 1 1 1.3 7 M4 4v6h6',
    right: 'M9 5l7 7-7 7',
    back: 'M20 12H4m7-7-7 7 7 7',
    close: 'M6 6l12 12M18 6 6 18',
    history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
    settings: 'M3 7h5m4 0h9M3 17h9m4 0h5M8 4h4v6H8zM12 14h4v6h-4z',
    copy: 'M9 8h11v13H9zM15 5V3H4v13h2',
    save: 'M5 3h14v18l-7-5-7 5Z',
    next: 'M5 12h14m-6-6 6 6-6 6',
};
function icon(key) {
    const el = node('span', 'pi-symbol');
    el.innerHTML =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
        paths[key] +
        '"/></svg>';
    return el;
}
function symButton(key, title, act, cls = 'pi-icon') {
    const el = button('', act, cls);
    el.setAttribute('aria-label', title);
    el.append(icon(key));
    return el;
}
export function setTheme(root, dark) {
    root.classList.toggle('pi-dark', dark);
    const toggle = root.querySelector('[data-act="theme"]');
    toggle.title = dark ? '라이트 모드로 변경' : '다크 모드로 변경';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.replaceChildren(icon(dark ? 'sun' : 'moon'));
}
export const help = {
    regex: [
        '어떤 글자 규칙이 느릴까요?',
        '정규식은 특정 문장을 찾아 바꾸거나 꾸미는 규칙이에요. 예를 들면 답변 끝의 정보를 상태창으로 바꿀 때 써요.',
        '최근 메시지와 추론 내용의 복사본에 규칙을 하나씩 적용해 봐요. 이 기기에서만 시험하고 원문은 바꾸지 않아요. 여러 규칙을 함께 쓸 때와는 차이가 있습니다.',
    ],
    edit: [
        '글을 고칠 때만 느린가요?',
        '메시지를 수정한 뒤 저장할 때도 작동하도록 설정된 규칙만 골라요. 새 답변이나 대화 열기가 느리다면 이 항목은 꺼 두세요.',
    ],
    settings: [
        'settings.json의 어떤 부분을 재나요?',
        '실리태번이 설정을 저장할 때 한 파일에 함께 넣는 확장별 항목(extension_settings)을 계산합니다. 지금 열린 탭의 값을 사용하므로 아직 저장하지 않은 변경도 들어갈 수 있어요.',
        '한글·기호와 들여쓰기를 고려해 예상 용량을 계산해요. 실제 파일을 열거나 저장하지 않습니다. IndexedDB, 로컬 저장소, 확장 자체 파일과 채팅은 제외합니다.',
        '설정 이름으로 확장을 추정하므로 실제 주인과 다를 수 있어요. 큰 항목을 발견해도 바로 지우지 마세요. 설정값은 결과에 담지 않습니다.',
    ],
    format: [
        '메시지를 보여 줄 때 무엇이 오래 걸릴까요?',
        '대화를 열거나 답변을 받을 때 글자를 바꾸는 작업과 글을 표·굵은 글씨 등으로 꾸미는 작업을 따로 재요.',
        '실리태번이 제공하는 기능을 써요. 검사 후에는 시간을 재지 않고 입력을 그대로 통과시켜요. 남은 기능은 새로고침하면 사라지며 설정 파일에 저장되지 않아요.',
    ],
    timers: [
        '반복해서 실행되는 작업 찾기',
        '아무것도 안 해도 주기적으로 끊길 때 써요. 일정 시간마다 돌아오는 작업과 스크롤에 반응하는 기능을 누가 예약했는지 살펴봐요. 작업을 자주 예약한다고 해서 항상 느려지지는 않습니다.',
        '검사 중 이 탭의 공용 기능을 잠시 감싸요. 다른 확장과 충돌할 수 있고 검사 자체가 느려질 수 있어요.',
    ],
    observers: [
        '화면 변화를 지켜보는 확장 찾기',
        '답변이 한 글자씩 늘 때마다 느려진다면, 화면이 바뀔 때마다 따라 움직이는 확장을 조사해요. 일부만 확인할 수 있어요.',
        '검사 중 이 탭의 공용 기능을 잠시 감싸요. 다른 확장과 충돌할 수 있어요. 보통은 꺼 두세요.',
    ],
    common: [
        '왜 확장 이름을 모를까요?',
        '대화를 그리거나 화면을 정리하는 일은 실리태번과 여러 확장이 함께 써요. 브라우저는 실제로 일한 곳만 알려줄 때가 있어요. 처음 시킨 곳까지 알 수 없어요.',
        '예전 결과의 ‘본체·공용 코드’가 여기에 해당해요. ‘미선택’은 대화를 열기 전이나 바꾸는 중처럼 어떤 대화가 열렸는지 확인할 수 없던 때예요.',
    ],
    menus: [
        '어떤 메뉴를 눌렀나요?',
        '실시간·시작 검사 중 버튼 종류를 알 수 있을 때만 보여 줍니다. 같은 순간에 화면을 그리거나 다른 기능이 실행되면 함께 잡힙니다.',
        '확장 이름 옆의 기능은 실행 파일이나 함수에서 추정합니다. 한 파일에서 여러 기능이 동작하면 확장 이름까지만 확인할 수 있어요.',
    ],
    sources: [
        '이 확장을 꺼야 하나요?',
        '끊긴 동안 실행된 작업 중 이름을 확인한 것만 보여줘요. 동시에 다른 작업이 있었을 수도 있어요. 차이가 작은 항목은 그대로 두세요.',
        '한 번에 한 가지씩만 바꾸세요. 작업을 저장한 뒤 같은 대화에서 같은 동작을 반복하고 검사 기록을 비교하세요.',
    ],
    marks: [
        '버벅인 순간 읽기',
        '버튼을 누르기 전 최대 5초를 살펴봐요. 그중 실행 시간이 가장 길었던 작업이 함께 표시될 수 있어요. 동시에 일어났다고 꼭 원인은 아니에요.',
        '자세한 순서에는 누른 뒤 최대 1초도 있어요. 서로 겹친 시간은 더하지 마세요.',
    ],
    compare: [
        '결과 비교하기',
        '먼저 기준이 될 결과를 저장하세요. 의심되는 기능 하나만 잠깐 끈 뒤 같은 대화에서 같은 시간 동안 다시 검사하세요.',
        '새 결과에서 기록을 열고 이전 결과 옆의 비교를 누르세요. 더 빨라졌다면 기능을 다시 켰을 때 느려지는지도 확인하세요.',
    ],
};
function info(key) {
    const el = button('i', 'info', 'pi-info');
    el.dataset.info = key;
    el.setAttribute('aria-label', help[key][0]);
    el.setAttribute('aria-haspopup', 'dialog');
    return el;
}
function heading(title, key) {
    const row = node('div', 'pi-line');
    row.append(node('h3', 'pi-subhead', title));
    if (key) row.append(info(key));
    return row;
}
function option(key, text, desc) {
    const row = node('div', 'pi-option');
    const input = node('input');
    input.type = 'checkbox';
    input.name = key;
    if (key === 'regex') input.checked = true;
    const copy = node('span');
    copy.append(node('strong', '', text));
    if (desc) copy.append(node('small', '', desc));
    const label = node('label');
    label.append(input, copy);
    row.append(label, info(key));
    return row;
}
function menu(key, title, text, act) {
    const b = button('', act, 'pi-mode pi-' + key);
    const words = node('span', 'pi-mode-words');
    words.append(node('strong', '', title), node('span', '', text));
    b.append(icon(key), words, icon('right'));
    return b;
}
function duration() {
    const label = node('label', 'pi-duration', '기록 시간');
    const select = node('select', 'pi-select');
    select.dataset.role = 'sec';
    for (const [val, txt] of [
        [30, '30초'],
        [60, '1분'],
        [120, '2분'],
    ])
        select.add(new Option(txt, val));
    label.append(select);
    return label;
}
export function makePanel() {
    const root = node('div', 'pi-overlay');
    root.innerHTML = `
      <section class="pi-panel" lang="ko" aria-label="실리 검사기" role="dialog" aria-modal="true">
        <header class="pi-head"></header>
        <div class="pi-progress" hidden role="status"></div>
        <div class="pi-body">
           <div class="pi-home"></div>
           <div class="pi-boot-page" hidden></div>
           <div class="pi-result" hidden></div>
        </div>
        <footer class="pi-tools" hidden></footer>
      </section>
      <div class="pi-shade" hidden>
        <section class="pi-sheet" lang="ko" role="dialog" aria-modal="true" aria-labelledby="pi-sheet-title">
          <div class="pi-head"><h2 id="pi-sheet-title"></h2></div><div class="pi-sheet-body"></div>
        </section>
      </div>`;
    const at = (s) => root.querySelector(s);
    const logo = icon('pulse');
    logo.classList.add('pi-logo');
    const history = button('기록', 'history', 'pi-link');
    history.prepend(icon('history'));
    at('.pi-head').append(
        symButton('back', '검사 선택으로', 'back', 'pi-back pi-icon'),
        logo,
        node('strong', 'pi-title', '실리 검사기'),
        node('small', 'pi-version', version),
        symButton('moon', '다크 모드로 변경', 'theme', 'pi-icon pi-theme'),
        history,
        symButton('close', '검사기 닫기', 'close'),
    );
    at('.pi-sheet .pi-head').append(symButton('close', '안내 닫기', 'dismiss'));
    const home = at('.pi-home');
    home.append(
        node('h2', 'pi-heading', '언제 느려지나요?'),
        node('p', 'pi-sub', '검사를 골라 주세요. 채팅과 설정은 바꾸지 않습니다.'),
        menu('play', '실시간 검사', '스크롤할 때, 대화를 열 때, 답변을 받을 때', 'live'),
        menu('quick', '빠른 검사', '지금 화면과 이전에 느렸던 작업을 볼 때', 'quick'),
        menu('boot', '시작 과정 검사', '실리태번을 처음 켤 때 · 새로고침 필요', 'startup'),
    );
    const banner = node('div', 'pi-live-time');
    banner.append(node('span', '', '실시간 검사'), duration());
    home.append(
        banner,
        node(
            'p',
            'pi-sub',
            '실시간 검사를 시작하고 평소처럼 사용하세요. 끊기는 순간에 ‘방금 버벅였어요’를 누르면 돼요.',
        ),
    );
    const opts = node('details', 'pi-options');
    const summary = node('summary', '', '함께 검사할 항목');
    summary.prepend(icon('settings'));
    opts.append(
        summary,
        option('regex', '글자 바꾸기 규칙별 속도', '정규식마다 채팅 복사본으로 시험해요.'),
        option('edit', '글을 수정할 때도 쓰는 규칙만', '수정할 때만 느리면 선택하세요.'),
        option('settings', 'settings.json에서 큰 확장 설정 찾기', '설정 파일에서 확장이 얼마나 차지할지 계산합니다.'),
        option('format', '답변을 화면에 띄우는 시간 재기', '실시간·시작 검사에서 글과 서식을 처리하는 시간을 재요.'),
    );
    home.append(opts, button('마지막 결과 보기', 'last', 'pi-last pi-btn'));
    const start = at('.pi-boot-page');
    const deep = node('details', 'pi-deep');
    deep.append(
        node('summary', '', '추가 추적 · 보통은 꺼 두세요'),
        node(
            'p',
            'pi-sub',
            '이 탭에서 여러 기능이 함께 쓰는 작업에 측정 단계를 잠시 끼워 넣어요. 다른 확장과 충돌하거나 더 느려질 수 있어요. 이미 만들어진 작업에는 새로고침 전까지 이 단계가 남을 수 있어요.',
        ),
        option('timers', '주기적으로 실행되는 작업 찾기', '가만히 있어도 반복해서 끊길 때'),
        option('observers', '화면 변화에 반응하는 확장 찾기', '글이 늘어날 때마다 끊길 때'),
    );
    start.append(
        node('h2', 'pi-heading', '시작 과정 검사'),
        node(
            'p',
            'pi-sub',
            '이 탭을 새로고침하고 실리태번과 확장들이 준비되는 시간을 측정합니다. 처음엔 다른 동작 없이 기다려 보세요.',
        ),
        node(
            'div',
            'pi-warning',
            '먼저 작성 중인 글과 변경한 설정을 저장하세요. 저장하지 않은 작업이 사라지거나 다른 대화가 열릴 수 있습니다.',
        ),
        duration(),
        deep,
        node('p', 'pi-boot-options pi-sub'),
        button('새로고침하고 검사 시작', 'boot', 'pi-primary pi-btn'),
    );
    for (const [key, text] of [
        ['copy', '결과 복사'],
        ['save', '기기에 저장'],
        ['home', '다시 검사'],
    ]) {
        const b = button(text, key, key === 'home' ? 'pi-primary pi-btn' : 'pi-btn');
        if (key !== 'home') b.prepend(icon(key));
        at('.pi-tools').append(b);
    }
    return root;
}
const sectionHelp = {
    지연: [
        '어떤 작업이 길었나요?',
        '긴 작업은 브라우저가 한 일에 약 0.05초 이상 매달린 경우예요. 긴 프레임은 화면을 한 번 갱신하는 데 0.05초 넘게 걸린 경우예요. 같은 시간이 양쪽에 잡힐 수 있어요.',
        '강제 레이아웃은 작업 도중 화면의 위치와 크기를 바로 계산한 시간이에요. 이미 실행 시간에 포함돼요. 1,000ms는 1초예요.',
    ],
    시작: [
        '처음 켤 때 읽은 파일',
        'JS는 확장이 작동하는 데 쓰는 파일, CSS는 모양을 정하는 파일이에요. manifest는 확장마다 필요한 파일 등을 적은 안내서예요. 여러 파일을 한꺼번에 읽기 때문에 시간을 더할 수 없어요.',
    ],
    '채팅 전환': [
        '대화를 여는 순서',
        '대화 선택 → 내용 받기 → 실리태번이 열렸다고 알리기 → 뒤늦게 바뀌는 화면 순서예요. 대화 A, B는 검사할 때마다 새로 붙이는 임시 이름이에요.',
    ],
    '입력·스크롤': [
        '누르고 스크롤할 때',
        '화면이 갱신되는 간격은 짧고 일정할수록 부드러워요. p95는 약 100번 중 느린 5번의 경계예요. rAF는 브라우저가 다음 그림을 준비하는 신호예요.',
    ],
    생성: [
        '답변을 받는 동안',
        '스트림은 답변이 조금씩 도착하는 방식이에요. 마크다운은 글을 표나 굵은 글씨 등으로 꾸미는 방식이에요.',
    ],
    '저장·통신': [
        '저장과 불러오기',
        '전송은 실제로 주고받은 양에 가깝고, 응답 본문은 이미 기기에 있던 자료도 포함할 수 있어요. 저장 요청을 누가 보냈는지, 파일이 정확히 얼마나 큰지는 알 수 없어요.',
    ],
    화면: [
        '채팅과 화면 효과',
        '요소는 글상자·버튼처럼 화면을 구성하는 조각이에요. iframe은 메시지 속 상태창처럼 다른 화면 안에 들어 있는 작은 화면이에요. CSS는 화면의 모양을 정하는 규칙이에요.',
    ],
    정규식: help.regex,
    등록: help.timers,
    '검사 비용': [
        '검사기 자체가 쓴 시간',
        '검사 결과를 정리하는 동안 든 비용이에요. Worker는 화면이 멈추지 않도록 글자 바꾸기 시험을 따로 하는 공간이에요.',
    ],
};
Object.assign(help, sectionHelp);
function story(x, main = false) {
    const el = node('article', main ? 'pi-story pi-main' : 'pi-story');
    el.append(node('span', 'pi-tag', x.topic), node('h3', '', x.title), node('p', '', x.reason));
    const action = node('div', 'pi-step');
    action.append(node('b', '', main ? '먼저 해볼 일' : '확인 방법'), node('span', '', x.action));
    if (x.preset)
        action.append(
            button(
                x.preset === 'settings' ? '큰 설정 찾기 옵션 켜기' : '표시 시간 측정 켜기',
                'prepare-' + x.preset,
                'pi-link',
            ),
        );
    if (x.common) el.firstChild.after(info('common'));
    el.append(action);
    return el;
}
function disclosure(text, cls = '') {
    const el = node('details', cls);
    el.append(node('summary', '', text));
    return el;
}
function technical(r) {
    const box = disclosure('자세한 측정값 보기', 'pi-technical');
    const body = node('div');
    box.append(body);
    box.addEventListener('toggle', () => {
        if (!box.open || body.childElementCount) return;
        body.append(
            node(
                'p',
                'pi-sub',
                '분석이 더 필요할 때만 펼쳐 보세요. 1,000ms는 1초예요. 여러 항목에 같은 시간이 포함될 수 있어요.',
            ),
        );
        for (const section of sections) {
            const cards = r.cards.filter((c) => c.section === section);
            if (!cards.length) continue;
            const group = disclosure(section + ' · ' + cards.length, 'pi-group');
            group.append(heading(sectionHelp[section][0], section), node('p', 'pi-sub', sectionHelp[section][1]));
            for (const c of cards) {
                const row = node('article', 'pi-card');
                row.dataset.section = section;
                row.append(
                    node('b', '', label(c) + (c.displayName ? ' · ' + c.alias : '')),
                    node('p', '', friendly(c.detail)),
                );
                if (c.hint) row.append(node('small', '', c.hint));
                group.append(row);
            }
            body.append(group);
        }
        const limits = disclosure('검사에서 빠진 부분과 주의점', 'pi-group');
        limits.append(node('p', 'pi-sub', r.notes.map(friendly).join('\n')));
        body.append(limits);
    });
    return box;
}
function friendly(text) {
    return text
        .replaceAll('미선택', '대화 확인 전')
        .replaceAll('본체·공용 코드', '실리태번 공통 작업')
        .replaceAll('미귀속', '출처 미확인');
}
function comparison(base, r) {
    const { rows, notice } = compare(base, r);
    const box = node('section', 'pi-compare');
    box.append(
        heading('이전 검사와 비교', 'compare'),
        node('p', 'pi-sub', '기준 · ' + title(base)),
        node('p', '', notice),
    );
    for (const item of rows) {
        const row = node('div', 'pi-diff');
        row.append(node('b', '', item.label), node('span', '', item.a + ' → ' + item.b), node('small', '', item.text));
        box.append(row);
    }
    box.append(button('비교 닫기', 'uncompare', 'pi-link'));
    return box;
}
export function resultView(box, r, base, more, related) {
    box.replaceChildren();
    const g = diagnose(r);
    box.append(node('h2', 'pi-heading', modes[r.mode] + ' 검사 결과'), node('p', 'pi-sub pi-when', title(r)));
    if (r.mode === 'rules')
        box.append(
            related
                ? button('← 원래 검사 결과 보기', 'related', 'pi-link')
                : node('p', 'pi-sub pi-context', '연결된 원래 결과가 없어요. 기록에서 이전 검사를 찾아보세요.'),
        );
    if (g.warning) box.append(node('div', 'pi-warning', g.warning));
    if (base) box.append(comparison(base, r));
    box.append(story(g.suggestions[0], true));
    for (const note of g.note) box.append(node('p', 'pi-sub pi-context', note));
    for (const item of g.markers) {
        const el = node('section', 'pi-mark');
        el.append(heading(item.title, 'marks'), node('p', '', item.msg));
        if (item.lines.length) {
            const d = disclosure('앞뒤에 일어난 일');
            d.append(node('p', 'pi-sub', item.lines.join('\n')));
            el.append(d);
        }
        box.append(el);
    }
    if (g.settings.length) {
        const settings = node('section', 'pi-sources');
        settings.append(heading('settings.json 안의 확장 설정', 'settings'), node('p', 'pi-sub', g.settingsNote));
        const tail = disclosure('나머지 설정 보기');
        g.settings.forEach(({ name, size, chars, estimate, partial, media }, i) => {
            const row = node('div', 'pi-count pi-storage');
            const item = node('span', '', name);
            if (estimate)
                item.append(
                    node('small', '', chars + (partial ? ' · 일부만 확인' : '') + (media ? ' · 미디어 포함 추정' : '')),
                );
            row.append(item, node('b', '', size));
            (i < 3 ? settings : tail).append(row);
        });
        if (g.settings.length > 3) settings.append(tail);
        box.append(settings);
    }
    const suspects = node('section', 'pi-sources');
    suspects.append(heading('어떤 확장이 관련됐나요?', 'sources'), node('p', '', g.verdict));
    const extra = disclosure('다른 항목 ' + (g.rows.length - 3) + '개 더 보기');
    g.rows.forEach((x, i) => {
        const d = disclosure('', 'pi-source');
        const sourceName = node('b', '', x.name);
        if (x.other.length)
            sourceName.append(node('small', 'pi-other-count', '다른 기능 단서 ' + x.other.length + '개'));
        d.firstChild.append(sourceName, node('span', '', '최장 ' + time(x.max)));
        d.append(
            node('p', '', x.when + ' 실행됐어요. ' + x.why),
            ...x.other.map((text) => node('p', 'pi-sub', '다른 작업 · ' + text)),
            node(
                'p',
                'pi-sub',
                x.max >= 50
                    ? x.test
                    : '한 번에 걸린 시간이 짧아요. 같은 동작에서 반복해서 오래 걸릴 때만 따로 비교하세요.',
            ),
        );
        (i < 3 ? suspects : extra).append(d);
    });
    if (g.rows.length > 3) suspects.append(extra);
    if (g.commonText && g.suggestions[0].reason !== g.commonText) {
        const common = node('div', 'pi-common');
        common.append(node('span', '', g.commonText), info('common'));
        suspects.append(common);
    }
    if (r.mode !== 'rules') box.append(suspects);
    if (g.menus.length) {
        const block = node('section', 'pi-sources');
        block.append(
            heading('누른 메뉴와 화면 반응', 'menus'),
            node(
                'p',
                'pi-sub',
                '버튼 모양과 종류로 추정했어요. 같은 때 다른 작업이 있었을 수 있어 메뉴 자체의 실행 시간으로 볼 수는 없습니다.',
            ),
        );
        for (const entry of g.menus) block.append(node('p', '', entry));
        box.append(block);
    }
    if (g.suggestions.length > 1) {
        box.append(heading('함께 확인할 부분'));
        for (const x of g.suggestions.slice(1, 3)) box.append(story(x));
        if (g.suggestions.length > 3) {
            const d = disclosure('다른 단서 ' + (g.suggestions.length - 3) + '개 보기', 'pi-remaining');
            for (const x of g.suggestions.slice(3)) d.append(story(x));
            box.append(d);
        }
    }
    if (r.mode !== 'live' && g.openingTimes.length) {
        const loads = node('section', 'pi-sources');
        loads.append(
            heading('시작할 때 오래 기다린 파일', '시작'),
            node(
                'p',
                'pi-sub',
                '0.1초 이상 걸린 항목이에요. 여러 요청이 겹쳐요. 기다린 시간이 길어도 대화 중 계속 느리다는 뜻은 아니에요.',
            ),
        );
        const tail = disclosure('나머지 파일 보기');
        g.openingTimes.forEach(({ name, info, load }, i) => {
            const row = node('div', 'pi-count pi-start-row');
            row.append(
                node('span', '', name),
                node(
                    'b',
                    '',
                    [info >= 100 ? '기본 정보 ' + time(info) : '', load >= 100 ? '실행·꾸밈 파일 ' + time(load) : '']
                        .filter(Boolean)
                        .join('\n'),
                ),
            );
            (i < 3 ? loads : tail).append(row);
        });
        if (g.openingTimes.length > 3) loads.append(tail);
        box.append(loads);
    }
    if (g.format) {
        const el = node('section', 'pi-sources');
        el.append(
            heading('답변을 표시하는 데 걸린 시간', 'format'),
            node('p', '', g.format),
            node('p', 'pi-sub', '글을 다듬는 단계만 쟀어요. 이미지를 띄우거나 화면에 그리는 시간은 빠져요.'),
        );
        box.append(el);
    }
    if (g.rx) {
        const el = node('section', 'pi-sources');
        el.append(heading(g.rx.title, 'regex'), node('p', '', g.rx.text));
        for (const item of g.rx.details) el.append(node('p', 'pi-sub', item));
        box.append(el);
    }
    if (related && r.mode !== 'rules') box.append(button('이어서 검사한 규칙 결과 보기', 'related'));
    if (more) box.append(button('남은 규칙 이어서 검사', 'continue'));
    box.append(technical(r));
}
