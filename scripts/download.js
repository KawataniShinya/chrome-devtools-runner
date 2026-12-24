'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {once} = require('node:events');

function failure(code, message) {
    return Object.assign(new Error(message), {code});
}

// A fresh browser connection is scoped to one operation. Never change download
// preferences on the user's existing browser.
async function download(endpoint, url, click, timeout = 30000) {
    if (typeof WebSocket === 'undefined') throw new Error('Download requires Node.js 22+ with WebSocket');
    const socket = new WebSocket(endpoint);
    let sequence = 0;
    async function send(method, params = {}) {
        const id = ++sequence;
        return new Promise((resolve, reject) => {
            const finish = (error, value) => {
                clearTimeout(timer);
                socket.removeEventListener('message', receive);
                if (error) reject(error);
                else resolve(value);
            };
            const receive = event => {
                const response = JSON.parse(event.data);
                if (response.id === id) finish(response.error && new Error(response.error.message), response.result);
            };
            const timer = setTimeout(() => finish(new Error('CDP timeout: ' + method)), 5000);
            socket.addEventListener('message', receive);
            socket.send(JSON.stringify({id, method, params}));
        });
    }
    let dir, timer, configured = false;
    try {
        await once(socket, 'open', {signal: AbortSignal.timeout(5000)});
        const {targetInfos} = await send('Target.getTargets');
        const pages = targetInfos.filter(t => t.type === 'page' && t.url === url);
        if (pages.length !== 1) throw new Error('Download requires one tab at the selected URL');
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-download-'));
        await send('Browser.setDownloadBehavior', {behavior:'allowAndName', downloadPath:dir, eventsEnabled:true});
        configured = true;
        let item, ambiguous = false;
        const done = new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(failure('DOWNLOAD_TIMEOUT', 'Download timed out')), timeout);
            socket.addEventListener('close', () => reject(new Error('Chrome disconnected during download')));
            socket.addEventListener('message', event => {
                const {method, params} = JSON.parse(event.data);
                if (method === 'Browser.downloadWillBegin' && params.frameId === pages[0].targetId) {
                    if (item) {
                        ambiguous = true;
                        reject(new Error('Multiple downloads from the selected frame'));
                    }
                    item = params;
                }
                if (method !== 'Browser.downloadProgress' || !item || params.guid !== item.guid) return;
                if (params.state === 'canceled') reject(failure('DOWNLOAD_CANCELED', 'Chrome canceled the download'));
                if (params.state === 'completed') resolve(item);
            });
        });
        const [completed] = await Promise.all([done, click()]);
        if (ambiguous) throw new Error('Multiple downloads from the selected frame');
        // The browser-suggested filename is untrusted. Only use the GUID on disk.
        if (!/^[a-f0-9-]+$/i.test(completed.guid)) throw new Error('Invalid download GUID');
        const file = path.join(dir, completed.guid);
        const stat = fs.lstatSync(file, {throwIfNoEntry:false});
        if (!stat?.isFile()) throw failure('DOWNLOAD_SAVE_FAILED', 'Completed file missing or invalid');
        return {name:completed.suggestedFilename, path:file, bytes:stat.size};
    } finally {
        clearTimeout(timer);
        try {
            if (configured && socket.readyState === WebSocket.OPEN) {
                await send('Browser.setDownloadBehavior', {behavior:'default', eventsEnabled:false});
            }
        } finally {
            socket.close();
            if (dir) {
                try { fs.rmdirSync(dir); } catch { /* Keep completed or partial downloads. */ }
            }
        }
    }
}

module.exports = {download};
