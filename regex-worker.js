// Isolated simulation. Never run macros, store outputs or return source strings.
// Avoid replace(global, callback) allocating all matches before the first callback.
let texts = [];
function compile(input) {
    const m = input.match(/(\/?)(.+)\1([a-z]*)/i);
    if (m[3] && !/^(?!.*?(.).*?\1)[gmixXsuUAJ]+$/.test(m[3])) return RegExp(input);
    return new RegExp(m[2], m[3]);
}
function trial(re, { indices, replace, trim }) {
    let matches = 0,
        output = 0,
        worst = 0,
        input = 0;
    const begin = performance.now();
    for (const index of indices) {
        const t = performance.now(),
            text = texts[index];
        input += text.length;
        re.lastIndex = 0;
        let m,
            last = 0;
        const pieces = [];
        while ((m = re.exec(text))) {
            if (++matches > 10000) throw 'limit';
            output += m.index - last;
            pieces.push(text.slice(last, m.index));
            last = m.index + m[0].length;
            let expanded = 0;
            const value = replace.replace(/{{match}}/gi, '$0').replace(/\$(\d+)|\$<([^>]+)>/g, (_, n, key) => {
                let part = n ? m[Number(n)] : m.groups?.[key];
                if (!part) return '';
                for (const s of trim) if (s) part = part.split(s).join('');
                expanded += part.length;
                if (output + expanded > 1000000) throw 'limit';
                return part;
            });
            output += value.length;
            if (output > 1000000) throw 'limit';
            pieces.push(value);
            if (!re.global) break;
            if (!m[0].length) re.lastIndex += re.unicode && text.codePointAt(re.lastIndex) > 65535 ? 2 : 1;
        }
        pieces.push(text.slice(last));
        output += text.length - last;
        if (output > 1000000) throw 'limit';
        pieces.join('');
        worst = Math.max(worst, performance.now() - t);
    }
    return { duration: performance.now() - begin, worst, matches, input };
}
self.onmessage = ({ data }) => {
    if (data.texts) {
        texts = data.texts;
        return;
    }
    try {
        const re = compile(data.pattern);
        const first = trial(re, data),
            repeat = trial(re, data);
        self.postMessage({ first, repeat });
    } catch (err) {
        self.postMessage({ error: err === 'limit' ? 'limit' : 'invalid' });
    }
};
