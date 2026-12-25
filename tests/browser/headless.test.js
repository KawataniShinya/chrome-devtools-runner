const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {spawn, execFile} = require('node:child_process');
const runFile = require('node:util').promisify(execFile);
const {once} = require('node:events');
const {setTimeout: delay} = require('node:timers/promises');
const {parseArgs, prepareRuntime} = require('../../scripts/chrome-devtools-runner');
const runner = path.resolve(__dirname, '../../scripts/chrome-devtools-runner.js');
const url = pathToFileURL(path.resolve(__dirname, '../fixtures/operations.html')).href;

function workspace(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-headless-test-'));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    const env = {...process.env, TMPDIR: dir, TMP: dir, TEMP: dir};
    for (const key of ['DISPLAY', 'WAYLAND_DISPLAY', 'MCP_SERVER_COMMAND', 'CHROME_USER_DATA_DIR']) delete env[key];
    const profiles = () => fs.readdirSync(dir).filter(name => name.startsWith('chrome-devtools-runner-'));
    return {dir, env, profiles};
}

test('headless CLI runs without a display and cleans up on success and failure', {timeout: 90000}, async t => {
    const {dir, env, profiles} = workspace(t);
    const run = (name, instruction) => runFile(process.execPath, [
        runner, '--headless', '--output', path.join(dir, name), 'open ' + url + ' then ' + instruction,
    ], {env, timeout: 35000});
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

test('a log setup error removes the fresh profile before Chrome starts', async t => {
    const {dir, env, profiles} = workspace(t);
    await assert.rejects(runFile(process.execPath, [runner, '--headless', '--chrome-log-file', dir, 'title'], {env}),
        error => error.code === 1 && /EISDIR|EACCES|EPERM/.test(error.stderr));
    assert.deepEqual(profiles(), []);
});

test('headless interruption preserves unrelated Chrome, reports and completed downloads', {
    skip: process.platform === 'win32', timeout: 120000,
}, async t => {
    const existing = await prepareRuntime(parseArgs(['--headless', 'title']));
    t.after(existing.cleanup);
    for (const [signal, group] of [['SIGINT', false], ['SIGTERM', false], ['SIGINT', true]]) {
        await t.test(group ? 'Ctrl+C (process group)' : signal, async t => {
            const {dir, env, profiles} = workspace(t);
            const reportPath = path.join(dir, 'report.json');
            const read = () => JSON.parse(fs.readFileSync(reportPath, 'utf8'));
            // Record only the Chrome launched by this test. exec preserves its PID.
            const wrapper = path.join(dir, 'chrome');
            env.REAL_CHROME = env.CHROME_PATH || (process.platform === 'darwin'
                ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : env.CHROME_BIN || 'google-chrome');
            env.PID_FILE = path.join(dir, 'chrome.pid');
            fs.writeFileSync(wrapper, '#!/bin/sh\necho $$ > "$PID_FILE"\nexec "$REAL_CHROME" "$@"\n', {mode: 0o700});
            const canDownload = typeof WebSocket !== 'undefined';
            const steps = 'open ' + url + (canDownload ? ' then download Export' : '');
            const child = spawn(process.execPath, [runner, '--headless', '--chrome-path', wrapper,
                '--output', reportPath, steps + ' then wait missingPR13check then title'], {env, detached: true});
            const closed = once(child, 'close');
            let log = '';
            child.stderr.on('data', chunk => { log += chunk; });
            const ready = new Promise(resolve => {
                child.stdout.on('data', chunk => {
                    log += chunk;
                    if (log.includes(canDownload ? 'succeeded download' : 'succeeded open')) resolve(true);
                });
            });
            t.after(() => {
                if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid, 'SIGKILL');
            });
            assert.ok(await Promise.race([ready, closed.then(() => false), delay(30000, false, {ref: false})]), log);
            const pid = Number(fs.readFileSync(env.PID_FILE, 'utf8'));
            process.kill(pid, 0);
            assert.equal(profiles().length, 1);
            await delay(150);
            process.kill(group ? -child.pid : child.pid, signal);
            const exit = await Promise.race([closed, delay(8000, null, {ref: false})]);
            assert.deepEqual(exit, [signal === 'SIGINT' ? 130 : 143, null], log);
            assert.throws(() => process.kill(pid, 0), {code: 'ESRCH'});
            assert.deepEqual(profiles(), []);
            const report = read();
            assert.equal(report.status, 'interrupted');
            assert.equal(report.signal, signal);
            assert.equal(report.steps[0].status, 'succeeded');
            assert.equal(report.steps.at(-1).status, 'interrupted');
            assert.ok(!report.steps.some(step => step.action.type === 'title'));
            if (canDownload) assert.equal(fs.readFileSync(report.steps[1].output.path, 'utf8'), 'id\n123');
            assert.equal((await fetch(existing.browserUrl + '/json/version')).status, 200);
        });
    }
});
