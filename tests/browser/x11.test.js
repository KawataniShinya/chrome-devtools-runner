const test = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync, spawn} = require('node:child_process');
const {setTimeout: delay} = require('node:timers/promises');
const {parseArgs, prepareRuntime, McpStdioClient, ChromeMcpCli} = require('../../scripts/chrome-devtools-runner');

function read(command, ...args) {
    return execFileSync(command, args, {encoding: 'utf8', timeout: 2000, env: {...process.env, LC_ALL: 'C'}});
}

function stack() {
    return read('xprop', '-root', '_NET_CLIENT_LIST_STACKING').match(/0x[0-9a-f]+/gi) || [];
}

function active() {
    return read('xprop', '-root', '_NET_ACTIVE_WINDOW').match(/0x[0-9a-f]+/i)?.[0];
}

function bounds(id) {
    const info = read('xwininfo', '-id', id);
    assert.match(info, /Map State: IsViewable/);
    const field = name => Number(info.match(new RegExp(name + ':\\s+(-?\\d+)'))[1]);
    const x = field('Absolute upper-left X');
    const y = field('Absolute upper-left Y');
    return {x, y, right: x + field('Width'), bottom: y + field('Height')};
}

// Use only on a disposable X display. The marker is deliberately made active.
test('X11 keeps the overlapping marker active and above isolated Chrome', {
    skip: process.platform !== 'linux' || process.env.RUNNER_TEST_X11 !== '1', timeout: 45000,
}, async t => {
    const marker = spawn('xmessage', ['-bg', 'red', '-geometry', '640x480+30+30', 'Runner work window']);
    t.after(() => marker.kill());
    for (let i = 0; i < 60 && (!active() || !stack().includes(active())); i++) await delay(50);
    const work = active();
    assert.deepEqual(stack(), [work], 'Use a clean virtual display with a window manager');
    assert.match(read('xprop', '-id', work, 'WM_CLASS'), /xmessage/i);

    // Allow slow CI hosts to publish DevToolsActivePort before checking focus.
    const runtime = await prepareRuntime(parseArgs(['--cdp-startup-timeout', '30000', 'title']));
    t.after(() => process.kill(runtime.chromePid, 'SIGTERM'));
    function verify(stage) {
        const order = stack();
        const chrome = order.find(id => read('xprop', '-id', id, '_NET_WM_PID').trim().endsWith('= ' + runtime.chromePid));
        assert.ok(chrome && order.includes(work), 'Both windows must be managed');
        const a = bounds(work), b = bounds(chrome);
        assert.ok(a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom, 'Windows must overlap');
        const focused = active() === work;
        const visible = order.indexOf(work) > order.indexOf(chrome);
        t.diagnostic(`${stage}: work window active=${focused}, above Chrome=${visible}`);
        assert.ok(focused, 'Input focus moved');
        assert.ok(visible, 'Chrome covered the work window');
    }
    verify('startup');
    const client = new McpStdioClient({command: runtime.serverCommand + ' --no-usage-statistics --no-performance-crux'});
    try {
        await client.start();
        const cli = new ChromeMcpCli(client, {requireExplicitTab: true});
        await cli.initializeSession();
        await cli.executeInstruction('switch tab about:blank then title');
        verify('reconnect and select');
    } finally {
        await client.close();
    }
});
