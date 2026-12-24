'use strict';

function parseTable(source) {
    const invalid = () => { throw new Error('Expected table {"name":"…","where":{"column":"value"},"columns":["…"],"one":true} (all fields optional)'); };
    let query;
    try { query = JSON.parse(source); } catch { invalid(); }
    const object = value => value && typeof value === 'object' && !Array.isArray(value);
    const label = value => typeof value === 'string' && value.trim();
    if (!object(query) || Object.keys(query).some(key => !['name', 'where', 'columns', 'one'].includes(key))
        || ('name' in query && !label(query.name))
        || ('one' in query && typeof query.one !== 'boolean')
        || ('columns' in query && (!Array.isArray(query.columns) || !query.columns.every(label)))
        || ('where' in query && (!object(query.where) || Object.entries(query.where)
            .some(([key, value]) => !label(key) || typeof value !== 'string')))) invalid();
    return {type: 'table', query};
}

// Serialized for evaluate_script. Keep the entire observation in one DOM read.
function readTable({name, where = {}, columns, one = false}) {
    const clean = text => (text ?? '').replace(/\s+/g, ' ').trim();
    const visible = el => el && el.getClientRects().length && el.checkVisibility({visibilityProperty: true, opacityProperty: true});
    const text = el => clean(el.innerText);
    const labels = el => [
        el.getAttribute('aria-label'),
        (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' '),
    ];
    const tables = Array.from(document.querySelectorAll('table')).filter(visible).map(table => {
        const names = labels(table);
        if (visible(table.caption)) names.push(text(table.caption));
        const region = table.closest('[role="region"],[role="tabpanel"]');
        if (region) names.push(...labels(region));
        for (let node = table; node && node !== document.body; node = node.parentElement) {
            const prev = node.previousElementSibling;
            if (visible(prev) && !prev.querySelector('table') && !prev.matches('table') &&
                (prev.matches('h1,h2,h3,h4,h5,h6,[role="heading"]') || !prev.childElementCount)) {
                names.push(text(prev));
                break;
            }
        }
        return {table, names: [...new Set(names.map(clean).filter(Boolean))]};
    });
    const matches = tables.filter(t => !name || t.names.includes(clean(name)));
    if (matches.length !== 1) return {error: 'Expected one visible table, found ' + matches.length,
        candidates: tables.map(t => t.names)};
    const {table, names} = matches[0];
    const rows = Array.from(table.rows).filter(row => visible(row) && row.parentElement !== table.tFoot);
    const header = rows.shift();
    if (!header || !header.querySelector('th') || (table.tHead && table.tHead.rows.length !== 1)) {
        return {error: 'Expected one visible header row with th cells'};
    }
    const cells = row => Array.from(row.cells).filter(visible);
    const headings = cells(header);
    const headers = headings.map(text);
    const simple = cell => cell.colSpan === 1 && cell.rowSpan === 1;
    if (!headings.every(simple)) return {error: 'Merged headers are unsupported'};
    const selected = columns ?? headers;
    const indices = new Map();
    for (const key of [...Object.keys(where), ...selected]) {
        const index = headers.indexOf(clean(key));
        if (!clean(key) || index < 0 || index !== headers.lastIndexOf(clean(key))) {
            return {error: 'Missing or ambiguous column: ' + key, candidates: headers};
        }
        indices.set(key, index);
    }
    const describe = cell => ({
        text: text(cell),
        buttons: Array.from(cell.querySelectorAll('button,[role="button"],input[type="button"],input[type="submit"]'))
            .filter(visible).map(button => ({
                name: clean(labels(button).reverse().find(Boolean) || text(button) || button.value || button.title),
                enabled: !button.matches(':disabled') && !button.closest('[aria-disabled="true"],[inert]'),
            })),
    });
    const result = {names, headers, scope: 'rendered-rows-only', count: 0, rows: []};
    for (const row of rows) {
        const values = cells(row);
        if (values.length !== headers.length || !values.every(simple)) {
            return {error: 'Merged or irregular data row; cannot match columns safely'};
        }
        if (!Object.entries(where).every(([key, value]) => text(values[indices.get(key)]) === clean(value))) continue;
        result.count++;
        if (selected.length && result.rows.length < 100) {
            result.rows.push(Object.fromEntries(selected.map(key => [key, describe(values[indices.get(key)])])));
        }
    }
    if (selected.length && result.count > result.rows.length) result.truncated = true;
    if (one && result.count !== 1) return {error: 'Expected one matching row, found ' + result.count, count: result.count, scope: result.scope};
    return result;
}

module.exports = {parseTable, readTable};
