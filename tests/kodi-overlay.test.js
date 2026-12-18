const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function createOverlay() {
   const elements = new Map();
   let now = Date.now();
   let nextTimerId = 0;
   const timers = new Map();
   class FakeDate extends Date {
      constructor(...args) {
         if (args.length) super(...args);
         else super(now);
      }
      static now() { return now; }
   }
   function createElement() {
      const classes = new Set();
      return {
            style: {},
            hidden: false,
            children: [],
            _textContent: '',
            get textContent() { return this.children.length ? this.children.map(child => child.textContent).join('') : this._textContent; },
            set textContent(value) { this._textContent = value; this.children = []; },
            value: '0',
            open: false,
            dataset: {},
            classList: {
               toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
               contains(name) { return classes.has(name); }
            },
            validity: { badInput: false },
            listeners: {},
            get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); },
            addEventListener(type, listener) { this.listeners[type] = listener; },
            setAttribute(name, value) { this[name] = value; },
            removeAttribute(name) { if (name === 'src') delete this.src; },
            showModal() { this.open = true; },
            close() { this.open = false; this.listeners.close?.(); },
            append(child) { this.children.push(child); },
            replaceChildren() { this.children = []; this._textContent = ''; },
            querySelector() { return element('summary'); }
      };
   }
   function element(id) {
      if (!elements.has(id)) {
         elements.set(id, createElement());
      }
      return elements.get(id);
   }
   const digits = Array.from({ length: 10 }, (_, digit) => {
      const button = element(`digit-${digit}`);
      button.dataset.seekDigit = String(digit);
      return button;
   });
   const document = {
      getElementById: element,
      createElement,
      querySelector: () => element('fieldset'),
      querySelectorAll: selector => selector === '[data-seek-digit]' ? digits : []
   };
   const windowListeners = {};
   const history = {
      state: null,
      pushState(state) { this.state = state; },
      back() { this.state = { overlay: 'kodi-functions-dialog' }; }
   };
   const calls = [];
   let state;
   const config = { channels: {} };
   const kodi = {
      isConnected: () => true,
      getPlayback: async () => state,
      seek: async (...args) => calls.push(args),
      getArtworkUrl: async thumbnail => `http://kodi.example/image/${encodeURIComponent(thumbnail)}`
   };
   const context = vm.createContext({
      document, kodi, config, history,
      window: { addEventListener(type, listener) { windowListeners[type] = listener; } },
      renderKodiPlot() {}, formatTime: () => '20:00', console,
      Date: FakeDate,
      setTimeout(callback) { const id = ++nextTimerId; timers.set(id, callback); return id; },
      clearTimeout(id) { timers.delete(id); }
   });
   element('kodi-functions-dialog').open = true;
   const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
   const channelStart = source.indexOf('function getChannel(name)');
   const channelEnd = source.indexOf('function buildChannelList', channelStart);
   assert.ok(channelStart !== -1 && channelEnd !== -1);
   vm.runInContext(source.slice(channelStart, channelEnd), context);
   const start = source.indexOf('let kodiPlayback = null;');
   const end = source.indexOf('async function handleKodiEvent', start);
   assert.ok(start !== -1 && end !== -1);
   vm.runInContext(source.slice(start, end), context);
   return {
      element,
      calls,
      kodi,
      config,
      ardSeekLeadSeconds: vm.runInContext('kodiArdSeekLeadSeconds', context),
      refreshEpg() {
         context.updateKodiSeekDefault();
         context.updateKodiSeekButton();
      },
      setTime(hours, minutes, seconds = 35) {
         now = new Date(2026, 0, 1, hours, minutes, seconds).getTime();
      },
      seekPosition(playback, target) {
         return JSON.parse(JSON.stringify(context.kodiSeekPosition(playback, target)));
      },
      runTimers() {
         const callbacks = [...timers.values()];
         timers.clear();
         callbacks.forEach(callback => callback());
      },
      render(playback) {
         state = playback;
         context.renderKodiPlayback(playback);
      },
      setPlayback(playback) {
         state = playback;
      },
      submit() {
         element('kodi-seek').listeners.submit({ preventDefault() {} });
      },
      async openSeek() {
         await element('kodi-seek-open').listeners.click();
      },
      enterDigits(digits) {
         for (const digit of digits) element(`digit-${digit}`).listeners.click();
      },
      digitBox(index) {
         return element('kodi-seek-display').children.filter(child => child.type === 'button')[index];
      },
      back() {
         history.back();
         windowListeners.popstate();
      }
   };
}

function playback(overrides = {}) {
   return {
      playerId: 7,
      speed: 1,
      canseek: true,
      time: { hours: 0, minutes: 0, seconds: 0, milliseconds: 0 },
      totaltime: { hours: 2, minutes: 0, seconds: 0, milliseconds: 0 },
      item: { title: 'Video' },
      ...overrides
   };
}

function ardPlayback(overrides = {}) {
   return playback({
      item: { title: 'Live', thumbnail: 'image://plugin.video.ardundzdf/art/' },
      totaltime: { hours: 3, minutes: 0, seconds: 0, milliseconds: 0 },
      ...overrides
   });
}

function expectedArdSeek(overlay, hours, minutes, seconds, maximumSeconds = Infinity) {
   const totalSeconds = Math.min(maximumSeconds, Math.max(0,
      hours * 3600 + minutes * 60 + seconds - overlay.ardSeekLeadSeconds));
   return [7, Math.floor(totalSeconds / 3600), Math.floor(totalSeconds / 60) % 60, totalSeconds % 60];
}

test('hides live channel duration and finish, then restores them for a video', () => {
   const overlay = createOverlay();
   overlay.render(playback({ live: true }));
   assert.equal(overlay.element('kodi-player-duration').hidden, true);
   assert.equal(overlay.element('kodi-player-finish').hidden, true);

   overlay.render(playback());
   assert.equal(overlay.element('kodi-player-duration').hidden, false);
   assert.equal(overlay.element('kodi-player-finish').hidden, false);
});

test('recognizes TV and radio channels as live without the player flag', () => {
   const overlay = createOverlay();
   for (const channeltype of ['tv', 'radio']) {
      overlay.render(playback({ item: { title: 'Channel', channeltype } }));
      assert.equal(overlay.element('kodi-player-duration').hidden, true);
      assert.equal(overlay.element('kodi-player-finish').hidden, true);
   }
});

test('shows playback controls only while playback is active', () => {
   const overlay = createOverlay();
   overlay.render(playback());
   assert.equal(overlay.element('kodi-player-buttons').hidden, false);

   overlay.render(null);
   assert.equal(overlay.element('kodi-player-buttons').hidden, true);
});

test('prefills elapsed progress and overwrites selected digits from left to right', async () => {
   const overlay = createOverlay();
   overlay.render(playback());
   overlay.setPlayback(playback({ time: { hours: 1, minutes: 23, seconds: 45, milliseconds: 0 } }));
   await overlay.openSeek();
   assert.equal(overlay.element('kodi-seek-display').textContent, '1:23');
   assert.equal(overlay.digitBox(0)['aria-pressed'], 'true');
   overlay.enterDigits('045');
   assert.equal(overlay.element('kodi-seek-display').textContent, '0:45');
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [[7, 0, 45, 0]]);
   overlay.render(playback({ time: { hours: 0, minutes: 48, seconds: 2, milliseconds: 0 } }));
   await overlay.openSeek();
   assert.equal(overlay.element('kodi-seek-display').textContent, '0:48');
});

test('selecting a digit overwrites only that digit and advances the highlight', async () => {
   const overlay = createOverlay();
   overlay.render(playback({ time: { hours: 1, minutes: 23, seconds: 0, milliseconds: 0 } }));
   await overlay.openSeek();
   overlay.digitBox(1).listeners.click();
   assert.equal(overlay.digitBox(1)['aria-pressed'], 'true');
   assert.equal(overlay.element('digit-6').disabled, true);
   overlay.enterDigits('4');
   assert.equal(overlay.element('kodi-seek-display').textContent, '1:43');
   assert.equal(overlay.digitBox(2)['aria-pressed'], 'true');
   assert.equal(overlay.element('digit-6').disabled, false);
   overlay.enterDigits('7');
   assert.equal(overlay.element('kodi-seek-display').textContent, '1:47');
   assert.equal(overlay.digitBox(2)['aria-pressed'], 'true');
});

test('uses one hour digit below ten hours and two digits at ten hours', async () => {
   for (const [totaltime, expected] of [
      [{ hours: 0, minutes: 59, seconds: 0, milliseconds: 0 }, '0:00'],
      [{ hours: 9, minutes: 59, seconds: 59, milliseconds: 999 }, '0:00'],
      [{ hours: 10, minutes: 0, seconds: 0, milliseconds: 0 }, '00:00']
   ]) {
      const overlay = createOverlay();
      overlay.render(playback({ totaltime }));
      await overlay.openSeek();
      assert.equal(overlay.element('kodi-seek-display').textContent, expected);
      assert.equal(overlay.element('kodi-seek-display').children.filter(child => child.type === 'button').length, expected.length - 1);
   }
});

test('keeps two hour digits for time-shift clock input below ten hours', async () => {
   const overlay = createOverlay();
   overlay.setTime(9, 20);
   overlay.config.channels.Live = { epg: [
      { start: new Date(2026, 0, 1, 9, 0), stop: new Date(2026, 0, 1, 10, 0) }
   ] };
   overlay.render(ardPlayback());
   await overlay.openSeek();
   assert.equal(overlay.element('kodi-seek-display').textContent, '09:00');
   assert.equal(overlay.element('kodi-seek-display').children.filter(child => child.type === 'button').length, 4);
});

test('does not silently truncate progress that exceeds the available hour digits', async () => {
   const overlay = createOverlay();
   overlay.render(playback({ time: { hours: 10, minutes: 0, seconds: 0, milliseconds: 0 } }));
   await overlay.openSeek();
   assert.equal(overlay.element('kodi-seek-display').textContent, '-:--');
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
});

test('resizes position digits when duration crosses ten hours while open', async () => {
   const overlay = createOverlay();
   const time = { hours: 1, minutes: 23, seconds: 0, milliseconds: 0 };
   overlay.render(playback({ time }));
   await overlay.openSeek();
   overlay.digitBox(1).listeners.click();
   overlay.render(playback({ time, totaltime: { hours: 10, minutes: 0, seconds: 0, milliseconds: 0 } }));
   assert.equal(overlay.element('kodi-seek-display').textContent, '01:23');
   assert.equal(overlay.digitBox(2)['aria-pressed'], 'true');
   overlay.render(playback({ time }));
   assert.equal(overlay.element('kodi-seek-display').textContent, '1:23');
   assert.equal(overlay.digitBox(1)['aria-pressed'], 'true');
});

test('does not truncate a selected position when duration falls below ten hours', async () => {
   const overlay = createOverlay();
   const time = { hours: 0, minutes: 0, seconds: 0, milliseconds: 0 };
   overlay.render(playback({ time, totaltime: { hours: 12, minutes: 0, seconds: 0, milliseconds: 0 } }));
   await overlay.openSeek();
   overlay.enterDigits('1015');
   overlay.render(playback({ time }));
   assert.equal(overlay.element('kodi-seek-display').textContent, '-:15');
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
});

test('supports long playback durations and rejects positions beyond the end', async () => {
   const overlay = createOverlay();
   overlay.render(playback({ totaltime: { hours: 120, minutes: 0, seconds: 0, milliseconds: 0 } }));
   await overlay.openSeek();
   overlay.enterDigits('12115');
   assert.equal(overlay.element('kodi-seek-display').textContent, '121:15');
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
   assert.equal(overlay.element('kodi-seek-display').classList.contains('is-invalid'), true);
   overlay.digitBox(1).listeners.click();
   overlay.enterDigits('00');
   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   assert.equal(overlay.element('kodi-seek-display').classList.contains('is-invalid'), false);
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [[7, 100, 15, 0]]);
});

test('only permits 0 through 5 in the tens-of-minutes box', async () => {
   const overlay = createOverlay();
   overlay.render(playback({ totaltime: { hours: 120, minutes: 0, seconds: 0, milliseconds: 0 } }));
   await overlay.openSeek();
   overlay.digitBox(3).listeners.click();
   for (let digit = 0; digit <= 9; digit++) {
      assert.equal(overlay.element(`digit-${digit}`).disabled, digit >= 6);
   }
   overlay.element('kodi-seek-dialog').listeners.keydown({ key: '7', preventDefault() {} });
   assert.equal(overlay.element('kodi-seek-display').textContent, '000:00');
   assert.equal(overlay.digitBox(3)['aria-pressed'], 'true');
   overlay.enterDigits('5');
   assert.equal(overlay.element('kodi-seek-display').textContent, '000:50');
   assert.equal(overlay.element('digit-9').disabled, false);
   overlay.enterDigits('9');
   assert.equal(overlay.element('kodi-seek-display').textContent, '000:59');
   overlay.digitBox(0).listeners.click();
   assert.equal(overlay.element('digit-9').disabled, false);
});

test('does not open the seek dialog if the remote closes during the playback refresh', async () => {
   const overlay = createOverlay();
   overlay.render(playback());
   let resolvePlayback;
   overlay.kodi.getPlayback = () => new Promise(resolve => { resolvePlayback = resolve; });
   const opening = overlay.openSeek();
   overlay.element('kodi-functions-dialog').open = false;
   resolvePlayback(playback());
   await opening;
   assert.equal(overlay.element('kodi-seek-dialog').open, false);
});

test('keypad edits survive playback refresh and cancel restores the previous clock time', async () => {
   const overlay = createOverlay();
   overlay.setTime(20, 30);
   overlay.config.channels.Live = { epg: [
      { start: new Date(2026, 0, 1, 19, 0), stop: new Date(2026, 0, 1, 21, 0) }
   ] };
   const state = ardPlayback();
   overlay.render(state);
   await overlay.openSeek();
   overlay.enterDigits('2015');
   overlay.render(state);
   assert.equal(overlay.element('kodi-seek-display').textContent, '20:15');
   overlay.element('kodi-seek-cancel').listeners.click();
   await overlay.openSeek();
   assert.equal(overlay.element('kodi-seek-display').textContent, '19:00');
});

test('marks an out-of-range program start orange without an error message', async () => {
   const overlay = createOverlay();
   overlay.setTime(20, 30);
   overlay.config.channels.Live = { epg: [
      { start: new Date(2026, 0, 1, 17, 0), stop: new Date(2026, 0, 1, 21, 0) }
   ] };
   overlay.render(ardPlayback());
   await overlay.openSeek();
   assert.equal(overlay.element('kodi-seek-display').textContent, '17:00');
   assert.equal(overlay.element('kodi-seek-display').classList.contains('is-invalid'), true);
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
   assert.equal(overlay.element('kodi-seek-epg-status').textContent, '');
});

test('keyboard backspace clears the selected digit and Back closes without seeking', async () => {
   const overlay = createOverlay();
   overlay.render(playback({ time: { hours: 1, minutes: 23, seconds: 0, milliseconds: 0 } }));
   await overlay.openSeek();
   overlay.element('kodi-seek-dialog').listeners.keydown({ key: 'Backspace', preventDefault() {} });
   assert.equal(overlay.element('kodi-seek-display').textContent, '-:23');
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
   overlay.back();
   assert.equal(overlay.element('kodi-seek-dialog').open, false);
   assert.deepEqual(overlay.calls, []);
});

test('disables seeks past the duration and enables the exact end', async () => {
   const overlay = createOverlay();
   overlay.render(playback());
   overlay.element('kodi-seek-hours').value = '2';
   overlay.element('kodi-seek-minutes').value = '1';
   overlay.element('kodi-seek-minutes').listeners.input();
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
   overlay.submit();
   assert.equal(overlay.calls.length, 0);
   assert.equal(overlay.element('kodi-player-status').textContent, '');

   overlay.element('kodi-seek-minutes').value = '0';
   overlay.element('kodi-seek-minutes').listeners.input();
   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [[7, 2, 0, 0]]);
});

test('seeks with zero hours when hours are empty', async () => {
   const overlay = createOverlay();
   overlay.render(playback());
   overlay.element('kodi-seek-hours').value = '';
   overlay.element('kodi-seek-minutes').value = '5';
   overlay.element('kodi-seek-hours').listeners.input();

   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [[7, 0, 5, 0]]);
});

test('converts an ARD clock time into a position in the three-hour stream', async () => {
   const overlay = createOverlay();
   overlay.setTime(20, 8);
   overlay.render(ardPlayback());
   overlay.element('kodi-seek-hours').value = '19';
   overlay.element('kodi-seek-minutes').value = '45';
   overlay.element('kodi-seek-minutes').listeners.input();

   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   assert.equal(overlay.element('kodi-seek-dialog')['aria-label'], 'Uhrzeit');
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [expectedArdSeek(overlay, 2, 36, 25)]);
});

test('converts an ARD clock time across midnight', async () => {
   const overlay = createOverlay();
   overlay.setTime(0, 30);
   overlay.render(ardPlayback());
   overlay.element('kodi-seek-hours').value = '23';
   overlay.element('kodi-seek-minutes').value = '45';
   overlay.element('kodi-seek-minutes').listeners.input();

   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [expectedArdSeek(overlay, 2, 14, 25)]);
});

test('returns normalized hours, minutes and seconds for ARD seeking', () => {
   const overlay = createOverlay();
   overlay.setTime(20, 0, 47);
   const state = ardPlayback({ totaltime: { hours: 2, minutes: 0, seconds: 0, milliseconds: 0 } });

   const position = overlay.seekPosition(state, { hours: 19, minutes: 6, seconds: 0 });

   const [, hours, minutes, seconds] = expectedArdSeek(overlay, 1, 5, 13);
   assert.deepEqual(position, { hours, minutes, seconds });
});

test('carries rounded fractional seconds into the seek minutes', async () => {
   const overlay = createOverlay();
   overlay.setTime(20, 8, 0);
   overlay.render(ardPlayback({ totaltime: { hours: 2, minutes: 59, seconds: 59, milliseconds: 600 } }));
   overlay.element('kodi-seek-hours').value = '19';
   overlay.element('kodi-seek-minutes').value = '45';
   overlay.element('kodi-seek-minutes').listeners.input();

   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [expectedArdSeek(overlay, 2, 37, 0)]);
});

test('keeps a rounded seek within a fractional stream duration', async () => {
   const overlay = createOverlay();
   overlay.setTime(20, 8, 0);
   overlay.render(ardPlayback({ totaltime: { hours: 2, minutes: 59, seconds: 59, milliseconds: 600 } }));
   overlay.element('kodi-seek-hours').value = '20';
   overlay.element('kodi-seek-minutes').value = '8';
   overlay.element('kodi-seek-minutes').listeners.input();

   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [expectedArdSeek(overlay, 3, 0, 0, 3 * 3600 - 1)]);
});

test('interprets empty hours as midnight for ARD clock-time seeking', async () => {
   const overlay = createOverlay();
   overlay.setTime(0, 20);
   overlay.render(ardPlayback());
   overlay.element('kodi-seek-hours').value = '';
   overlay.element('kodi-seek-minutes').value = '5';
   overlay.element('kodi-seek-minutes').listeners.input();

   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [expectedArdSeek(overlay, 2, 44, 25)]);
});

test('bounds ARD clock times to the previous three hours and updates as time passes', async () => {
   const overlay = createOverlay();
   overlay.setTime(20, 8, 0);
   overlay.render(ardPlayback());
   overlay.element('kodi-seek-hours').value = '17';
   overlay.element('kodi-seek-minutes').value = '8';
   overlay.element('kodi-seek-minutes').listeners.input();
   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [[7, 0, 0, 0]]);

   overlay.setTime(20, 8, 1);
   overlay.runTimers();
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
   overlay.submit();
   assert.deepEqual(overlay.calls, [[7, 0, 0, 0]]);
   overlay.element('kodi-seek-hours').value = '20';
   overlay.element('kodi-seek-minutes').value = '8';
   overlay.element('kodi-seek-minutes').listeners.input();
   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   overlay.element('kodi-seek-hours').value = '24';
   overlay.element('kodi-seek-hours').listeners.input();
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
});

test('applies the configured lead near the beginning of the ARD buffer', async () => {
   const overlay = createOverlay();
   overlay.setTime(20, 7, 45);
   overlay.render(ardPlayback());
   overlay.element('kodi-seek-hours').value = '17';
   overlay.element('kodi-seek-minutes').value = '8';
   overlay.element('kodi-seek-minutes').listeners.input();

   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [expectedArdSeek(overlay, 0, 0, 15)]);
});

test('updates the EPG buffer boundary at the next second', () => {
   const overlay = createOverlay();
   overlay.setTime(20, 8, 0);
   overlay.config.channels.ZDF = { epg: [
      { start: new Date(2026, 0, 1, 17, 8), stop: new Date(2026, 0, 1, 21, 0) }
   ] };
   overlay.render(ardPlayback({ item: { title: 'ZDF', thumbnail: 'plugin.video.ardundzdf' } }));
   assert.equal(overlay.element('kodi-seek-submit').disabled, false);

   overlay.setTime(20, 8, 1);
   overlay.runTimers();
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
   assert.equal(overlay.element('kodi-seek-epg-status').textContent, '');
});

test('hides timing and prefills the current matching channel program', async () => {
   const overlay = createOverlay();
   overlay.setTime(19, 20);
   overlay.config.channels.ZDF = { epg: [
      { start: new Date(2026, 0, 1, 18, 30), stop: new Date(2026, 0, 1, 19, 0) },
      { start: new Date(2026, 0, 1, 19, 0), stop: new Date(2026, 0, 1, 19, 30) },
      { start: new Date(2026, 0, 1, 19, 30), stop: new Date(2026, 0, 1, 20, 0) }
   ] };
   overlay.render(ardPlayback({ item: { title: 'ZDF', thumbnail: 'plugin.video.ardundzdf' } }));

   assert.equal(overlay.element('kodi-player-duration').hidden, true);
   assert.equal(overlay.element('kodi-player-finish').hidden, true);
   assert.equal(overlay.element('summary').textContent, 'ZDF');
   assert.equal(overlay.element('kodi-seek-hours').value, '19');
   assert.equal(overlay.element('kodi-seek-minutes').value, '0');
   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [expectedArdSeek(overlay, 2, 39, 25)]);
});

test('uses the player title for display and EPG lookup when the item title is a playlist filename', () => {
   const overlay = createOverlay();
   overlay.setTime(19, 20);
   overlay.config.channels.ZDF = { epg: [
      { start: new Date(2026, 0, 1, 19, 0), stop: new Date(2026, 0, 1, 19, 30) }
   ] };
   overlay.render(ardPlayback({
      playerTitle: 'ZDF',
      item: { title: 'master.m3u8', label: 'master.m3u8', thumbnail: 'plugin.video.ardundzdf' }
   }));

   assert.equal(overlay.element('kodi-player-name').textContent, 'ZDF');
   assert.equal(overlay.element('summary').textContent, 'ZDF');
   assert.equal(overlay.element('kodi-seek-hours').value, '19');
   assert.equal(overlay.element('kodi-seek-minutes').value, '0');
});

test('populates newly loaded EPG and preserves subsequent manual edits on refresh', () => {
   const overlay = createOverlay();
   overlay.setTime(19, 20);
   const state = ardPlayback({ item: { title: 'ZDF', thumbnail: 'plugin.video.ardundzdf' } });
   overlay.render(state);
   assert.equal(overlay.element('kodi-seek-minutes').value, '');
   assert.match(overlay.element('kodi-seek-epg-status').textContent, /nicht|Kein/);

   overlay.config.channels.ZDF = { epg: [
      { start: new Date(2026, 0, 1, 19, 0), stop: new Date(2026, 0, 1, 19, 30) }
   ] };
   overlay.refreshEpg();
   assert.equal(overlay.element('kodi-seek-hours').value, '19');
   assert.equal(overlay.element('kodi-seek-minutes').value, '0');
   overlay.element('kodi-seek-minutes').value = '5';
   overlay.element('kodi-seek-minutes').listeners.input();
   overlay.render(state);
   overlay.refreshEpg();
   assert.equal(overlay.element('kodi-seek-minutes').value, '5');
});

test('updates the default when the current program changes', () => {
   const overlay = createOverlay();
   overlay.setTime(19, 20);
   overlay.config.channels.ZDF = { epg: [
      { start: new Date(2026, 0, 1, 19, 0), stop: new Date(2026, 0, 1, 19, 30) },
      { start: new Date(2026, 0, 1, 19, 30), stop: new Date(2026, 0, 1, 20, 0) }
   ] };
   overlay.render(ardPlayback({ item: { title: 'ZDF', thumbnail: 'plugin.video.ardundzdf' } }));
   overlay.setTime(19, 30);
   overlay.runTimers();

   assert.equal(overlay.element('kodi-seek-hours').value, '19');
   assert.equal(overlay.element('kodi-seek-minutes').value, '30');
   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
});

test('prefills a current program that started before midnight', async () => {
   const overlay = createOverlay();
   overlay.setTime(0, 10);
   overlay.config.channels.ZDF = { epg: [
      { start: new Date(2025, 11, 31, 23, 50), stop: new Date(2026, 0, 1, 0, 30) }
   ] };
   overlay.render(ardPlayback({ item: { title: 'ZDF', thumbnail: 'plugin.video.ardundzdf' } }));

   assert.equal(overlay.element('kodi-seek-hours').value, '23');
   assert.equal(overlay.element('kodi-seek-minutes').value, '50');
   overlay.submit();
   await new Promise(resolve => setImmediate(resolve));
   assert.deepEqual(overlay.calls, [expectedArdSeek(overlay, 2, 39, 25)]);
});

test('uses the new channel EPG after switching channels, not a stale manual time', () => {
   const overlay = createOverlay();
   overlay.setTime(19, 20);
   overlay.config.channels.ZDF = { epg: [
      { start: new Date(2026, 0, 1, 19, 0), stop: new Date(2026, 0, 1, 19, 30) }
   ] };
   overlay.config.channels.ARD = { epg: [
      { start: new Date(2026, 0, 1, 19, 15), stop: new Date(2026, 0, 1, 20, 0) }
   ] };
   overlay.render(ardPlayback({ item: { title: 'ZDF', thumbnail: 'plugin.video.ardundzdf' } }));
   overlay.element('kodi-seek-minutes').value = '5';
   overlay.element('kodi-seek-minutes').listeners.input();

   overlay.render(ardPlayback({ item: { title: 'ARD', thumbnail: 'plugin.video.ardundzdf' } }));

   assert.equal(overlay.element('kodi-seek-hours').value, '19');
   assert.equal(overlay.element('kodi-seek-minutes').value, '15');
});

test('updates the EPG default when the player title changes but the item title does not', () => {
   const overlay = createOverlay();
   overlay.setTime(19, 20);
   overlay.config.channels.ZDF = { epg: [
      { start: new Date(2026, 0, 1, 19, 0), stop: new Date(2026, 0, 1, 19, 30) }
   ] };
   overlay.config.channels.ARD = { epg: [
      { start: new Date(2026, 0, 1, 19, 15), stop: new Date(2026, 0, 1, 20, 0) }
   ] };
   const item = { title: 'master.m3u8', thumbnail: 'plugin.video.ardundzdf' };
   overlay.render(ardPlayback({ playerTitle: 'ZDF', item }));
   overlay.element('kodi-seek-minutes').value = '5';
   overlay.element('kodi-seek-minutes').listeners.input();

   overlay.render(ardPlayback({ playerTitle: 'ARD', item }));

   assert.equal(overlay.element('kodi-seek-minutes').value, '15');
   assert.equal(overlay.element('kodi-player-name').textContent, 'ARD');
});

test('does not seek to a current program start outside the three-hour buffer', () => {
   const overlay = createOverlay();
   overlay.setTime(19, 20);
   overlay.config.channels.ZDF = { epg: [
      { start: new Date(2025, 11, 31, 19, 0), stop: new Date(2026, 0, 1, 20, 0) }
   ] };
   overlay.render(ardPlayback({ item: { title: 'ZDF', thumbnail: 'plugin.video.ardundzdf' } }));

   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
   assert.equal(overlay.element('kodi-seek-epg-status').textContent, '');
   overlay.submit();
   assert.equal(overlay.calls.length, 0);
   overlay.element('kodi-seek-minutes').value = '10';
   overlay.element('kodi-seek-minutes').listeners.input();
   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
});

test('retains elapsed-time seeking when either the thumbnail or duration does not match', async () => {
   const overlay = createOverlay();
   overlay.setTime(20, 8);
   const variants = [
      ardPlayback({ item: { title: 'Video', thumbnail: 'image://other/' } }),
      ardPlayback({ totaltime: { hours: 3, minutes: 0, seconds: 1, milliseconds: 0 } })
   ];
   for (const variant of variants) {
      overlay.render(variant);
      overlay.element('kodi-seek-hours').value = '1';
      overlay.element('kodi-seek-minutes').value = '45';
      overlay.element('kodi-seek-minutes').listeners.input();
      assert.equal(overlay.element('kodi-seek-dialog')['aria-label'], 'Springe zu');
      assert.equal(overlay.element('kodi-seek-submit').disabled, false);
      overlay.submit();
      await new Promise(resolve => setImmediate(resolve));
   }
   assert.deepEqual(overlay.calls, [[7, 1, 45, 0], [7, 1, 45, 0]]);
});

test('rechecks the seek button when playback duration changes', async () => {
   const overlay = createOverlay();
   overlay.render(playback({ totaltime: { hours: 0, minutes: 30, seconds: 0, milliseconds: 0 } }));
   await overlay.openSeek();
   overlay.enterDigits('059');
   assert.equal(overlay.element('kodi-seek-submit').disabled, true);
   overlay.render(playback());
   assert.equal(overlay.element('kodi-seek-submit').disabled, false);
});

test('shows artwork after loading and clears it when the next item has no thumbnail', async () => {
   const overlay = createOverlay();
   overlay.render(playback({ item: { title: 'Video', thumbnail: 'image://art/' } }));
   await new Promise(resolve => setImmediate(resolve));
   const image = overlay.element('kodi-player-thumbnail');

   assert.equal(image.src, 'http://kodi.example/image/image%3A%2F%2Fart%2F');
   image.onload();
   assert.equal(image.hidden, false);
   overlay.render(playback());
   assert.equal(image.hidden, true);
   assert.equal(image.src, undefined);
});

test('does not replace the current artwork when an older request completes', async () => {
   const overlay = createOverlay();
   let resolveOld;
   overlay.kodi.getArtworkUrl = thumbnail => thumbnail === 'old'
      ? new Promise(resolve => { resolveOld = resolve; })
      : Promise.resolve('http://kodi.example/new');
   overlay.render(playback({ item: { title: 'Old', thumbnail: 'old' } }));
   overlay.render(playback({ item: { title: 'New', thumbnail: 'new' } }));
   await new Promise(resolve => setImmediate(resolve));
   resolveOld('http://kodi.example/old');
   await new Promise(resolve => setImmediate(resolve));

   assert.equal(overlay.element('kodi-player-thumbnail').src, 'http://kodi.example/new');
});

test('reports artwork loading failures and retries on a subsequent update', async () => {
   const overlay = createOverlay();
   let requests = 0;
   overlay.kodi.getArtworkUrl = async () => {
      requests++;
      if (requests === 1) throw new Error('HTTP server unavailable');
      return 'http://kodi.example/image';
   };
   const current = playback({ item: { title: 'Video', thumbnail: 'image://art/' } });
   overlay.render(current);
   await new Promise(resolve => setImmediate(resolve));
   assert.match(overlay.element('kodi-artwork-status').textContent, /Kodi-Bild/);

   overlay.render(current);
   await new Promise(resolve => setImmediate(resolve));
   assert.equal(overlay.element('kodi-player-thumbnail').src, 'http://kodi.example/image');
   assert.equal(overlay.element('kodi-artwork-status').textContent, '');
});

test('disables and rejects seeking when the duration is unknown', () => {
   const overlay = createOverlay();
   overlay.render(playback({ totaltime: null }));

   assert.equal(overlay.element('kodi-seek-open').disabled, true);
   assert.equal(overlay.element('kodi-player-duration').hidden, true);
   assert.equal(overlay.element('kodi-player-finish').hidden, true);
   assert.match(overlay.element('kodi-seek-unavailable').textContent, /Wiedergabedauer/);
   overlay.submit();
   assert.equal(overlay.calls.length, 0);
   assert.match(overlay.element('kodi-player-status').textContent, /Wiedergabedauer/);
});
