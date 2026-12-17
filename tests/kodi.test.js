const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

let socket;
class FakeProxyWebSocket {
   constructor() {
      socket = this;
   }
   isConnected() {
      return true;
   }
   send() {}
}

const source = fs.readFileSync(path.join(__dirname, '..', 'kodi.js'), 'utf8');
const Kodi = vm.runInNewContext(`${source}\nKodi`, { ProxyWebSocket: FakeProxyWebSocket, URL });

test('playback uses the active video player and retrieves its state and metadata', async () => {
   const client = new Kodi('');
   const requests = [];
   client.request = async request => {
      requests.push(request);
      if (request.method === 'Player.GetActivePlayers') {
         return [{ playerid: 4, type: 'audio' }, { playerid: 7, type: 'video' }];
      }
      if (request.method === 'Player.GetProperties') return { speed: 0, canseek: true };
      if (request.method === 'Player.GetItem') return { item: { title: 'master.m3u8', plot: 'Description' } };
      if (request.method === 'XBMC.GetInfoLabels') return { 'player.title': 'ZDF', 'player.duration': '03:00:00' };
      throw new Error('Unexpected request');
   };

   const playback = await client.getPlayback();

   assert.equal(playback.playerId, 7);
   assert.equal(playback.speed, 0);
   assert.equal(playback.item.plot, 'Description');
   assert.equal(playback.item.title, 'master.m3u8');
   assert.equal(playback.playerTitle, 'ZDF');
   assert.equal(requests[1].params.playerid, 7);
   assert.ok(requests[1].params.properties.includes('live'));
   assert.equal(requests[2].params.playerid, 7);
   assert.ok(requests[2].params.properties.includes('thumbnail'));
   assert.ok(requests[3].params.labels.includes('player.title'));
});

test('keeps item metadata when Kodi does not provide a player title', async () => {
   const client = new Kodi('');
   client.request = async request => {
      if (request.method === 'Player.GetActivePlayers') return [{ playerid: 1, type: 'video' }];
      if (request.method === 'Player.GetProperties') return { speed: 1 };
      if (request.method === 'Player.GetItem') return { item: { title: 'Video' } };
      if (request.method === 'XBMC.GetInfoLabels') return { 'player.title': '', 'player.duration': '' };
      throw new Error('Unexpected request');
   };

   const playback = await client.getPlayback();

   assert.equal(playback.playerTitle, undefined);
   assert.equal(playback.item.title, 'Video');
});

test('keeps playback available and warns when the optional player title request fails', async () => {
   const warnings = [];
   const KodiWithWarnings = vm.runInNewContext(`${source}\nKodi`, {
      ProxyWebSocket: FakeProxyWebSocket, URL, console: { warn: message => warnings.push(message) }
   });
   const client = new KodiWithWarnings('');
   client.request = async request => {
      if (request.method === 'Player.GetActivePlayers') return [{ playerid: 1, type: 'video' }];
      if (request.method === 'Player.GetProperties') return { speed: 1 };
      if (request.method === 'Player.GetItem') return { item: { title: 'Video' } };
      throw new Error('Info labels unavailable');
   };

   const playback = await client.getPlayback();

   assert.equal(playback.item.title, 'Video');
   assert.equal(playback.playerTitle, undefined);
   assert.deepEqual(warnings, ['Kodi player title could not be loaded']);
});

test('discovers and caches the Kodi HTTP server for encoded artwork', async () => {
   const client = new Kodi('ws://kodi.example:9090/jsonrpc');
   const requests = [];
   client.request = async request => {
      requests.push(request.params.setting);
      return { value: {
         'services.webserver': true,
         'services.webserverport': 8888,
         'services.webserverssl': true
      }[request.params.setting] };
   };

   const first = await client.getArtworkUrl('image://some%2fpath/');
   const second = await client.getArtworkUrl('image://other/');

   assert.equal(first, 'https://kodi.example:8888/image/image%3A%2F%2Fsome%252fpath%2F');
   assert.equal(second, 'https://kodi.example:8888/image/image%3A%2F%2Fother%2F');
   assert.deepEqual(requests, ['services.webserver', 'services.webserverport', 'services.webserverssl']);
});

test('uses HTTP when Kodi does not expose an unsupported TLS setting', async () => {
   const client = new Kodi('ws://kodi.example:9090/jsonrpc');
   client.request = async request => {
      if (request.params.setting === 'services.webserverssl') {
         const error = new Error('Invalid params');
         error.code = -32602;
         throw error;
      }
      return { value: request.params.setting === 'services.webserver' ? true : 8080 };
   };

   assert.equal(await client.getArtworkUrl('image://art/'), 'http://kodi.example:8080/image/image%3A%2F%2Fart%2F');
});

test('reports when the Kodi HTTP server is disabled', async () => {
   const client = new Kodi('ws://kodi.example:9090/jsonrpc');
   client.request = async () => ({ value: false });

   await assert.rejects(client.getArtworkUrl('image://art/'), /HTTP server is disabled/);
});

test('does not downgrade to HTTP when the TLS setting fails for another reason', async () => {
   const client = new Kodi('ws://kodi.example:9090/jsonrpc');
   client.request = async request => {
      if (request.params.setting === 'services.webserverssl') throw new Error('Permission denied');
      return { value: request.params.setting === 'services.webserver' ? true : 8080 };
   };

   await assert.rejects(client.getArtworkUrl('image://art/'), /Permission denied/);
});

test('rejects artwork paths containing embedded credentials', async () => {
   const client = new Kodi('ws://kodi.example:9090/jsonrpc');

   await assert.rejects(client.getArtworkUrl('image://smb%3A%2F%2Fuser%3Apass%40host%2Fimage/'), /contains credentials/);
});

test('playback is absent when no audio or video player is active', async () => {
   const client = new Kodi('');
   client.request = async () => [{ playerid: 2, type: 'picture' }];
   assert.equal(await client.getPlayback(), null);
});

test('seeking sends an absolute time to the selected player', async () => {
   const client = new Kodi('');
   client.request = async request => request;

   const request = await client.seek(7, 2, 15);

   assert.equal(request.method, 'Player.Seek');
   assert.deepEqual(JSON.parse(JSON.stringify(request.params)), {
      playerid: 7,
      value: { time: { hours: 2, minutes: 15, seconds: 0, milliseconds: 0 } }
   });
});

test('seeking can include seconds in the Kodi time value', async () => {
   const client = new Kodi('');
   client.request = async request => request;

   const request = await client.seek(7, 2, 38, 55);

   assert.deepEqual(JSON.parse(JSON.stringify(request.params)), {
      playerid: 7,
      value: { time: { hours: 2, minutes: 38, seconds: 55, milliseconds: 0 } }
   });
});

test('JSON-RPC errors reject pending requests', async () => {
   const client = new Kodi('');
   let sent;
   client.conn = { send: message => { sent = JSON.parse(message); } };
   const pending = client.request({ jsonrpc: '2.0', method: 'Player.Seek' });

   client.handleMessage(JSON.stringify({ id: sent.id, error: { code: -32602, message: 'Invalid params' } }));

   await assert.rejects(pending, /Invalid params/);
});

test('connection state tracks socket readiness and rejects requests on disconnect', async () => {
   const client = new Kodi('');
   const connecting = client.connect();
   assert.equal(client.isConnected(), false);
   socket.onopen();
   await connecting;
   assert.equal(client.isConnected(), true);
   const pending = client.request({ jsonrpc: '2.0', method: 'Player.GetActivePlayers' });

   socket.onclose();

   assert.equal(client.isConnected(), false);
   await assert.rejects(pending, /connection closed/);
});
