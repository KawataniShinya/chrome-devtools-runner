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
