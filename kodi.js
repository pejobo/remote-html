// class for communication with KODI JSONRPC API over websocket (to prevent CORS issues)
class Kodi {

   constructor(url) {
      this.url = url;
      this.pendingRequests = new Map();
      this.id = 0;
      this.connected = false;
      this.eventHandler = null;
      this.onclose = null;
      this.artworkServer = null;
   }

   close() {
      try {
         this.connected = false;
         this.artworkServer = null;
         this.conn.close();
      } catch (error) {
         console.debug('ignoring error on  close', error);
      }
   }

   async connect() {
      return new Promise((resolve, reject) => {
         this.conn = new ProxyWebSocket(this.url);
         this.conn.onopen = () => {
            this.connected = true;
            this.conn.onclose = () => {
               this.connected = false;
               this.artworkServer = null;
               for (const { reject } of this.pendingRequests.values()) {
                  reject(new Error('Kodi connection closed'));
               }
               this.pendingRequests.clear();
               if (this.onclose) this.onclose();
            };
            resolve();
         };
         this.conn.onclose = () => reject(new Error('Connection closed'));
         this.conn.onerror = (err) => reject(new Error('Connection error'));
         this.conn.onmessage = async (evt) => this.handleMessage(evt.data);
      });
   }

   eventHandler(handler) {
      this.eventHandler = handler;
   }

   async handleMessage(msg) {
      const m = JSON.parse(msg);
      if (this.pendingRequests.has(m.id)) {
         const { resolve, reject } = this.pendingRequests.get(m.id);
         this.pendingRequests.delete(m.id);
         if (m.error) {
            const error = new Error(`Kodi request failed: ${m.error.message}`);
            error.code = m.error.code;
            reject(error);
         } else {
            resolve(m.result);
         }
      } else if (this.eventHandler) {
         await this.eventHandler(m);
      }
   }

   request(msg) {
      return new Promise((resolve, reject) => {
         const p = {
            type: 'request',
            id: this.genid(),
            payload: {},
            ...msg,
         };
         this.pendingRequests.set(p.id, { resolve, reject });
         this.conn.send(JSON.stringify(p));
      });
   }

   genid() {
      return String(this.id++);
   }

   async switchOnTv() {
      await this.executeAddon('script.scripter', { action: "execute&id=tv-on" });
   }

   async executeAddon(addonid, params) {
      return await this.request({ jsonrpc: "2.0", method: "Addons.ExecuteAddon", params: { addonid, params }, id: this.genid() });
   }

   async sendKey(name) {
      return await this.request({ jsonrpc: "2.0", method: "Input.ButtonEvent", params: { button: name, keymap: "KB" }, id: this.genid() });
   }

   async sendText(s) {
      return await this.request({ jsonrpc: "2.0", method: "Input.SendText", params: { text: s }, id: this.genid() });
   }

   async getPlayerInfos(type) {
      // var data = await this.request({jsonrpc: "2.0", method:"Player.GetItem", params: { playerid: 1, properties: ["title", "endtime", "duration", "starttime"]}, id: this.genid()});
      var data = await this.request({ jsonrpc: "2.0", method: "XBMC.GetInfoLabels", params: { "labels": ["player.title", "player.finishtime", "player.duration", "player.starttime"] }, id: this.genid() });
      if (!data["player.duration"] && !data["player.title"]) {
         return null;
      }
      Object.keys(data).forEach(key => {
         if (key.startsWith("player.")) {
            data[key.substring(7)] = data[key];
            delete (data[key]);
         }
      });
      return data;
   }

   async getPlayback() {
      const players = await this.request({ jsonrpc: '2.0', method: 'Player.GetActivePlayers' });
      const player = players.find(entry => entry.type === 'video') || players.find(entry => entry.type === 'audio');
      if (!player) return null;
      const [properties, result, playerInfo] = await Promise.all([
         this.request({
            jsonrpc: '2.0',
            method: 'Player.GetProperties',
            params: { playerid: player.playerid, properties: ['speed', 'time', 'totaltime', 'canseek', 'live'] }
         }),
         this.request({
            jsonrpc: '2.0',
            method: 'Player.GetItem',
            params: { playerid: player.playerid, properties: ['title', 'plot', 'description', 'duration', 'channeltype', 'thumbnail'] }
         }),
         this.getPlayerInfos().catch(() => {
            console.warn('Kodi player title could not be loaded');
            return null;
         })
      ]);
      return { playerId: player.playerid, type: player.type, ...properties, item: result.item, playerTitle: playerInfo?.title };
   }

   async getArtworkUrl(thumbnail) {
      let decoded = thumbnail;
      while (true) {
         if (/\b(?!image:)[a-z][a-z0-9+.-]*:\/\/[^/?#]*@/i.test(decoded)) {
            throw new Error('Kodi artwork path contains credentials');
         }
         const next = decoded.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
         if (next === decoded) break;
         decoded = next;
      }
      if (!this.artworkServer) {
         const request = this.getArtworkServer().catch(error => {
            if (this.artworkServer === request) this.artworkServer = null;
            throw error;
         });
         this.artworkServer = request;
      }
      const server = await this.artworkServer;
      return new URL(`image/${encodeURIComponent(thumbnail)}`, server).href;
   }

   async getArtworkServer() {
      const setting = name => this.request({
         jsonrpc: '2.0',
         method: 'Settings.GetSettingValue',
         params: { setting: name }
      });
      const enabled = await setting('services.webserver');
      if (enabled.value !== true) throw new Error('Kodi HTTP server is disabled');
      const port = await setting('services.webserverport');
      if (!Number.isInteger(port.value) || port.value < 1 || port.value > 65535) {
         throw new Error('Invalid Kodi HTTP server port');
      }
      let secure;
      try {
         const ssl = await setting('services.webserverssl');
         if (typeof ssl.value !== 'boolean') throw new Error('Invalid Kodi HTTP TLS setting');
         secure = ssl.value;
      } catch (error) {
         if (error.code !== -32602) throw error;
         secure = false;
      }
      const websocket = new URL(this.url);
      if (websocket.protocol !== 'ws:' && websocket.protocol !== 'wss:') {
         throw new Error('Invalid Kodi WebSocket URL');
      }
      return `${secure ? 'https:' : 'http:'}//${websocket.hostname}:${port.value}/`;
   }

   async setFullscreen() {
      return await this.request({ jsonrpc: '2.0', method: 'GUI.SetFullscreen', params: { fullscreen: true } });
   }

   async playPause(playerId, play) {
      return await this.request({ jsonrpc: '2.0', method: 'Player.PlayPause', params: { playerid: playerId, play } });
   }

   async stopPlayer(playerId) {
      return await this.request({ jsonrpc: '2.0', method: 'Player.Stop', params: { playerid: playerId } });
   }

   async seek(playerId, hours, minutes, seconds = 0) {
      return await this.request({
         jsonrpc: '2.0',
         method: 'Player.Seek',
         params: { playerid: playerId, value: { time: { hours, minutes, seconds, milliseconds: 0 } } }
      });
   }

   isConnected() {
      return this.connected && !!this.conn?.isConnected();
   }
}
