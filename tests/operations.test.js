const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {ChromeMcpCli} = require('../scripts/chrome-devtools-runner');

test('parse table and file commands including embedded separators', () => {
    const cli = new ChromeMcpCli({tools: []});
    assert.deepEqual(cli.parseInstruction('table {"where":{"詳細":"A then B、C"}} then upload "File input" "a and b.csv" then download "Export CSV"'), [
        {type:'table',query:{where:{詳細:'A then B、C'}}},
        {type:'upload',selector:'File input',file:path.resolve('a and b.csv')},
        {type:'download',selector:'Export CSV'},
    ]);
    for (const invalid of ['table null', 'table {"emptyText":" "}', 'table {"emptyText":true}','table {"where":[]}', 'table {"one":"true"}', 'table {"column":[]}', 'table {"columns":[1]}', 'upload File']) {
        assert.throws(() => cli.parseInstruction(invalid));
    }
});

test('existing session cannot change download settings or click', async () => {
    const cli = new ChromeMcpCli({tools: []}, {browserUrl:'http://127.0.0.1:9222'});
    cli.ensureSelectedPageContext = async () => {};
    await assert.rejects(cli.executeInstruction('download Export'), /isolated Chrome/);
});

for (const [state, code] of [['canceled','DOWNLOAD_CANCELED'], ['completed','DOWNLOAD_SAVE_FAILED'], ['inProgress','DOWNLOAD_TIMEOUT']]) {
    test('download reports ' + code + ' and restores browser settings', async t => {
        const {download} = require('../scripts/download');
        let socket;
        const changes = [];
        class FakeSocket extends EventTarget {
            static OPEN = 1;
            readyState = 1;
            constructor() {
                super();
                socket = this;
                queueMicrotask(() => this.dispatchEvent(new Event('open')));
            }
            send(data) {
                const {id, method, params} = JSON.parse(data);
                if (method === 'Browser.setDownloadBehavior') changes.push(params.behavior);
                this.emit({id, result:{targetInfos:[{type:'page', url:'about:blank', targetId:'tab'}]}});
            }
            emit(data) {
                this.dispatchEvent(Object.assign(new Event('message'), {data:JSON.stringify(data)}));
            }
            close() { this.readyState = 3; }
        }
        const original = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
        Object.defineProperty(globalThis, 'WebSocket', {value:FakeSocket, configurable:true});
        t.after(() => {
            if (original) Object.defineProperty(globalThis, 'WebSocket', original);
            else delete globalThis.WebSocket;
        });
        await assert.rejects(download('mock', 'about:blank', async () => {
            socket.emit({method:'Browser.downloadWillBegin',params:{frameId:'tab',guid:'abc'}});
            socket.emit({method:'Browser.downloadProgress',params:{guid:'def',state:'completed'}});
            socket.emit({method:'Browser.downloadProgress',params:{guid:'abc',state}});
        }, 50), {code});
        assert.deepEqual(changes, ['allowAndName','default']);
        assert.equal(socket.readyState, 3);
    });
}
