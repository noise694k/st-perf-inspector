// Only category numbers leave this file. Keep IDs stable for saved reports.
// We never retain URLs, user-written labels, handler source, titles or DOM nodes.
import { now, selfUI } from './common.js';
const titles =
    '|설정 창|패널 열기|메뉴 위치 조정|메시지 표시|메시지 아래 버튼|입력창|대화 검색|대화 목록·기록|대화 내용 바꾸기|번역|캐릭터 목록|프로필 이미지|이미지 모아보기|그림·이미지 처리|빠른 답장|프리셋 정리|프롬프트 정리|화면 배치|테마·꾸미기|자동 요약|글자 바꾸기 규칙|채팅 기억|텍스트 선택|토큰 계산|비용 계산|빠른 실행 메뉴|연락처|메시지 목록|화면 다시 그리기|음성 재생|오류 기록|세계관 정보|화면 밖 상태창 처리|검색|목록 스크롤|앱 전원|휴대폰 메뉴|파일 불러오기|설정 저장|대화 저장|애니메이션|연결 목록|계산 메뉴|메뉴 열기|첫 화면|진단 창|날씨|글꼴|화면 효과|채팅 메뉴|보이는 항목부터 표시'.split(
        '|',
    );
// Classify by common words. Unknown actions stay unattributed.
function category(raw) {
    if (typeof raw !== 'string' || !raw || raw.length > 80) return 0;
    if (raw === 'index' || raw === 'main' || raw === 'app' || raw === 'default') return 0;
    const terms = raw
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/);
    const has = (word) => terms.includes(word);
    const chat = has('chat') || has('chats'),
        message = has('message') || has('messages') || has('msg');
    const list = has('list') || has('history');
    const draw = has('render') || has('display') || has('redraw');
    if (has('settings') || has('preferences')) return has('save') ? 39 : 1;
    if (has('nav') || has('navigation')) return has('position') || has('layout') || has('sync') ? 3 : 0;
    if (has('search')) return chat || message ? 7 : 34;
    if (has('lazy') && draw) return 51;
    if (has('offscreen') && has('frame')) return 33;
    if (has('window') || has('panel') || has('dialog') || has('modal')) {
        if (has('open') || has('show') || has('menu')) return 2;
    }
    if (has('translate') || has('translation') || has('translator')) return 10;
    if (has('avatar') || has('avatars')) return 12;
    if (has('gallery')) return 13;
    if (has('image') && (has('resize') || has('compress') || has('draw'))) return 14;
    if (has('theme') || has('design')) return 19;
    if (has('summarize') || has('summary')) return 20;
    if (has('regex')) return 21;
    if (has('token') || has('tokens')) return has('count') || has('counter') ? 24 : 0;
    if (has('cost')) return 25;
    if (has('contacts')) return 27;
    if (has('layout')) return 18;
    if (has('preset') && (has('folders') || has('organize'))) return 16;
    if (has('prompt') && (has('groups') || has('import') || has('copy'))) return 17;
    if (has('memory') && chat) return 22;
    if (has('selection') && has('text')) return 23;
    if (has('screen') && (has('refresh') || draw)) return 29;
    if (has('log') && (has('error') || has('debug'))) return 31;
    if (has('file') && (has('load') || has('read') || has('import'))) return 38;
    if (has('connection') && (list || has('profiles'))) return 42;
    if (has('home') && draw) return 45;
    if (has('diagnostics')) return 46;
    if (has('effects') || has('gradient')) return 49;
    if ((chat || message) && has('replace')) return 9;
    if (has('launcher')) return 26;
    if (has('phone')) return 37;
    if (has('calc') || has('calculator')) return 43;
    if (has('composer') || has('textarea')) return 6;
    if (has('scroll')) return 35;
    if (has('font') || has('fonts')) return 48;
    if (has('weather')) return 47;
    if (has('animation')) return 41;
    if (has('characters') || (has('character') && list)) return 11;
    if (has('worldinfo') || (has('world') && has('info'))) return 32;
    if (has('audio') || has('tts')) return 30;
    if (has('quick') && (has('reply') || has('replies'))) return 15;
    if (chat && has('save')) return 40;
    if (chat && list) return 8;
    if (message && list) return 28;
    if (message && (has('buttons') || has('footer'))) return 5;
    if ((message || chat) && draw) return 4;
    if (has('menu') && (has('open') || has('show'))) return 44;
    return 0;
}
export const featureTitle = (code) => titles[code % 100] || '';
export function codeHint(url, fn) {
    if (!url || url.length > 2048) return 0;
    try {
        const u = new URL(url, location.href);
        if (u.origin !== location.origin) return 0;
        const path = u.pathname.match(/^\/scripts\/extensions\/(?:third-party\/)?[^/]+\/(.+)\.(?:m?js)$/i);
        if (!path) return 0;
        const parts = path[1].split('/');
        const specific = category(parts.pop());
        if (specific) return specific;
        const method = category(fn);
        if (method) return 100 + method;
        for (const part of parts.reverse()) {
            const id = category(part);
            if (id) return id;
        }
    } catch {
        /* missing source */
    }
    return 0;
}
export function hintReason(code) {
    if (!featureTitle(code)) return '';
    return code >= 200
        ? '작업을 예약한 파일에서 추정한 기능입니다.'
        : code >= 100
          ? '실행된 함수 이름으로 추정한 기능입니다.'
          : '실행된 파일 이름으로 추정한 기능입니다.';
}
function menuHint(target) {
    if (!target?.closest || target.closest(selfUI + ',#chat,#send_form textarea,input,textarea,[contenteditable=true]'))
        return 0;
    const inSettings = !!target.closest('#extensions_settings,#extensions_settings2');
    const inMenu = !!target.closest('#extensionsMenu');
    let el = target;
    for (let i = 0; i < 5 && el && el !== document.body; i++, el = el.parentElement) {
        if (el.matches('button,[role="button"],[role="tab"]') && el.getAttribute('data-category') === '채팅') return 50;
        for (const key of ['module', 'tab', 'id', 'feature', 'setting', 'action', 'app']) {
            const token = el.getAttribute('data-' + key);
            if (!token || token.length > 80) continue;
            const id = category(token.split(':').pop());
            if (id) return id;
        }
        if (el.id && (inMenu || inSettings)) {
            const id = category(el.id);
            if (id) return id;
        }
        if (el.classList.contains('power-btn')) return 36;
        if (el.matches('[role=button],button,.app-item')) {
            if (el.querySelector('.settings')) return 1;
            if (el.querySelector('.contacts')) return 27;
        }
        if (inSettings && el.matches('button,[role=button],.inline-drawer-toggle')) return 1;
        if (inMenu && el.matches('.list-group-item')) return 44;
    }
    return 0;
}
// Click context is deliberately kept separate from code attribution.
export function trackMenus(s) {
    const hits = [];
    const collect = (e) => {
        try {
            const id = menuHint(e.target);
            if (id) {
                if (hits.length >= 128) hits.shift();
                hits.push({ id, t: now() });
            }
        } catch {
            /* inaccessible or detached controls */
        }
    };
    document.addEventListener('click', collect, { capture: true, passive: true });
    s.stops.push(() => document.removeEventListener('click', collect, true));
    return hits;
}
