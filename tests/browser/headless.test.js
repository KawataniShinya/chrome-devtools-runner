const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const execFile = require('node:util').promisify(require('node:child_process').execFile);

test('headless CLI runs without a display and cleans up on success and failure', {timeout: 90000}, async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-headless-test-'));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    const env = {...process.env, TMPDIR: dir, TMP: dir, TEMP: dir};
    for (const key of ['DISPLAY', 'WAYLAND_DISPLAY', 'MCP_SERVER_COMMAND', 'CHROME_USER_DATA_DIR']) delete env[key];
    const runner = path.resolve(__dirname, '../../scripts/chrome-devtools-runner.js');
    const url = pathToFileURL(path.resolve(__dirname, '../fixtures/operations.html')).href;
    const run = (name, instruction) => execFile(process.execPath, [
        runner, '--headless', '--output', path.join(dir, name), 'open ' + url + ' then ' + instruction,
    ], {env, timeout: 35000});
    const profiles = () => fs.readdirSync(dir).filter(name =>
        name.startsWith('chrome-devtools-runner-') && fs.statSync(path.join(dir, name)).isDirectory());
    const canDownload = typeof WebSocket !== 'undefined';
    const {stdout} = await run('success.json', 'table {"name":"Empty","columns":[]}' + (canDownload ? ' then download Export' : ''));
    assert.doesNotMatch(stdout, /remain open|Reconnect with/);
    const report = JSON.parse(fs.readFileSync(path.join(dir, 'success.json'), 'utf8'));
    assert.equal(report.connection.headless, true);
    assert.equal(report.steps[1].output.count, 0);
    if (canDownload) assert.equal(fs.readFileSync(report.steps[2].output.path, 'utf8'), 'id\n123');
    assert.deepEqual(profiles(), []);
    await assert.rejects(run('failure.json', 'expect title missing-title'), {code: 1});
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'failure.json'), 'utf8')).status, 'failed');
    assert.deepEqual(profiles(), []);
    const dialogUrl = pathToFileURL(path.resolve(__dirname, '../fixtures/browser.html')).href;
    const pending = await run('dialog.json', 'open ' + dialogUrl + ' then click "Confirm dialog" then read page');
    assert.match(pending.stdout, /headless session will close/);
    assert.doesNotMatch(pending.stdout, /reconnect/i);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'dialog.json'), 'utf8')).status, 'awaiting-dialog');
    assert.deepEqual(profiles(), []);
});
