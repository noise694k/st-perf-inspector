// ST data stays read-only. Observers and optional hooks live in session.js.
import { sleep, now, failureHint } from './common.js';
import { begin, readPlan, restart } from './session.js';
import { watchStartup } from './loading.js';
import { history, title, copyText, canName } from './history.js';
import { currentChat } from './activity.js';
import { exclude } from './performance.js';
import { makePanel, button, node, help, resultView, setTheme } from './ui.js';

const loading = watchStartup();
let panel,
    chip,
    status = 'idle',
    job,
    viewing,
    comparison,
    continuation;
let memory = [],
    saved = [],
    page = 'home',
    sheetFocus,
    lastFocus;
const $ = (selector) => panel.querySelector(selector);
const busy = () => ['record', 'analysis', 'restart', 'storage'].includes(status);
function sync() {
    panel.querySelectorAll('button,input,select').forEach((el) => {
        el.disabled = busy() && !['close', 'dismiss'].includes(el.dataset.act);
    });
    const edit = $('[name="edit"]');
    edit.disabled = busy() || !$('[name="regex"]').checked;
    edit.closest('.pi-option').hidden = !$('[name="regex"]').checked;
}
function message(text = '') {
    const el = $('.pi-progress');
    el.hidden = !text;
    el.textContent = text;
}
function setup() {
    if (panel) return;
    panel = makePanel();
    try {
        setTheme(panel, localStorage.getItem('st-perf-inspector.theme') === 'dark');
    } catch {
        setTheme(panel, false);
    }
    document.body.appendChild(panel);
    panel.addEventListener('click', (e) => {
        if (e.target === panel) return closeInspector();
        if (e.target === $('.pi-shade')) return dismiss();
        const btn = e.target.closest('[data-act]');
        if (btn) action(btn.dataset.act, btn);
    });
    panel.addEventListener('change', () => sync());
    panel.addEventListener('keydown', (e) => {
        const modal = !$('.pi-shade').hidden;
        if (e.key === 'Escape') {
            e.stopPropagation();
            e.preventDefault();
            return modal ? dismiss() : closeInspector();
        }
        if (e.key !== 'Tab') return;
        const host = modal ? $('.pi-sheet') : $('.pi-panel');
        const items = [...host.querySelectorAll('button:enabled,select:enabled,input:enabled,textarea,summary')].filter(
            (el) => el.getClientRects().length,
        );
        const first = items[0],
            last = items.at(-1);
        if (e.shiftKey && e.target === first) {
            e.preventDefault();
            last.focus();
        }
        if (!e.shiftKey && e.target === last) {
            e.preventDefault();
            first.focus();
        }
    });
    show('home');
}
// A follow-up is a separate measurement, linked to its full report by time only.
function relatedReport() {
    if (!viewing) return;
    const rows = saved.includes(viewing) ? [...saved, ...memory] : [...memory, ...saved];
    if (viewing.mode === 'rules') return rows.find((x) => x.mode !== 'rules' && x.at === viewing.originAt);
    // A saved report may have been saved again out of order.
    let latest;
    for (const row of rows) {
        if (row.originAt === viewing.at && (!latest || row.at > latest.at)) latest = row;
    }
    return latest;
}
function lastReport() {
    return memory.find((x) => x.mode !== 'rules') || (viewing?.mode === 'rules' ? relatedReport() : viewing);
}
function viewReport(row) {
    if (!row) return;
    viewing = row;
    comparison = null;
    show('result');
}
function show(next) {
    dismiss();
    message();
    page = next;
    $('.pi-home').hidden = page !== 'home';
    $('.pi-boot-page').hidden = page !== 'boot';
    $('.pi-result').hidden = page !== 'result';
    $('.pi-back').hidden = page === 'home';
    $('.pi-logo').hidden = page !== 'home';
    $('.pi-last').hidden = !lastReport();
    const related = page === 'result' && relatedReport();
    $('.pi-back').setAttribute(
        'aria-label',
        related && viewing.mode === 'rules' ? '원래 검사 결과로 돌아가기' : '검사 선택으로',
    );
    $('.pi-tools').hidden = page !== 'result';
    $('.pi-body').scrollTop = 0;
    if (page === 'boot') {
        $('.pi-deep').open = false;
        $('[name="timers"]').checked = false;
        $('[name="observers"]').checked = false;
        const active = [];
        if ($('[name="format"]').checked) active.push('메시지 표시 시간');
        if ($('[name="settings"]').checked) active.push('확장 설정 용량');
        if ($('[name="regex"]').checked) active.push('글자 바꾸기 규칙');
        $('.pi-boot-options').textContent = active.length
            ? '첫 화면에서 고른 항목도 함께 검사해요. ' + active.join(' · ')
            : '첫 화면에서 함께 검사할 항목을 고를 수 있어요.';
    }
    if (page === 'result') {
        const start = now();
        resultView($('.pi-result'), viewing, comparison, viewing.next && continuation?.row === viewing, related);
        exclude(start, now() + 40);
    }
    sync();
}
function openInspector() {
    setup();
    if (job) return;
    chip?.remove();
    lastFocus = document.activeElement;
    panel.classList.add('pi-open');
    if (page === 'result' && !$('.pi-result').childElementCount) show('result');
    sync();
    $('[data-act="close"]').focus({ preventScroll: true });
}
function closeInspector() {
    if (status === 'restart') cancel(false);
    dismiss();
    panel.classList.remove('pi-open');
    if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
}
function sheet(title) {
    const body = $('.pi-sheet-body');
    if ($('.pi-shade').hidden) sheetFocus = document.activeElement;
    body.replaceChildren();
    $('#pi-sheet-title').textContent = title;
    $('.pi-panel').inert = true;
    $('.pi-shade').hidden = false;
    body.scrollTop = 0;
    $('[data-act="dismiss"]').focus({ preventScroll: true });
    return body;
}
function dismiss() {
    if ($('.pi-shade').hidden) return;
    $('.pi-shade').hidden = true;
    $('.pi-panel').inert = false;
    $('.pi-sheet-body').replaceChildren();
    if (sheetFocus?.isConnected) sheetFocus.focus({ preventScroll: true });
    sheetFocus = null;
}
function archive() {
    const box = sheet('기록과 비교');
    box.append(
        node(
            'p',
            'pi-sub',
            viewing
                ? '지금 보고 있는 결과와 비교하려면 기준으로 삼을 기록 옆의 ‘비교’를 누르세요.'
                : '기록을 누르면 결과를 다시 볼 수 있어요.',
        ),
    );
    for (const [kind, list] of [
        ['이 탭에서 검사한 결과', memory],
        ['이 기기에 저장한 결과', saved],
    ]) {
        box.append(node('h3', 'pi-subhead', kind));
        if (!list.length)
            box.append(
                node(
                    'p',
                    'pi-sub',
                    list === memory ? '아직 검사한 기록이 없어요.' : '저장한 기록은 아래에서 불러오세요.',
                ),
            );
        for (const row of list) {
            const line = node('div', 'pi-line');
            const suffix = list === saved ? (row.named ? ' · 이름 포함' : ' · 이름 숨김') : '';
            line.append(
                button(
                    title(row) + suffix,
                    () => {
                        if (busy()) return;
                        viewReport(row);
                    },
                    'pi-hist' + (row === viewing ? ' pi-current' : ''),
                ),
            );
            if (viewing && viewing.at !== row.at)
                line.append(
                    button('비교', () => {
                        if (busy()) return;
                        comparison = row;
                        show('result');
                    }),
                );
            box.append(line);
        }
    }
    box.append(
        node(
            'p',
            'pi-sub',
            '이 탭의 결과 5개는 새로고침하면 사라져요. 기기에 저장한 기록은 현재 브라우저에서 계정별로 5개까지 남아요.',
        ),
        button('저장한 기록 불러오기', 'load'),
        button('기록 지우기', 'clear', 'pi-link pi-danger'),
    );
}
function outputOptions(copy) {
    const box = sheet(copy ? '결과 복사' : '기기에 저장');
    const available = viewing.named !== false && viewing.version !== '0.2.0' && viewing.cards.some(canName);
    box.append(
        node(
            'p',
            '',
            available
                ? '어떤 확장인지 찾을 때는 이름을 넣으세요. 공개할 때는 직접 지은 스크립트나 규칙 이름을 가릴 수 있어요.'
                : '이 결과에는 포함할 수 있는 확장·스크립트·규칙 이름이 없어요. 이전에 가린 이름은 복원할 수 없어요.',
        ),
        node(
            'p',
            'pi-sub',
            '채팅 원문, 추론 내용, 대화 제목과 설정값은 들어가지 않아요. ' +
                (copy
                    ? '복사한 글은 다른 곳에 직접 붙여넣을 때만 공유돼요.'
                    : '지금 쓰는 브라우저에 최근 5개가 남아요. 공용 기기라면 저장을 피하세요.'),
        ),
    );
    if (copy) {
        const row = node('label', 'pi-check');
        const check = node('input');
        check.type = 'checkbox';
        check.name = 'full';
        row.append(check, node('span', '', '전체 측정표도 붙이기'));
        box.append(row, node('p', 'pi-sub', '기본은 원인 후보와 해볼 일만 간단히 복사해요.'));
    }
    const verb = copy ? '복사' : '저장',
        act = copy ? 'copy' : 'save';
    if (available) box.append(button('이름 포함해서 ' + verb, act + '-named', 'pi-primary pi-btn'));
    box.append(button(available ? '이름 가리고 ' + verb : verb + '하기', act + '-hidden'));
}
function options() {
    const sec = Number($(page === 'boot' ? '.pi-boot-page select' : '.pi-home select').value);
    const opt = { sec: [30, 60, 120].includes(sec) ? sec : 30 };
    for (const k of ['format', 'settings', 'timers', 'observers', 'regex', 'edit'])
        opt[k] = $('input[name="' + k + '"]').checked;
    opt.edit = opt.regex && opt.edit;
    return opt;
}
function showChip(text, buttons) {
    chip?.remove();
    chip = node('div', 'pi-chip');
    chip.classList.toggle('pi-dark', panel.classList.contains('pi-dark'));
    chip.append(node('span', 'pi-chip-text', text));
    for (const [label, fn] of buttons) chip.append(button(label, fn, 'pi-chip-btn'));
    document.body.appendChild(chip);
}
function cancel(showPanel = true) {
    if (!job) return;
    const j = job;
    job = null;
    const restarting = status === 'restart';
    status = 'cancelled';
    j.controller.abort();
    j.session?.stop();
    chip?.remove();
    if (restarting) {
        sync();
        if (showPanel) $('[data-act="boot"]').focus({ preventScroll: true });
    } else if (showPanel) openInspector();
    message(restarting ? '새로고침을 취소했습니다.' : '검사를 취소했어요. 이전 결과는 그대로예요.');
}
function run(mode, opt) {
    setup();
    if (busy()) return;
    if (mode !== 'boot') opt = { ...opt, timers: false, observers: false };
    const j = { controller: new AbortController() };
    job = j;
    status = 'record';
    const quick = mode === 'quick' || mode === 'rules';
    let failure;
    const finish = async () => {
        if (job !== j || status !== 'record') return;
        status = 'analysis';
        const t = now();
        try {
            j.session.stop();
            showChip('결과 정리 중', [['취소', cancel]]);
            const result = await j.session.analyze(j.controller.signal, loading);
            if (job !== j) return;
            status = 'done';
            if (mode === 'rules') result.originAt = viewing.originAt ?? viewing.at;
            viewing = result;
            comparison = null;
            memory.unshift(result);
            if (memory.length > 5) {
                // When the oldest report has children, retire its oldest follow-up first.
                const oldest = memory.at(-1);
                const child = memory.findLastIndex((x) => x.originAt === oldest.at);
                if (child >= 0) memory.splice(child, 1);
                else memory.pop();
            }
            continuation = result.next ? { row: result, chat: currentChat(), opt } : null;
            $('.pi-options').open = false;
            page = 'result';
        } catch (e) {
            if (job !== j) return;
            failure = mode === 'rules' ? '같은 대화에서 규칙 검사를 다시 시작하세요.' : failureHint(e);
            status = 'failed';
        } finally {
            j.session.stop();
            if (job === j) {
                job = null;
                if (quick || status === 'failed') {
                    openInspector();
                    if (status === 'failed') message('결과를 정리하지 못했어요. ' + failure);
                } else
                    showChip('검사 완료', [
                        ['결과 보기', openInspector],
                        ['닫기', () => chip.remove()],
                    ]);
                exclude(t, now() + 32);
            }
        }
    };
    try {
        closeInspector();
        $('.pi-result').replaceChildren();
        j.session = begin(mode, opt, finish);
        if (quick) showChip(mode === 'rules' ? '남은 규칙 검사 중' : '화면 확인 중', [['취소', cancel]]);
        else
            showChip(opt.sec + '초 기록', [
                [
                    '방금 버벅였어요',
                    (e) => {
                        chip.querySelector('.pi-chip-text').textContent = '표시 ' + j.session.mark(e.timeStamp);
                    },
                ],
                ['종료', finish],
                ['취소', cancel],
            ]);
    } catch {
        cancel();
        status = 'failed';
        message('검사를 시작할 수 없어요. 추가 추적을 끄고 다시 시도하세요.');
    }
}
async function action(act, btn) {
    if (act === 'close') return closeInspector();
    if (act === 'dismiss') return dismiss();
    if (busy()) return;
    message();
    if (act === 'theme') {
        const dark = !panel.classList.contains('pi-dark');
        setTheme(panel, dark);
        try {
            localStorage.setItem('st-perf-inspector.theme', dark ? 'dark' : 'light');
        } catch {
            /* in-memory only */
        }
        return;
    }
    if (act === 'related' || (act === 'back' && page === 'result' && viewing.mode === 'rules')) {
        const linked = relatedReport();
        if (linked) return viewReport(linked);
    }
    if (act === 'home' || act === 'back') return show('home');
    if (act === 'last') return viewReport(lastReport());
    if (act === 'startup') return show('boot');
    if (act === 'uncompare') {
        comparison = null;
        return show('result');
    }
    if (act === 'info') {
        const [title, ...lines] = help[btn.dataset.info];
        const modal = sheet(title);
        for (const line of lines) modal.append(node('p', '', line));
        modal.append(button('확인', 'dismiss', 'pi-primary pi-btn'));
        return;
    }
    if (act === 'history') return archive();
    if (act === 'save' || act === 'copy') return outputOptions(act === 'copy');
    if (act === 'quick' || act === 'live') return run(act, options());
    if (act === 'prepare-settings' || act === 'prepare-format') {
        const config = act === 'prepare-settings';
        show('home');
        $('.pi-options').open = true;
        $(config ? '[name="settings"]' : '[name="format"]').checked = true;
        message(
            config
                ? 'settings.json의 확장별 용량을 추정합니다. 빠른 검사를 눌러 주세요.'
                : '표시 시간을 함께 재요. 실시간 검사를 누르고 대화를 열어 보세요.',
        );
        return;
    }
    if (act === 'continue') {
        if (continuation?.row !== viewing || continuation.chat !== currentChat())
            return message('같은 대화에서만 이어서 검사할 수 있어요.');
        return run('rules', { ...continuation.opt, offset: viewing.next, target: continuation.chat });
    }
    if (act === 'boot') {
        status = 'restart';
        const controller = new AbortController();
        job = { controller };
        sync();
        const done = (text) => {
            if (controller.signal.aborted) return;
            controller.abort();
            job = null;
            status = 'idle';
            message(text);
            sync();
        };
        try {
            await restart(options(), done, controller.signal, () => {
                message('저장 대기 중입니다. 2.5초 뒤 새로고침해요. ');
                const stop = button('새로고침 취소', () => cancel());
                $('.pi-progress').append(stop);
                stop.focus({ preventScroll: true });
                document.addEventListener(
                    'visibilitychange',
                    () => {
                        if (document.hidden) cancel(false);
                    },
                    { signal: controller.signal },
                );
            });
        } catch {
            done('새로고침할 수 없어요. 현재 화면에서 실시간 검사를 이용하세요.');
        }
        return;
    }
    if (
        act === 'clear' &&
        !confirm('이 탭의 검사 결과와 이 기기의 현재 계정에 저장한 검사 기록을 지울까요? 채팅과 설정은 그대로예요.')
    )
        return;
    const [type, choice] = act.split('-');
    if (!['load', 'clear', 'copy', 'save'].includes(type)) return;
    status = 'storage';
    sync();
    const names = choice === 'named';
    try {
        if (type === 'copy') {
            const text = copyText(viewing, names, $('[name="full"]').checked);
            try {
                await navigator.clipboard.writeText(text);
                dismiss();
                message(names ? '이름을 넣어 결과를 복사했습니다.' : '이름을 가리고 결과를 복사했습니다.');
            } catch {
                const body = sheet('아래 글을 복사하세요');
                const box = node('textarea', 'pi-copybox');
                box.setAttribute('aria-label', '복사할 검사 결과');
                box.readOnly = true;
                box.value = text;
                body.append(node('p', 'pi-sub', '이 브라우저에서는 직접 복사해 주세요.'), box);
                box.select();
            }
            return;
        }
        if (type === 'clear') {
            memory = [];
            saved = [];
            viewing = comparison = continuation = null;
            $('.pi-result').replaceChildren();
            show('home');
        }
        saved = await history(type, viewing, names);
        if (type === 'load') {
            archive();
            $('.pi-sheet-body').prepend(node('div', 'pi-context', '저장한 기록 ' + saved.length + '개를 불러왔어요.'));
        } else {
            dismiss();
            message(
                type === 'clear'
                    ? '검사 기록을 지웠습니다.'
                    : names
                      ? '이름을 넣어 이 기기에 저장했습니다.'
                      : '이름을 가리고 이 기기에 저장했습니다.',
            );
        }
    } catch (error) {
        dismiss();
        message(
            (type === 'clear'
                ? '이 탭만 비웠어요. 기기에 저장된 기록은 지우지 못했어요.'
                : '기기의 기록을 읽거나 저장하지 못했어요. 지금 결과는 이 탭에 남아요.') +
                ' ' +
                failureHint(error),
        );
    } finally {
        status = 'idle';
        sync();
    }
}
function addSettingsEntry() {
    const host = document.querySelector('#extensions_settings2') || document.querySelector('#extensions_settings');
    if (!host || document.querySelector('#pi-settings')) return !!host;
    const wrap = document.createElement('div');
    wrap.id = 'pi-settings';
    wrap.innerHTML = `
<div class="inline-drawer">
  <div class="inline-drawer-toggle inline-drawer-header">
    <b>실리 검사기</b>
    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
  </div>
  <div class="inline-drawer-content">
    <div class="pi-settings-row">
      <button class="menu_button" type="button" id="pi-open-btn">검사기 열기</button>
      <small>무엇이 실리를 느리게 하는지 찾아봐요. 채팅과 설정은 바꾸지 않습니다.</small>
    </div>
  </div>
</div>`;
    host.appendChild(wrap);
    wrap.querySelector('#pi-open-btn').addEventListener('click', () => openInspector());
    return true;
}
function addWandEntry() {
    const menu = document.querySelector('#extensionsMenu');
    if (!menu || document.querySelector('#pi-wand')) return;
    const item = document.createElement('div');
    item.id = 'pi-wand';
    item.className = 'list-group-item flex-container flexGap5';
    item.innerHTML = '<div class="fa-solid fa-gauge-high extensionsMenuExtensionButton"></div><span>실리 검사기</span>';
    item.addEventListener('click', () => openInspector());
    menu.appendChild(item);
}

window.addEventListener('pagehide', () => cancel(false));
const plan = readPlan();
if (plan) run('boot', plan);
async function init() {
    for (let i = 0; i < 40; i++) {
        if (addSettingsEntry()) break;
        await sleep(250);
    }
    addWandEntry();
}
init();
