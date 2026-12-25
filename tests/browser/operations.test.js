const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {ChromeMcpCli, McpStdioClient, buildServerCommand, parseArgs} = require('../../scripts/chrome-devtools-runner');

test('table and upload via pinned MCP', {timeout: 90000}, async () => {
    const client = new McpStdioClient({command: buildServerCommand(parseArgs(['title'])) + ' --headless --no-usage-statistics --no-performance-crux'});
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-upload-'));
    try {
        await client.start();
        const cli = new ChromeMcpCli(client);
        await cli.initializeSession();
        const file = path.resolve(__dirname, '../fixtures/operations.html');
        await cli.executeInstruction('open ' + pathToFileURL(file).href);
        const run = async instruction => (await cli.executeInstruction(instruction))[0];
        const old = await run('table {"name":"テスト","where":{"詳細":"旧"},"one":true}');
        assert.deepEqual(old.rows[0].操作, {text:'無効',buttons:[]});
        const current = await run('table {"name":"テスト","where":{"詳細":"新"},"columns":["操作"]}');
        assert.deepEqual(current.rows[0].操作.buttons, [{name:'無効',enabled:true},{name:'編集',enabled:false}]);
        assert.equal((await run('table {"name":"本番","where":{"詳細":"旧"}}')).rows[0].結果.text,'成功');
        assert.equal((await run('table {"name":"Empty"}')).count,0);
        assert.equal((await run('table {"name":"テスト","columns":[]}')).count,2);
        await assert.rejects(run('table {"name":"テスト","one":true}'), /found 2/);
        await assert.rejects(run('table {"name":"Empty","one":true}'), /found 0/);
        await assert.rejects(run('table'), /Candidates/);
        await assert.rejects(run('table {"name":"本番","columns":["missing"]}'), /Candidates/);
        await cli.evaluateScript(`() => {
            document.querySelector('table[aria-label="本番"]').setAttribute('aria-label','テスト');
            document.querySelector('caption').parentElement.rows[0].insertCell().innerText = 'ID';
        }`);
        await assert.rejects(run('table {"name":"テスト"}'), /found 2/);
        await assert.rejects(run('table {"name":"Empty","columns":["ID"]}'), /ambiguous column/);
        const csv = path.join(dir, 'test file.csv');
        fs.writeFileSync(csv, 'id\n123');
        await assert.rejects(run('upload Imp "' + csv + '"'), /found 0/);
        await assert.rejects(run('upload 無効 "' + csv + '"'), /enabled file input/);
        for (const outcome of ['Registered', 'Duplicate']) {
            assert.deepEqual(await run('upload Import "' + csv + '"'), {selected:'test file.csv'});
            await cli.executeInstruction('click Register then wait ' + outcome + ' then expect text ' + outcome);
        }
    } finally {
        fs.rmSync(dir, {recursive:true, force:true});
        await client.close();
    }
});

test('isolated downloads track completed files across repeated names', {timeout: 90000, skip: typeof WebSocket === 'undefined'}, async () => {
    const {prepareRuntime} = require('../../scripts/chrome-devtools-runner');
    const runtime = await prepareRuntime(parseArgs(['title']));
    const client = new McpStdioClient({command: runtime.serverCommand});
    const files = [];
    try {
        await client.start();
        const cli = new ChromeMcpCli(client, {browserUrl: runtime.browserUrl, isolated: true});
        await cli.initializeSession();
        await cli.executeInstruction('open ' + pathToFileURL(path.resolve(__dirname, '../fixtures/operations.html')).href);
        for (const [label, expected] of [['Export', 'id\n123'], ['Export', 'id\n456'], ['PDF', '%PDF-1.4\n%%EOF']]) {
            if (files.length === 1) {
                await cli.evaluateScript(`() => { document.querySelector('a').href = 'data:text/csv,id%0A456'; }`);
            }
            const [file] = await cli.executeInstruction('download ' + label);
            files.push(file.path);
            assert.equal(file.name, label === 'PDF' ? 'test.pdf' : 'test.csv');
            assert.equal(fs.readFileSync(file.path, 'utf8'), expected);
        }
        assert.equal(new Set(files).size, 3);
    } finally {
        await client.close();
        process.kill(runtime.chromePid, 'SIGTERM');
        for (const file of files) {
            fs.unlinkSync(file);
            fs.rmdirSync(path.dirname(file));
        }
    }
});

test('table matching across controls, hidden cells and empty states', {timeout: 90000}, async () => {
    const client = new McpStdioClient({command: buildServerCommand(parseArgs(['title'])) + ' --headless --no-usage-statistics --no-performance-crux'});
    try {
        await client.start();
        const cli = new ChromeMcpCli(client);
        await cli.initializeSession();
        await cli.executeInstruction('open ' + pathToFileURL(path.resolve(__dirname, '../fixtures/tables.html')).href);
        const query = async (name, options = {}) =>
            (await cli.executeInstruction('table ' + JSON.stringify({name, ...options})))[0];
        const change = source => cli.evaluateScript('() => { ' + source + ' }');

        const orders = await query('Orders', {one: true});
        assert.deepEqual(orders.skippedUnnamedColumns, [1]);
        assert.deepEqual(Object.keys(orders.rows[0]), ['Order ID', 'Tracking']);
        assert.equal(orders.rows[0].Tracking.text, 'TRACK-7');
        assert.equal((await query('Orders', {columns: []})).count, 1);
        await assert.rejects(query('Shared'), /found 0 Candidates/);
        await change("document.querySelector('h2').textContent = 'Orders'");
        await assert.rejects(query('Orders'), /found 2 Candidates/);
        await change("document.querySelector('h2').textContent = 'Inventory'");

        // Equal visible counts do not establish a column mapping.
        await change('orders.rows[0].cells[0].hidden = true; orders.rows[1].cells[2].hidden = true');
        await assert.rejects(query('Orders', {where: {Tracking: 'ORDER-42'}, one: true}), /visibility/);
        await assert.rejects(query('Orders', {columns: []}), /visibility/);
        await change('orders.rows[1].cells[2].hidden = false; orders.rows[1].cells[0].hidden = true');
        const aligned = await query('Orders', {where: {'Order ID': 'ORDER-42'}, one: true});
        assert.equal(aligned.rows[0].Tracking.text, 'TRACK-7');
        await change('orders.rows[1].cells[0].colSpan = 2');
        await assert.rejects(query('Orders'), /Merged/);
        await change('orders.rows[0].cells[0].colSpan = 2');
        await assert.rejects(query('Orders'), /Merged headers/);

        const empty = {columns: [], emptyText: 'No items'};
        await assert.rejects(query('Inventory', {columns: []}), /Merged/);
        assert.equal((await query('Inventory', empty)).count, 0);
        await assert.rejects(query('Inventory', {...empty, one: true}), /found 0/);
        await change("document.querySelector('#inventory td').textContent = 'Loading'");
        await assert.rejects(query('Inventory', empty), /Merged/);
        await change("document.querySelector('#inventory tbody').innerHTML = '<tr><td>Pen<td>1<tr><td colspan=2>No items'");
        await assert.rejects(query('Inventory', empty), /Merged/);
        await change("document.querySelector('#inventory tbody').innerHTML = ''");
        assert.equal((await query('Inventory')).count, 0);

        // A separate select-all column is not always included in the empty row's span.
        await change(`
            const table = document.querySelector('#inventory');
            table.tHead.rows[0].innerHTML = '<th><input type="checkbox"></th>' +
                Array.from({length: 16}, (_, i) => '<th>Field ' + i + '</th>').join('');
            table.tBodies[0].innerHTML = '<tr><td colspan="16">No items</td></tr>';
        `);
        assert.equal((await query('Inventory', empty)).count, 0);
        const noItems = await query('Inventory', {emptyText: 'No items'});
        assert.equal(noItems.emptyText, 'No items');
        assert.deepEqual(noItems.skippedUnnamedColumns, [1]);
        await assert.rejects(query('Inventory', {...empty, one: true}), /found 0/);
        await assert.rejects(query('Inventory', {columns: []}), /Merged/);
        await assert.rejects(query('Inventory', {...empty, emptyText: 'No item'}), /Merged/);
        await change(`
            const row = document.querySelector('#inventory tbody').insertRow();
            for (let i = 0; i < 17; i++) row.insertCell().textContent = 'Item';
        `);
        await assert.rejects(query('Inventory', empty), /Merged/);
        await change("document.querySelector('#inventory tbody').deleteRow(1)");
        await change("document.querySelector('#inventory td').colSpan = 17");
        assert.equal((await query('Inventory', empty)).count, 0);
        await change("document.querySelector('#inventory td').colSpan = 15");
        await assert.rejects(query('Inventory', empty), /Merged/);
        await change("document.querySelector('#inventory td').colSpan = 16");
        await change("document.querySelector('#inventory th').append('Select')");
        await assert.rejects(query('Inventory', empty), /Merged/);
        await change("document.querySelector('#inventory th').replaceChildren()");
        await assert.rejects(query('Inventory', empty), /Merged/);
    } finally {
        await client.close();
    }
});
