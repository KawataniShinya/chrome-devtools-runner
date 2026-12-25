'use strict';

function parseTable(source) {
    const invalid = () => { throw new Error('Expected table {"name":"…","where":{"column":"value"},"columns":["…"],"one":true,"emptyText":"…"} (all fields optional)'); };
    let query;
    try { query = JSON.parse(source); } catch { invalid(); }
    const object = value => value && typeof value === 'object' && !Array.isArray(value);
    const label = value => typeof value === 'string' && value.trim();
    if (!object(query) || Object.keys(query).some(key => !['name', 'where', 'columns', 'one', 'emptyText'].includes(key))
        || ('name' in query && !label(query.name))
        || ('emptyText' in query && !label(query.emptyText))
        || ('one' in query && typeof query.one !== 'boolean')
        || ('columns' in query && (!Array.isArray(query.columns) || !query.columns.every(label)))
        || ('where' in query && (!object(query.where) || Object.entries(query.where)
            .some(([key, value]) => !label(key) || typeof value !== 'string')))) invalid();
    return {type: 'table', query};
}

// Serialized for evaluate_script. Keep the entire observation in one DOM read.
function readTable({name, where = {}, columns, one = false, emptyText}) {
    const clean = text => (text ?? '').replace(/\s+/g, ' ').trim();
    const visible = el => el && el.getClientRects().length && el.checkVisibility({visibilityProperty: true, opacityProperty: true});
    const text = el => clean(el.innerText);
    const labels = el => [
        el.getAttribute('aria-label'),
        (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' '),
    ];
    const visibleTables = Array.from(document.querySelectorAll('table')).filter(visible);
    function nearbyHeading(table) {
        for (let node = table; node && node !== document.body; node = node.parentElement) {
            const parent = node.parentElement;
            if (!parent || parent.closest('table')) break;
            const unique = !visibleTables.some(other => other !== table && parent.contains(other));
            for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) {
                if (prev.matches('table') || prev.querySelector('table')) break;
                if (visible(prev) && (prev.matches('h1,h2,h3,h4,h5,h6,[role="heading"]') ||
                    (!prev.childElementCount && prev.matches('div,span,p,label,strong,b')))) {
                    if (text(prev)) return text(prev);
                }
                // Only look past intervening controls inside a single-table container.
                if (!unique) break;
            }
            if (!unique) break;
        }
    }
    const tables = visibleTables.map(table => {
        const names = labels(table);
        if (visible(table.caption)) names.push(text(table.caption));
        const region = table.closest('[role="region"],[role="tabpanel"]');
        if (region) names.push(...labels(region));
        names.push(nearbyHeading(table));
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
    const allHeadings = Array.from(header.cells);
    const simple = cell => cell.colSpan === 1 && cell.rowSpan === 1;
    if (!allHeadings.every(simple)) return {error: 'Merged headers are unsupported'};
    const headings = allHeadings.filter(visible);
    const headers = headings.map(text);
    const selected = columns ?? headers.filter(Boolean);
    const indices = new Map();
    for (const key of [...Object.keys(where), ...selected]) {
        const index = headers.indexOf(clean(key));
        if (!clean(key) || index < 0 || index !== headers.lastIndexOf(clean(key))) {
            return {error: 'Missing or ambiguous column: ' + key, candidates: headers};
        }
        indices.set(key, headings[index].cellIndex);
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
    if (!columns && headers.includes('')) {
        result.skippedUnnamedColumns = headings.filter((_, i) => !headers[i]).map(cell => cell.cellIndex + 1);
    }
    const shown = allHeadings.map(cell => Boolean(visible(cell)));
    function matchesEmptyWidth(span) {
        if (span < 2) return false;
        if (span === allHeadings.length) return true;
        // Some grids count only data columns when rendering the empty message.
        const leading = allHeadings[0];
        return span === allHeadings.length - 1 && shown[0] && leading.tagName === 'TH' &&
            headers[0] === '' && Array.from(leading.querySelectorAll('input[type="checkbox"],[role="checkbox"]')).some(visible);
    }
    for (const row of rows) {
        const values = Array.from(row.cells);
        const first = values[0];
        if (emptyText && rows.length === 1 && row.parentElement.tagName === 'TBODY' &&
            values.length === 1 && first.tagName === 'TD' && first.rowSpan === 1 &&
            matchesEmptyWidth(first.colSpan) && visible(first) &&
            text(first) === clean(emptyText)) {
            result.emptyText = text(first);
            continue;
        }
        if (values.length !== allHeadings.length || !values.every(simple)) {
            return {error: 'Merged or irregular data row; cannot match columns safely'};
        }
        if (values.some(cell => Boolean(visible(cell)) !== shown[cell.cellIndex])) {
            return {error: 'Column visibility differs between header and data row ' + (row.rowIndex + 1)};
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
