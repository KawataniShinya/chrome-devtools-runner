const test = require('node:test');
const assert = require('node:assert/strict');
const {parseArgs, buildServerCommand, ChromeMcpCli} = require('../scripts/chrome-devtools-runner');

test('default and isolated modes launch a fresh Chrome; existing mode is explicit', () => {
    assert.equal(parseArgs(['list tabs']).browserMode, 'isolated');
    const defaultCommand = buildServerCommand(parseArgs(['list tabs']));
    assert.match(defaultCommand, / --isolated$/);
    assert.doesNotMatch(defaultCommand, /autoConnect|browserUrl|wsEndpoint/);
    assert.match(buildServerCommand(parseArgs(['--existing', 'list tabs'])), / --autoConnect$/);
    const isolated = buildServerCommand(parseArgs(['--isolated', 'list tabs']));
    assert.match(isolated, / --isolated$/);
    assert.doesNotMatch(isolated, /autoConnect|browserUrl/);
    const explicit = buildServerCommand(parseArgs(['--browser-url', 'http://127.0.0.1:9222', 'list tabs']));
    assert.match(explicit, /--browserUrl/);
    assert.doesNotMatch(explicit, /autoConnect|isolated/);
    assert.equal(parseArgs(['--ensure-cdp', 'list tabs']).browserMode, 'ensure-cdp');
    assert.equal(parseArgs(['--server-command', 'mock', 'list tabs']).browserMode, 'custom');
});
for (const args of [
    ['--existing', '--isolated'], ['--existing', '--ensure-cdp'],
    ['--isolated', '--ensure-cdp'], ['--isolated', '--browser-url', 'http://localhost:9222'],
    ['--existing', '--server-command', 'mock'], ['--isolated', '--server-command', 'mock'],
    ['--existing', '--chrome-user-data-dir', '/tmp/profile'], ['--isolated', '--reuse-chrome-profile'],
]) {
    test(`conflicting connection options fail: ${args.join(' ')}`, () => assert.throws(() => parseArgs(args)));
}
function existingCli() {
    const calls = [];
    const cli = new ChromeMcpCli({tools: [], callTool: async () => {}}, {requireExplicitTab: true});
    cli.listPages = async () => [{pageId: 1, index: 1, selected: true, title: 'One', url: 'https://example.test/one'}, {pageId: 2, index: 2, title: 'Two', url: 'https://example.test/two'}];
    cli.selectPage = async (page, bringToFront) => { calls.push({pageId: page.pageId, bringToFront}); cli.currentPageId = page.pageId; };
    cli.waitForSelectedPage = async () => {};
    return {cli, calls};
}
test('connection lists tabs without automatically selecting one', async () => {
    const {cli, calls} = existingCli();
    assert.match(await cli.initializeSession(), /One/);
    assert.deepEqual(calls, []);
    assert.equal(cli.currentPageId, null);
});
test('unselected existing browser rejects reads and mutations before any diagnostic calls', async () => {
    const {cli, calls} = existingCli();
    cli.enrichError = () => assert.fail('must not inspect an unselected page');
    for (const type of ['read-page', 'click', 'submit', 'open', 'close-tab', 'eval', 'dialog']) {
        await assert.rejects(cli.executeAction({type}), /explicitly selected tab/);
    }
    assert.deepEqual(calls, []);
});
test('exact URL selects a target, duplicate URLs and positional aliases do not', async () => {
    const {cli, calls} = existingCli();
    for (const target of ['current', 'first', 'last', 'example.test']) await assert.rejects(cli.switchTab(target));
    assert.deepEqual(calls, []);
    await cli.switchTab('https://example.test/one');
    assert.deepEqual(calls, [{pageId: 1, bringToFront: false}]);
    assert.equal(cli.explicitTabSelected, true);
    assert.equal(cli.currentPageId, 1);
    cli.listPages = async () => [{pageId: 1, url: 'https://example.test/duplicate'}, {pageId: 2, url: 'https://example.test/duplicate'}];
    await assert.rejects(cli.switchTab('https://example.test/duplicate'), /Multiple tabs/);
    assert.equal(calls.length, 1);
});
test('failed navigation in an existing browser never retries on another tab', async () => {
    const {cli} = existingCli();
    cli.explicitTabSelected = true;
    cli.currentPageId = 1;
    cli.ensureSelectedPageContext = async () => {};
    cli.requireTool = () => 'navigate_page';
    let calls = 0;
    cli.callTool = async () => { calls++; throw new Error('navigation failed'); };
    await assert.rejects(cli.openPage('https://example.test/next'), /navigation failed/);
    assert.equal(calls, 1);
    assert.equal(cli.currentPageId, 1);
});

test('new tab in an existing browser requires a fresh explicit selection', async () => {
    const {cli} = existingCli();
    cli.explicitTabSelected = true;
    cli.currentPageId = 1;
    cli.requireTool = () => 'new_page';
    const calls = [];
    cli.callTool = async (name, args) => { calls.push({name, args}); };
    cli.autoSelectPageContext = () => assert.fail('must not auto-select');
    await cli.openNewTab('https://example.test/new');
    assert.equal(cli.explicitTabSelected, false);
    assert.equal(cli.currentPageId, null);
    assert.deepEqual(calls, [{name: 'new_page', args: {url: 'https://example.test/new', background: true}}]);
    await assert.rejects(cli.executeAction({type: 'title'}), /explicitly selected tab/);
});
test('failed tab selection does not read diagnostics from an unselected page', async () => {
    const {cli} = existingCli();
    cli.enrichError = () => assert.fail('must not inspect another page');
    await assert.rejects(cli.executeAction({type: 'switch-tab', target: 'current'}), /exact URL or ID/);
});

for (const [status, body, expected] of [
    [200, {webSocketDebuggerUrl: 'ws://127.0.0.1:1234/devtools/browser/test'}, 'http'],
    [404, '', 'approval'],
    [200, {}, 'autoConnect'],
]) {
    test(`existing mode discovers ${expected} without starting Chrome`, async () => {
        const http = require('node:http');
        const {prepareRuntime} = require('../scripts/chrome-devtools-runner');
        const server = http.createServer((req, res) => { res.writeHead(status); res.end(JSON.stringify(body)); });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        try {
            const port = server.address().port;
            const runtime = await prepareRuntime(parseArgs(['--existing', '--cdp-port', String(port), 'list tabs']));
            if (expected === 'http') {
                assert.equal(runtime.browserUrl, `http://127.0.0.1:${port}`);
                assert.match(runtime.serverCommand, /--browserUrl/);
                assert.doesNotMatch(runtime.serverCommand, /--autoConnect|--wsEndpoint/);
            } else if (expected === 'approval') {
                assert.equal(runtime.wsEndpoint, `ws://127.0.0.1:${port}/devtools/browser`);
                assert.match(runtime.serverCommand, /--wsEndpoint/);
                assert.doesNotMatch(runtime.serverCommand, /--autoConnect|--browserUrl/);
            } else {
                assert.match(runtime.serverCommand, /--autoConnect/);
            }
            assert.equal(runtime.ensureCdp, false);
        } finally { await new Promise(resolve => server.close(resolve)); }
    });
}
test('explicit websocket bypasses detection and conflicting launch modes fail', async () => {
    const {prepareRuntime} = require('../scripts/chrome-devtools-runner');
    const endpoint = 'ws://127.0.0.1:9222/devtools/browser';
    const runtime = await prepareRuntime(parseArgs(['--ws-endpoint', endpoint, 'list tabs']));
    assert.equal(runtime.browserMode, 'existing');
    assert.match(runtime.serverCommand, /--wsEndpoint/);
    assert.doesNotMatch(runtime.serverCommand, /--autoConnect|--browserUrl/);
    for (const flags of [['--isolated'], ['--ensure-cdp'], ['--browser-url', 'http://localhost:9222'], ['--server-command', 'mock']]) {
        assert.throws(() => parseArgs(['--ws-endpoint', endpoint, ...flags]));
    }
    assert.throws(() => parseArgs(['--ws-endpoint', 'https://example.test']));
});

test('foreground is an explicit, valueless option', () => {
    assert.equal(parseArgs(['title']).foreground, false);
    assert.equal(parseArgs(['--foreground', 'title']).foreground, true);
    assert.throws(() => parseArgs(['--foreground=false', 'title']), /does not take a value/);
});

for (const foreground of [false, true]) {
    test(`startup and explicit tab actions honor foreground=${foreground}`, async () => {
        const {buildChromeLaunchArgs} = require('../scripts/chrome-devtools-runner');
        const args = buildChromeLaunchArgs({foreground, cdpPort: 0, userDataDir: '/tmp/test'});
        assert.equal(args.includes('--no-startup-window'), !foreground);
        assert.equal(args.includes('about:blank'), foreground);
        assert.ok(!args.some(arg => arg.startsWith('--headless')));
        const url = 'https://example.test/';
        for (const requireExplicitTab of [false, true]) {
            const calls = [];
            const cli = new ChromeMcpCli({
                tools: ['new_page', 'select_page', 'navigate_page', 'list_pages'].map(name => ({name})),
                callTool: async (name, params) => { calls.push([name, params]); },
            }, {foreground, requireExplicitTab});
            cli.listPages = async () => [{pageId: 1, selected: true, url}];
            cli.waitForPageSelectionChange = cli.listPages;
            await cli.switchTab('1');
            assert.deepEqual(calls.shift(), ['select_page', {pageId: 1, bringToFront: foreground}]);
            await cli.openPage(url);
            assert.equal(calls[0][1].bringToFront, foreground && !requireExplicitTab);
            assert.equal(calls[1][0], 'navigate_page');
            calls.length = 0;
            await cli.openNewTab(url);
            assert.deepEqual(calls.shift(), ['new_page', {url, background: !foreground}]);
            assert.ok(calls.every(([, params]) => !params.bringToFront));
            assert.equal(cli.explicitTabSelected, !requireExplicitTab);
        }
    });
}

test('background startup requests one visible inactive window and propagates CDP errors', async t => {
    const {WebSocketServer} = require('ws');
    const {once} = require('node:events');
    const {createBackgroundWindow} = require('../scripts/chrome-devtools-runner');
    const server = new WebSocketServer({host: '127.0.0.1', port: 0});
    t.after(() => server.close());
    await once(server, 'listening');
    const endpoint = `ws://127.0.0.1:${server.address().port}`;
    const requests = [];
    server.on('connection', socket => socket.on('message', data => {
        const request = JSON.parse(data);
        requests.push(request);
        socket.send(JSON.stringify({method: 'Target.targetCreated'}));
        const reply = requests.length === 1 ? {result: {targetId: 'page'}} : {error: {message: 'creation failed'}};
        socket.send(JSON.stringify({id: request.id, ...reply}));
    }));
    await createBackgroundWindow(endpoint, 2000);
    await assert.rejects(createBackgroundWindow(endpoint, 2000), /creation failed/);
    assert.equal(requests.length, 2);
    for (const request of requests) {
        assert.equal(request.method, 'Target.createTarget');
        assert.deepEqual(request.params, {url: 'about:blank', newWindow: true, background: true, focus: false});
    }
});

test('X11 lowering targets only the managed window of the launched PID', async () => {
    const {lowerIsolatedWindow} = require('../scripts/chrome-devtools-runner');
    const calls = [];
    const run = async (tool, args) => {
        calls.push([tool, ...args]);
        if (tool === 'xprop') return {stdout: 'window id # 0x100, 0xabc'};
        if (args[0] === 'id') return {stdout: '0x00000ABC\n0x00000DEF\n'};
    };
    assert.ok(await lowerIsolatedWindow(42, run));
    assert.deepEqual(calls, [
        ['xprop', '-root', '_NET_CLIENT_LIST_STACKING'],
        ['xdo', 'id', '-p', '42'],
        ['xdo', 'lower', '-p', '42', '0x00000ABC'],
    ]);
});

test('X11 lowering skips ambiguous windows, missing tools and invalid PIDs', async () => {
    const {lowerIsolatedWindow} = require('../scripts/chrome-devtools-runner');
    const calls = [];
    const run = async (tool, args) => {
        calls.push(args[0]);
        return {stdout: '0x01 0x02'};
    };
    assert.equal(await lowerIsolatedWindow(0, run), false);
    assert.equal(await lowerIsolatedWindow(42, run), false);
    assert.deepEqual(calls, ['-root', 'id']);
    assert.equal(await lowerIsolatedWindow(42, async () => { throw new Error('missing'); }), false);
});

test('headless is explicit, windowless and isolated', () => {
    const {buildChromeLaunchArgs} = require('../scripts/chrome-devtools-runner');
    assert.equal(parseArgs(['title']).headless, false);
    for (const opts of [[], ['--isolated']]) {
        const options = parseArgs([...opts, '--headless', 'title']);
        assert.equal(options.browserMode, 'isolated');
        assert.equal(options.headless, true);
        assert.match(buildServerCommand(options), / --isolated --headless/);
        const args = buildChromeLaunchArgs(options);
        assert.ok(args.includes('--headless=new'));
        assert.ok(args.includes('about:blank'));
        assert.ok(!args.includes('--no-startup-window'));
    }
    for (const extra of [
        ['--foreground'], ['--existing'], ['--ensure-cdp'], ['--server-command', 'mock'],
        ['--browser-url', 'http://localhost:9222'], ['--ws-endpoint', 'ws://localhost:9222/devtools/browser'],
        ['--chrome-user-data-dir', '/tmp/profile'], ['--reuse-chrome-profile'],
    ]) {
        assert.throws(() => parseArgs(['--headless', ...extra, 'title']));
    }
    assert.throws(() => parseArgs(['--headless=false', 'title']), /does not take a value/);
});
