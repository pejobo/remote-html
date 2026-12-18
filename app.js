['stop', 'play', 'pause'].forEach(id => {
   const el = document.getElementById(id);
   if (el) el.style.display = 'none';
});

async function load(route) {
   var response = await fetch(route);
   return await response.text();
}

document.querySelectorAll('img').forEach(async e => {
   if (e.src.endsWith('.svg')) {
      e.parentElement.innerHTML = await load(e.src);
   }
});

document.querySelectorAll('[data-target="kodi"]').forEach(e => {
   e.addEventListener('click', async () => {
      var key = e.dataset.kodikey ? e.dataset.kodikey : e.id;
      await kodi.sendKey(key);
      updateKodiState();
   });
});

document.getElementById('volume-slider').oninput = async (event) => {
   var value = event.target.valueAsNumber;
   await tv?.setVolume(value);
};

// tv remote supports this: HOME, BACK, ENTER, INFO, LEFT, RIGHT, UP, DOWN, RED, GREEN, YELLOW, BLUE, 0, 1, .., MUTE, VOLUMEUP, VOLUMEDOWN, CHANNELUP, CHANNELDOWN
document.querySelectorAll('[data-target="tv"]').forEach(e => {
   var id = e.id;
   e.addEventListener('click', async () => {
      tv?.clickButton(id.toUpperCase());
   });
});

document.querySelectorAll('[data-target="actualsource"]').forEach(e => {
   addClick(e, async () => {
      var id = e.dataset.remoteKey || e.id;
      var input = await tv.getInput();
      if (input == 'tv') {
         tv?.clickButton(id.toUpperCase());
      } else if (input == 'hdmi1') { // assume kodi is running on hdmi 1
         var key = e.dataset.kodikey ? e.dataset.kodikey : id;
         await kodi.sendKey(key);
      }
   });
});

addLongPress(document.getElementById('up'), async () => {
   window.tv?.clickButton('VOLUMEUP');
   var volume = await tv.getVolume();
   document.getElementById('volume-slider').value = volume.volume;
});

addLongPress(document.getElementById('down'), async () => {
   window.tv?.clickButton('VOLUMEDOWN');
   var volume = await tv.getVolume();
   document.getElementById('volume-slider').value = volume.volume;
});

window.volumeUp = async () => {
   window.tv?.clickButton('VOLUMEUP');
   var volume = await tv.getVolume();
   document.getElementById('volume-slider').value = volume.volume;
};

window.volumeDown = async () => {
   window.tv?.clickButton('VOLUMEDOWN');
   var volume = await tv.getVolume();
   document.getElementById('volume-slider').value = volume.volume;
};

function showBroadcast(broadcast) {
   var dialog = document.getElementById('epgdetail');
   var channel = getChannel(broadcast.channel)
   dialog.firstElementChild.innerHTML = `
      <img class='channel-icon' src='${channel.icon}' alt="${channel.name}">
      <div class='epg-title'>
         ${formatTime(broadcast?.start)} - ${formatTime(broadcast?.stop)} ${sanitize(broadcast?.title)}
      </div>
      <div class='epg-desc'>
         ${sanitize(broadcast?.description)}
      </div>`
      .trim().replaceAll(/ *\n *</g, '<');;
   dialog.dataset.eventId = broadcast.eventId;
   requestAnimationFrame(() => {
      dialog.scrollTop = 0;
      dialog.firstElementChild.scrollTop = 0;
   });
}

function openBroadcast(broadcast, channelName) {
   const dialog = document.getElementById('epgdetail');
   dialog.dataset.channel = channelName;
   showBroadcast(broadcast);
   document.body.style.overflow = 'hidden';
   dialog.showModal();
   history.pushState({ epgDetail: true }, '');
}

function sanitize(text) {
   if (!text) {
      return '';
   }
   return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('\n', '<br/>').replaceAll(/\[[^\[]*\]/g, '');
}

function getChannel(name) {
   var result = config.channels[name];
   while (!result && name.length > 0) {
      name = name.substr(0, name.length - 1);
      result = config.channels[name];
   }
   return result;
}

function buildChannelList(channels) {
   config.channels = {};
   const container = document.getElementById('channels');
   const template = document.createElement('template');
   var index = 1;
   channels.forEach(channel => {
      var name = channel.name;
      var id = channel.id || name.toLowerCase().replace(/[ \.\-_]/g, '')
      var channel = {
         name: name,
         index: index++,
         id: id,
         icon: channel.icon || `https://raw.githubusercontent.com/MarhyCZ/picons/master/640/${id}.png`
      }
      config.channels[channel.name] = channel;
      // optional: use icons from TVHeadend
      template.innerHTML = `
         <div class='channel' id='${channel.id}' data_channel_name='${channel.name}' >
            <img class='channel-icon' src='${channel.icon}' alt='${channel.name}' />
            <div class='epg' id='epg-${channel.id}'>
               <div class='epg-title'></div>
               <div class='epg-desc'></div>
            </div>
         </div>`
         .trim().replaceAll(/ *\n *</g, '<');
      channel.element = template.content.children[0];
      container.append(channel.element);
      document.getElementById('epg-' + channel.id).addEventListener('click', async (e) => {
         if (e.target.textContent) {
            var channelConfig = getChannel(name);
            if (channelConfig.epg[0].stop.getTime() < Date.now()) {
               channelConfig.epg = [];
               await loadEpg();
            }
            openBroadcast(channelConfig.epg[0], name);
         }
      });
   });
}

function extractEpgData(tvhEpgEntry) {
   return {
      channel: tvhEpgEntry.channelName,
      eventId: tvhEpgEntry.eventId,
      start: new Date(tvhEpgEntry.start * 1000),
      stop: new Date(tvhEpgEntry.stop * 1000),
      title: tvhEpgEntry.title,
      description: tvhEpgEntry.description,
      nextEventId: tvhEpgEntry.nextEventId
   };
}

function formatTime(date) {
   if (!date) return '00:00';
   var hour = date.getHours();
   var minute = date.getMinutes();
   return hour + (minute < 10 ? ':0' : ':') + minute;
}

function nvl(instance, ifNull = '') {
   return instance ? instance : ifNull;
}

function updateChannelEpg(channel, epgEntry) {
   now = Date.now();
   if (channel && epgEntry.stop.getTime() > now) {
      if (!channel.epg) {
         channel.epg = [epgEntry];
      } else {
         const index = channel.epg.findIndex(e => e.eventId == epgEntry.eventId);
         if (index === -1) {
            channel.epg.push(epgEntry);
         } else {
            channel.epg[index] = epgEntry;
         }
         channel.epg.sort((a, b) => a.start.getTime() - b.start.getTime());
      }
      if (epgEntry.start.getTime() <= now && now < epgEntry.stop.getTime()) {
         channel.element.querySelector('.epg-title').innerHTML = `${formatTime(epgEntry?.start)} - ${formatTime(epgEntry?.stop)} ${sanitize(epgEntry?.title)}`;
         channel.element.querySelector('.epg-desc').innerHTML = `${sanitize(epgEntry?.description)}`;
      }
   }
}

let programHighlightTimer;

function updateProgramHighlights() {
   clearTimeout(programHighlightTimer);
   if (!document.getElementById('tv-program').open) return;
   const now = Date.now();
   let nextChange = Infinity;
   document.querySelectorAll('#program-grid .program-event').forEach(item => {
      const start = Number(item.dataset.start);
      const stop = Number(item.dataset.stop);
      item.classList.toggle('is-current', start <= now && now < stop);
      if (start > now) nextChange = Math.min(nextChange, start);
      if (stop > now) nextChange = Math.min(nextChange, stop);
   });
   if (Number.isFinite(nextChange)) {
      programHighlightTimer = setTimeout(updateProgramHighlights, Math.min(nextChange - now + 1, 60 * 1000));
   }
}

function renderProgram() {
   const grid = document.getElementById('program-grid');
   const channels = Object.values(config.channels || {});
   const millisecondsPerMinute = 60 * 1000;
   const halfHour = 30 * millisecondsPerMinute;
   const initialTime = Date.now() - halfHour;
   const events = channels.flatMap(channel => (channel.epg || []).filter(event =>
      Number.isFinite(event.start.getTime()) && Number.isFinite(event.stop.getTime()) &&
      event.stop > event.start && event.stop.getTime() > initialTime
   ));
   const previousStart = grid.dataset.timelineStart;
   const previousLeft = grid.scrollLeft;
   const previousTop = grid.scrollTop;
   clearTimeout(programHighlightTimer);
   grid.replaceChildren();
   delete grid.dataset.timelineStart;
   if (!events.length) return false;

   const pixelsPerMinute = 4;
   const start = Math.floor(Math.min(initialTime, ...events.map(event => event.start.getTime())) / halfHour) * halfHour;
   const end = Math.max(...events.map(event => event.stop.getTime()));
   const position = time => (time - start) / millisecondsPerMinute * pixelsPerMinute;
   const width = Math.max(position(end), position(initialTime) + grid.clientWidth);
   const visibleEvents = new Set(events);
   grid.dataset.timelineStart = start;
   const fragment = document.createDocumentFragment();
   const header = document.createElement('div');
   header.className = 'program-row program-header';
   const corner = document.createElement('div');
   corner.className = 'program-channel';
   const times = document.createElement('div');
   times.className = 'program-timeline';
   times.style.width = `${width}px`;
   for (let time = start; position(time) < width; time += halfHour) {
      const label = document.createElement('span');
      label.className = 'program-time';
      label.style.left = `${position(time)}px`;
      label.textContent = formatTime(new Date(time));
      times.append(label);
   }
   header.append(corner, times);
   fragment.append(header);

   channels.forEach(channel => {
      const row = document.createElement('div');
      row.className = 'program-row';
      const icon = document.createElement('button');
      icon.type = 'button';
      icon.className = 'program-channel';
      icon.setAttribute('aria-label', `${channel.name} einschalten`);
      icon.addEventListener('click', async () => {
         const status = document.getElementById('program-status');
         if (!window.tv?.connected) {
            status.textContent = 'Keine Verbindung zum Fernseher.';
            return;
         }
         if (!channel.channelId) {
            status.textContent = 'Sender ist auf dem Fernseher nicht verfügbar.';
            return;
         }
         try {
            await window.tv.switchChannel(channel.channelId);
            status.textContent = '';
         } catch {
            status.textContent = 'Sender konnte nicht gewechselt werden.';
         }
      });
      const image = document.createElement('img');
      image.src = channel.icon;
      image.alt = channel.name;
      icon.append(image);
      const timeline = document.createElement('div');
      timeline.className = 'program-timeline';
      timeline.style.width = `${width}px`;
      (channel.epg || []).filter(event => visibleEvents.has(event)).forEach(event => {
         const item = document.createElement('button');
         item.type = 'button';
         item.className = 'program-event';
         item.style.left = `${position(event.start.getTime())}px`;
         item.style.width = `${position(event.stop.getTime()) - position(event.start.getTime())}px`;
         item.dataset.start = event.start.getTime();
         item.dataset.stop = event.stop.getTime();
         item.addEventListener('click', () => openBroadcast(event, channel.name));
         const label = document.createElement('span');
         label.className = 'program-event-label';
         const time = document.createElement('span');
         time.textContent = `${formatTime(event.start)} - ${formatTime(event.stop)}`;
         const title = document.createElement('strong');
         title.textContent = event.title || '';
         label.append(time, title);
         item.append(label);
         timeline.append(item);
      });
      row.append(icon, timeline);
      fragment.append(row);
   });
   grid.append(fragment);
   grid.scrollLeft = previousStart === undefined
      ? position(initialTime)
      : previousLeft + position(Number(previousStart));
   grid.scrollTop = previousTop;
   updateProgramHighlights(); // todo: consider doing only when opening the grid view
   return true;
}

const programGrid = document.getElementById('program-grid');
let programDrag = null;
let suppressProgramClick = false;
programGrid.addEventListener('pointerdown', event => {
   if (event.pointerType !== 'mouse' || event.button !== 0) return;
   event.preventDefault();
   suppressProgramClick = false;
   programDrag = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      scrollLeft: programGrid.scrollLeft,
      scrollTop: programGrid.scrollTop
   };
   event.target.setPointerCapture(event.pointerId);
   programGrid.classList.add('dragging');
});
programGrid.addEventListener('pointermove', event => {
   if (!programDrag || event.pointerId !== programDrag.pointerId) return;
   if (!suppressProgramClick && Math.hypot(event.clientX - programDrag.x, event.clientY - programDrag.y) < 5) return;
   suppressProgramClick = true;
   programGrid.scrollLeft = programDrag.scrollLeft + programDrag.x - event.clientX;
   programGrid.scrollTop = programDrag.scrollTop + programDrag.y - event.clientY;
});
programGrid.addEventListener('lostpointercapture', event => {
   if (!programDrag || event.pointerId !== programDrag.pointerId) return;
   programDrag = null;
   programGrid.classList.remove('dragging');
});
programGrid.addEventListener('click', event => {
   if (event.detail !== 0 && suppressProgramClick) {
      event.preventDefault();
      event.stopPropagation();
      suppressProgramClick = false;
   }
}, true);
programGrid.addEventListener('dragstart', event => event.preventDefault());

async function loadEpg() {
   try {
      const epgData = (await tvheadend.getEPG()).map(e => extractEpgData(e));
      epgData.forEach(epg => {
         var channel = getChannel(epg.channel);
         updateChannelEpg(channel, epg);
      });
      window.localStorage.setItem('epg_cache', JSON.stringify(epgData));
      updateKodiSeekDefault();
      updateKodiSeekButton();
      if (document.getElementById('tv-program').open) {
         document.getElementById('program-status').textContent = renderProgram() ? '' : 'Keine Programmdaten verfügbar.';
      }
      return true;
   } catch (error) {
      console.warn('Failed to load EPG from server', error);
      if (document.getElementById('tv-program').open) {
         renderProgram();
         document.getElementById('program-status').textContent = 'Programmdaten konnten nicht aktualisiert werden.';
      }
      return false;
   }
}

function showPageOverlay(dialog) {
   dialog.showModal();
   document.documentElement.classList.add('page-overlay-open');
   history.pushState({ overlay: dialog.id }, '');
}

document.querySelectorAll('.page-overlay').forEach(dialog => {
   dialog.addEventListener('close', () => {
      if (dialog.open) return;
      if (!document.querySelector('.page-overlay[open]')) {
         document.documentElement.classList.remove('page-overlay-open');
      }
      if (history.state?.overlay === dialog.id) history.back();
   });
});
window.addEventListener('popstate', () => {
   document.querySelectorAll('.page-overlay[open]').forEach(dialog => {
      if (history.state?.overlay !== dialog.id) dialog.close();
   });
});

const programDialog = document.getElementById('tv-program');
programDialog.addEventListener('close', () => {
   if (!programDialog.open) {
      clearTimeout(programHighlightTimer);
   }
});
document.querySelectorAll('[data-close]').forEach(button => {
   button.addEventListener('click', () => document.getElementById(button.dataset.close).close());
});
document.getElementById('open-program').addEventListener('click', async () => {
   showPageOverlay(programDialog);
   delete programGrid.dataset.timelineStart;
   document.getElementById('program-status').textContent = 'Programmdaten werden geladen...';
   renderProgram();
   if (tvheadend) {
      await loadEpg();
   } else {
      document.getElementById('program-status').textContent = 'Programmdaten sind nicht verfügbar.';
   }
});
document.getElementById('kodi-functions').addEventListener('click', () => {
   showPageOverlay(document.getElementById('kodi-functions-dialog'));
   kodiSeekEdited = false;
   updateKodiSeekDefault();
   updateKodiSeekButton();
   if (tvheadend) loadEpg();
   updateKodiState();
});
document.querySelectorAll('[data-tv-button]').forEach(button => {
   button.addEventListener('click', () => {
      const status = document.getElementById('tv-controls-status');
      if (!window.tv?.connected) {
         status.textContent = 'Keine Verbindung zum Fernseher.';
         return;
      }
      try {
         window.tv.clickButton(button.dataset.tvButton);
         status.textContent = '';
      } catch (error) {
         console.error('Failed to send TV button', error);
         status.textContent = 'Befehl konnte nicht gesendet werden.';
      }
   });
});

function loadCachedEpg() {
   var cached = window.localStorage.getItem('epg_cache');
   if (!cached) return;
   try {
      var epgData = JSON.parse(cached);
      var now = new Date();
      epgData.forEach(epg => {
         // reconstruct Dates from strings
         epg.start = new Date(epg.start);
         epg.stop = new Date(epg.stop);
         var channel = getChannel(epg.channel);
         updateChannelEpg(channel, epg);
      });
      updateKodiSeekDefault();
      updateKodiSeekButton();
   } catch (e) {
      console.warn('Failed to load EPG cache', e);
   }
}

async function getEpgByEventId(eventId) {
   var epg = extractEpgData(await tvheadend.getEpgEvent(eventId));
   var channel = getChannel(epg.channel);
   if (epg.start.getTime() <= Date.now() + 4 * 60 * 60 * 1000) {
      // update cache (asynchronously) when it does not include entries later than 4h from now
      loadEpg();
   }
   updateChannelEpg(channel, epg);
   return epg;
}

async function initActions(tv) {
   var channelList = (await tv.getChannelList()).channelList
      .filter(e => e.TV)
      .filter(e => !e.invisible)
      .filter(e => !e.scrambled)
      .filter(e => !e.skipped)
      .filter(e => !config.channel_ignore_list.includes(e.channelName))
      //.filter(e => e.channelNumber < 100)
      .forEach(e => {
         var channel = getChannel(e.channelName);
         if (channel && !channel.channelId) {
            channel.channelId = e.channelId;
            console.debug(`tv channel '${e.channelName}', tv=${e.channelNumber}, remote=${channel.index}`);
            document.getElementById(channel.id)?.querySelector('.channel-icon').addEventListener('click', async () => {
               await tv.switchChannel(e.channelId);
            });
         } else {
            console.debug('no match for channel from tv in config:', e.channelName);
         }
      });
}

function onTvConnected(tv) {
   console.debug('TV connected');
   window.tv = tv; // for experiments on dev console
   config.tv_app_key = tv.appKey;
   window.localStorage.config = JSON.stringify(config);
   (async () => {
      var volume = await tv.getVolume();
      document.getElementById('volume-slider').value = volume.volume;
   })();
   document.getElementById('volume-slider').addEventListener('input', async (event) => {
      await tv.setVolume(event.target.valueAsNumber);
   });
   (async () => await initActions(tv))();
   document.getElementById('power').children[0].setAttribute("fill", "#39AF35");
}

function onTvClose() {
   window.tv = undefined;
   console.debug('TV disconnected');
   document.getElementById('power').children[0].removeAttribute("fill");
}

function connect_to_tv() {
   if (!window.tv || !window.tv.isConnected()) {
      document.getElementById('power').children[0].setAttribute("fill", "#F02020");
      (async () => {
         const maxRetries = 5;
         let delay = 10000;
         for (let attempt = 1; attempt <= maxRetries; attempt++) {
            try {
               await connectTV(config.tv_ip, config.tv_app_key, onTvConnected, onTvClose);
               return;
            } catch (e) {
               if (attempt < maxRetries) {
                  console.warn(`TV connection attempt ${attempt} failed, retrying in ${delay / 1000}s...`);
                  await new Promise(r => setTimeout(r, delay));
                  delay *= 2;
               } else {
                  console.error(`TV connection attempt ${attempt} failed, giving up.`);
                  document.getElementById('power').children[0].setAttribute("fill", "#0F0000");
               }
            }
         }
         console.error('TV connection failed after max retries');
      })();
   }
}

let kodiPlayback = null;
let kodiStateVersion = 0;
let kodiArtworkVersion = 0;
let kodiArtworkThumbnail = null;
let kodiArtworkConnection = null;
let kodiSeekClockTimer = null;
let kodiSeekEdited = false;
let kodiSeekDefaultOutOfRange = false;
let kodiSeekDigits = [];
let kodiSeekDigitButtons = [];
let kodiSeekHourDigits = 2;
let kodiSeekSelectedDigit = 0;
let kodiSeekSnapshot = null;
let kodiSeekCommitted = false;
const kodiArdTimeShiftDurations = [3 * 60 * 60, 2 * 60 * 60];
const kodiArdSeekLeadSeconds = 0;

function kodiTimeSeconds(time) {
   if (!time || !['hours', 'minutes', 'seconds', 'milliseconds'].every(key => Number.isFinite(time[key]))) return null;
   return time.hours * 3600 + time.minutes * 60 + time.seconds + time.milliseconds / 1000;
}

function kodiDuration(playback) {
   const total = kodiTimeSeconds(playback.totaltime);
   if (total > 0) return total;
   return Number.isFinite(playback.item.duration) && playback.item.duration > 0 ? playback.item.duration : null;
}

function kodiPlaybackTitle(playback) {
   return playback?.playerTitle || playback?.item.title || playback?.item.label || '';
}

async function updateKodiArtwork(thumbnail) {
   const connection = kodi;
   if (thumbnail === kodiArtworkThumbnail && connection === kodiArtworkConnection) return;
   kodiArtworkThumbnail = thumbnail;
   kodiArtworkConnection = connection;
   const version = ++kodiArtworkVersion;
   const image = document.getElementById('kodi-player-thumbnail');
   const status = document.getElementById('kodi-artwork-status');
   image.hidden = true;
   image.removeAttribute('src');
   status.textContent = '';
   if (!thumbnail) return;
   try {
      if (!connection?.isConnected()) throw new Error('Kodi is not connected');
      const url = await connection.getArtworkUrl(thumbnail);
      if (version !== kodiArtworkVersion || connection !== kodi) return;
      image.onload = () => {
         if (version === kodiArtworkVersion && connection === kodi) image.hidden = false;
      };
      image.onerror = () => {
         if (version !== kodiArtworkVersion || connection !== kodi) return;
         image.hidden = true;
         kodiArtworkThumbnail = null;
         status.textContent = 'Kodi-Bild konnte nicht geladen werden. Bitte Kodi-HTTP-Zugriff prüfen.';
      };
      image.src = url;
   } catch (error) {
      if (version !== kodiArtworkVersion || connection !== kodi) return;
      kodiArtworkThumbnail = null;
      status.textContent = 'Kodi-Bild konnte nicht geladen werden. Bitte Kodi-HTTP-Zugriff prüfen.';
   }
}

function kodiSeekTarget() {
   const hoursInput = document.getElementById('kodi-seek-hours');
   const hours = hoursInput.value === '' && !hoursInput.validity.badInput ? 0 : hoursInput.valueAsNumber;
   const minutes = document.getElementById('kodi-seek-minutes').valueAsNumber;
   if (!Number.isSafeInteger(hours) || hours < 0 || !Number.isInteger(minutes) || minutes < 0 || minutes > 59) return null;
   const totalSeconds = hours * 3600 + minutes * 60;
   return Number.isSafeInteger(totalSeconds) ? { hours, minutes, seconds: 0 } : null;
}

function kodiSeekSeconds(time) {
   return time.hours * 3600 + time.minutes * 60 + time.seconds;
}

function isKodiArdTimeShift(playback) {
   return typeof playback?.item.thumbnail === 'string'
      && playback.item.thumbnail.includes('plugin.video.ardundzdf')
      && kodiArdTimeShiftDurations.includes(Math.round(kodiDuration(playback)))
}

function kodiSeekPosition(playback, target) {
   if (!target || !isKodiArdTimeShift(playback)) return target;
   if (target.hours > 23) return null;
   const now = new Date();
   const currentSeconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
   const secondsPerDay = 24 * 60 * 60;
   const secondsAgo = (currentSeconds - kodiSeekSeconds(target) + secondsPerDay) % secondsPerDay;
   const duration = kodiDuration(playback);
   if (secondsAgo > duration) return null;
   const positionSeconds = Math.min(Math.floor(duration), Math.round(Math.max(0, duration - secondsAgo - kodiArdSeekLeadSeconds)));
   return {
      hours: Math.floor(positionSeconds / 3600),
      minutes: Math.floor(positionSeconds / 60) % 60,
      seconds: positionSeconds % 60
   };
}

function updateKodiSeekDefault() {
   const status = document.getElementById('kodi-seek-epg-status');
   kodiSeekDefaultOutOfRange = false;
   if (!isKodiArdTimeShift(kodiPlayback) || kodiSeekEdited) {
      if (status.textContent) status.textContent = '';
      return;
   }
   const name = kodiPlaybackTitle(kodiPlayback);
   const channel = name && config.channels ? getChannel(name) : null;
   const now = Date.now();
   const current = channel?.epg?.find(event =>
      event.start.getTime() <= now && now < event.stop.getTime()
   );
   const hours = document.getElementById('kodi-seek-hours');
   const minutes = document.getElementById('kodi-seek-minutes');
   if (!current) {
      if (hours.value) hours.value = '';
      if (minutes.value) minutes.value = '';
      if (document.getElementById('kodi-seek-dialog').open) setKodiSeekDigitsFromInputs();
      const message = 'Kein aktueller Programmbeginn verfügbar. Bitte Uhrzeit eingeben.';
      if (status.textContent !== message) status.textContent = message;
      return;
   }
   const startHours = String(current.start.getHours());
   const startMinutes = String(current.start.getMinutes());
   if (hours.value !== startHours) hours.value = startHours;
   if (minutes.value !== startMinutes) minutes.value = startMinutes;
   if (document.getElementById('kodi-seek-dialog').open) setKodiSeekDigitsFromInputs();
   const currentSecond = Math.floor(now / 1000);
   const startSecond = Math.floor(current.start.getTime() / 60000) * 60;
   kodiSeekDefaultOutOfRange = currentSecond - startSecond > kodiDuration(kodiPlayback);
   if (status.textContent) status.textContent = '';
}

function updateKodiSeekButton() {
   const target = kodiSeekPosition(kodiPlayback, kodiSeekTarget());
   const duration = kodiPlayback ? kodiDuration(kodiPlayback) : null;
   const disabled =
      !kodiPlayback?.canseek || duration === null || !target || kodiSeekDefaultOutOfRange || kodiSeekSeconds(target) > duration;
   document.getElementById('kodi-seek-submit').disabled = disabled;
   const dialog = document.getElementById('kodi-seek-dialog');
   if (!dialog.open) return;
   const display = document.getElementById('kodi-seek-display');
   display.classList.toggle('is-invalid', disabled);
   display.setAttribute('aria-label', disabled ? 'Zeit eingeben, ungültig' : 'Zeit eingeben');
   kodiSeekDigitButtons.forEach((button, index) => {
      button.textContent = kodiSeekDigits[index] || '-';
      button.setAttribute('aria-pressed', String(index === kodiSeekSelectedDigit));
      button.setAttribute('aria-label', `Ziffer ${index + 1}, ${kodiSeekDigits[index] || 'leer'}`);
   });
   document.querySelectorAll('[data-seek-digit]').forEach(button => {
      button.disabled = !isKodiSeekDigitAllowed(button.dataset.seekDigit);
   });
   const clockSeek = isKodiArdTimeShift(kodiPlayback);
   const range = document.getElementById('kodi-seek-range');
   if (duration !== null && clockSeek) {
      const now = Date.now();
      const start = new Date(Math.ceil((now - duration * 1000) / 60000) * 60000);
      range.textContent = `Verfügbar: ${formatTime(start)} bis ${formatTime(new Date(now))}`;
   } else if (duration !== null) {
      range.textContent = `Dauer: ${Math.floor(duration / 3600)}:${String(Math.floor(duration / 60) % 60).padStart(2, '0')}`;
   } else {
      range.textContent = '';
   }
}

function updateKodiSeekClock() {
   clearTimeout(kodiSeekClockTimer);
   kodiSeekClockTimer = null;
   if (!isKodiArdTimeShift(kodiPlayback)) return;
   kodiSeekClockTimer = setTimeout(() => {
      updateKodiSeekDefault();
      updateKodiSeekButton();
      updateKodiSeekClock();
   }, 1000 - Date.now() % 1000);
}

function renderKodiPlayback(playback) {
   const seekDialog = document.getElementById('kodi-seek-dialog');
   if (seekDialog.open && (!playback || playback.playerId !== kodiPlayback?.playerId ||
       kodiPlaybackTitle(playback) !== kodiPlaybackTitle(kodiPlayback) ||
       isKodiArdTimeShift(playback) !== isKodiArdTimeShift(kodiPlayback))) {
      seekDialog.close();
   }
   if (isKodiArdTimeShift(playback) &&
      (!isKodiArdTimeShift(kodiPlayback) || playback.playerId !== kodiPlayback.playerId ||
       kodiPlaybackTitle(playback) !== kodiPlaybackTitle(kodiPlayback))) {
      kodiSeekEdited = false;
   }
   kodiPlayback = playback;
   if (seekDialog.open && playback && !isKodiArdTimeShift(playback) && kodiDuration(playback) !== null) {
      resizeKodiSeekDigits(String(Math.floor(kodiDuration(playback) / 3600)).length);
   }
   updateKodiArtwork(playback?.item.thumbnail || null);
   const clockSeek = isKodiArdTimeShift(playback);
   seekDialog.setAttribute('aria-label', clockSeek ? 'Uhrzeit' : 'Springe zu');
   updateKodiSeekDefault();
   updateKodiSeekButton();
   updateKodiSeekClock();
   document.getElementById('kodi-player').hidden = !playback;
   document.getElementById('kodi-player-buttons').hidden = !playback;
   document.getElementById('stop').style.display = playback ? '' : 'none';
   const showMainPlayback = playback && playback.item.channeltype !== 'tv';
   document.getElementById('play').style.display = showMainPlayback && playback.speed === 0 ? '' : 'none';
   document.getElementById('pause').style.display = showMainPlayback && playback.speed !== 0 ? '' : 'none';
   const summary = document.getElementById('kodi').querySelector('.epg-title');
   if (!playback) {
      summary.textContent = '';
      return;
   }

   const title = kodiPlaybackTitle(playback) || 'Unbekannter Titel';
   const duration = kodiDuration(playback);
   const live = playback.live === true || playback.item.channeltype === 'tv' || playback.item.channeltype === 'radio';
   const elapsed = kodiTimeSeconds(playback.time);
   let finish = '';
   if (duration !== null && elapsed !== null && playback.speed >= 0) {
      const speed = playback.speed || 1;
      finish = formatTime(new Date(Date.now() + Math.max(0, duration - elapsed) * 1000 / speed));
   }
   const durationText = duration === null ? '' : `${Math.floor(duration / 3600)}:${String(Math.floor(duration / 60) % 60).padStart(2, '0')}`;
   summary.textContent = live || clockSeek
      ? title
      : [finish, durationText && `(${durationText})`, title].filter(Boolean).join(' ');
   document.getElementById('kodi-play').hidden = playback.speed !== 0;
   document.getElementById('kodi-pause').hidden = playback.speed === 0;
   document.getElementById('kodi-player-name').textContent = title;
   document.getElementById('kodi-player-duration').hidden = live || clockSeek || duration === null;
   document.getElementById('kodi-player-finish').hidden = live || clockSeek || duration === null;
   document.getElementById('kodi-player-duration').textContent = duration === null
      ? 'Laufzeit nicht verfügbar'
      : `${Math.round(duration / 60)} Minuten`;
   document.getElementById('kodi-player-finish').textContent = finish
      ? `${playback.speed === 0 ? 'Ende nach Fortsetzung' : 'Ende'}: ${finish}`
      : 'Ende: nicht verfügbar';
   renderKodiPlot(document.getElementById('kodi-player-plot'), playback.item.plot || playback.item.description || 'Keine Beschreibung verfügbar.');
   const canSeek = playback.canseek && duration !== null;
   document.getElementById('kodi-seek-open').disabled = !canSeek;
   const seekUnavailable = document.getElementById('kodi-seek-unavailable');
   seekUnavailable.textContent = playback.canseek && duration === null
      ? 'Springen ist ohne bekannte Wiedergabedauer nicht verfügbar.'
      : 'Springen ist für diesen Stream nicht verfügbar.';
   seekUnavailable.hidden = canSeek;
}

async function updateKodiState() {
   const connection = kodi;
   const version = ++kodiStateVersion;
   const status = document.getElementById('kodi-player-status');
   if (!connection?.isConnected()) {
      renderKodiPlayback(null);
      status.textContent = 'Keine Verbindung zu Kodi.';
      return;
   }
   try {
      if (version !== kodiStateVersion || connection !== kodi) return;
      const playback = await kodi.getPlayback();
      if (version !== kodiStateVersion || connection !== kodi) return;
      renderKodiPlayback(playback);
      status.textContent = '';
   } catch (error) {
      if (version !== kodiStateVersion || connection !== kodi) return;
      console.error('Failed to load Kodi playback state', error);
      renderKodiPlayback(null);
      status.textContent = 'Kodi-Wiedergabe konnte nicht geladen werden.';
   }
}

async function runKodiCommand(command) {
   const status = document.getElementById('kodi-player-status');
   if (!kodiPlayback || !kodi?.isConnected()) {
      status.textContent = 'Keine aktive Kodi-Wiedergabe.';
      return;
   }
   try {
      await command(kodi, kodiPlayback);
      await updateKodiState();
   } catch (error) {
      console.error('Failed to control Kodi playback', error);
      status.textContent = 'Kodi-Befehl konnte nicht ausgeführt werden.';
   }
}

document.getElementById('kodi-fullscreen').addEventListener('click', () => runKodiCommand(connection => connection.setFullscreen()));
document.getElementById('kodi-play').addEventListener('click', () => runKodiCommand((connection, player) => connection.playPause(player.playerId, true)));
document.getElementById('kodi-pause').addEventListener('click', () => runKodiCommand((connection, player) => connection.playPause(player.playerId, false)));
document.getElementById('kodi-stop').addEventListener('click', () => runKodiCommand((connection, player) => connection.stopPlayer(player.playerId)));
const kodiSeekHours = document.getElementById('kodi-seek-hours');
const kodiSeekMinutes = document.getElementById('kodi-seek-minutes');
const kodiSeekDialog = document.getElementById('kodi-seek-dialog');
let kodiSeekOpening = false;
function onKodiSeekInput() {
   if (isKodiArdTimeShift(kodiPlayback)) kodiSeekEdited = true;
   updateKodiSeekDefault();
   updateKodiSeekButton();
}

function updateKodiSeekDigits() {
   syncKodiSeekInputs();
   onKodiSeekInput();
}

function syncKodiSeekInputs() {
   const complete = kodiSeekDigits.every(digit => digit !== '');
   kodiSeekHours.value = complete ? String(Number(kodiSeekDigits.slice(0, -2).join(''))) : '';
   kodiSeekMinutes.value = complete ? String(Number(kodiSeekDigits.slice(-2).join(''))) : '';
}

function resizeKodiSeekDigits(hourDigits) {
   if (hourDigits === kodiSeekHourDigits) return;
   const difference = hourDigits - kodiSeekHourDigits;
   let hours = kodiSeekDigits.slice(0, kodiSeekHourDigits);
   const minutes = kodiSeekDigits.slice(-2);
   if (difference > 0) {
      hours = Array(difference).fill(hours.every(digit => digit === '') ? '' : '0').concat(hours);
   } else {
      const removed = hours.slice(0, -hourDigits);
      hours = removed.every(digit => digit === '0') ? hours.slice(-hourDigits) : Array(hourDigits).fill('');
   }
   kodiSeekDigits = hours.concat(minutes);
   kodiSeekSelectedDigit = Math.max(0, kodiSeekSelectedDigit + difference);
   kodiSeekHourDigits = hourDigits;
   syncKodiSeekInputs();
   createKodiSeekDigitButtons();
}

function setKodiSeekDigitsFromInputs() {
   kodiSeekDigits = kodiSeekHours.value === '' || kodiSeekMinutes.value === ''
      ? Array(kodiSeekHourDigits + 2).fill('')
      : `${kodiSeekHours.value.padStart(kodiSeekHourDigits, '0')}${kodiSeekMinutes.value.padStart(2, '0')}`.split('');
}

function createKodiSeekDigitButtons() {
   const display = document.getElementById('kodi-seek-display');
   display.replaceChildren();
   kodiSeekDigitButtons = kodiSeekDigits.map((digit, index) => {
      if (index === kodiSeekHourDigits) {
         const separator = document.createElement('span');
         separator.textContent = ':';
         separator.setAttribute('aria-hidden', 'true');
         display.append(separator);
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.addEventListener('click', () => {
         kodiSeekSelectedDigit = index;
         updateKodiSeekButton();
      });
      display.append(button);
      return button;
   });
}

function isKodiSeekDigitAllowed(digit) {
   return kodiSeekSelectedDigit !== kodiSeekDigits.length - 2 || Number(digit) < 6;
}

function enterKodiSeekDigit(digit) {
   if (!isKodiSeekDigitAllowed(digit)) return;
   kodiSeekDigits[kodiSeekSelectedDigit] = digit;
   kodiSeekSelectedDigit = Math.min(kodiSeekSelectedDigit + 1, kodiSeekDigits.length - 1);
   updateKodiSeekDigits();
}

function deleteKodiSeekDigit() {
   kodiSeekDigits[kodiSeekSelectedDigit] = '';
   updateKodiSeekDigits();
}

document.getElementById('kodi-seek-open').addEventListener('click', async () => {
   if (kodiSeekOpening || !kodiPlayback?.canseek || kodiDuration(kodiPlayback) === null) return;
   kodiSeekOpening = true;
   try {
      await updateKodiState();
   } finally {
      kodiSeekOpening = false;
   }
   if (!document.getElementById('kodi-functions-dialog').open ||
       !kodiPlayback?.canseek || kodiDuration(kodiPlayback) === null) return;
   kodiSeekSnapshot = {
      playback: kodiPlayback,
      hours: kodiSeekHours.value,
      minutes: kodiSeekMinutes.value,
      edited: kodiSeekEdited
   };
   kodiSeekCommitted = false;
   if (isKodiArdTimeShift(kodiPlayback)) {
      updateKodiSeekDefault();
   } else {
      const elapsed = kodiTimeSeconds(kodiPlayback.time);
      kodiSeekHours.value = elapsed !== null && elapsed >= 0 ? String(Math.floor(elapsed / 3600)) : '';
      kodiSeekMinutes.value = elapsed !== null && elapsed >= 0 ? String(Math.floor(elapsed / 60) % 60) : '';
   }
   kodiSeekHourDigits = isKodiArdTimeShift(kodiPlayback) ? 2
      : String(Math.floor(kodiDuration(kodiPlayback) / 3600)).length;
   if (kodiSeekHours.value.length > kodiSeekHourDigits) {
      kodiSeekHours.value = '';
      kodiSeekMinutes.value = '';
   }
   setKodiSeekDigitsFromInputs();
   kodiSeekSelectedDigit = 0;
   createKodiSeekDigitButtons();
   kodiSeekDialog.showModal();
   history.pushState({ overlay: 'kodi-functions-dialog', kodiSeek: true }, '');
   updateKodiSeekButton();
});
document.querySelectorAll('[data-seek-digit]').forEach(button => {
   button.addEventListener('click', () => enterKodiSeekDigit(button.dataset.seekDigit));
});
document.getElementById('kodi-seek-cancel').addEventListener('click', () => kodiSeekDialog.close());
kodiSeekDialog.addEventListener('keydown', event => {
   if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      enterKodiSeekDigit(event.key);
   } else if (event.key === 'Backspace') {
      event.preventDefault();
      deleteKodiSeekDigit();
   }
});
kodiSeekDialog.addEventListener('close', () => {
   if (!kodiSeekCommitted && kodiSeekSnapshot && kodiPlayback?.playerId === kodiSeekSnapshot.playback.playerId &&
       kodiPlaybackTitle(kodiPlayback) === kodiPlaybackTitle(kodiSeekSnapshot.playback)) {
      kodiSeekHours.value = kodiSeekSnapshot.hours;
      kodiSeekMinutes.value = kodiSeekSnapshot.minutes;
      kodiSeekEdited = kodiSeekSnapshot.edited;
      updateKodiSeekDefault();
      updateKodiSeekButton();
   }
   kodiSeekSnapshot = null;
   if (history.state?.kodiSeek) history.back();
});
window.addEventListener('popstate', () => {
   if (kodiSeekDialog.open && !history.state?.kodiSeek) kodiSeekDialog.close();
});
kodiSeekHours.addEventListener('input', onKodiSeekInput);
kodiSeekMinutes.addEventListener('input', onKodiSeekInput);
document.getElementById('kodi-seek').addEventListener('submit', event => {
   event.preventDefault();
   const target = kodiSeekTarget();
   const status = document.getElementById('kodi-player-status');
   if (!target) {
      updateKodiSeekButton();
      return;
   }
   const duration = kodiPlayback && kodiDuration(kodiPlayback);
   if (!kodiPlayback?.canseek) {
      status.textContent = 'Springen ist für diesen Stream nicht verfügbar.';
      return;
   }
   if (duration === null) {
      status.textContent = 'Springen ist ohne bekannte Wiedergabedauer nicht verfügbar.';
      return;
   }
   const position = kodiSeekPosition(kodiPlayback, target);
   if (!position || kodiSeekDefaultOutOfRange || kodiSeekSeconds(position) > duration) {
      updateKodiSeekButton();
      return;
   }
   kodiSeekCommitted = true;
   if (kodiSeekDialog.open) kodiSeekDialog.close();
   runKodiCommand((connection, player) => connection.seek(player.playerId, position.hours, position.minutes, position.seconds));
});

async function handleKodiEvent(event) {
   switch (event.method) {
      case 'Player.OnPlay':
      case 'Player.OnResume':
      case 'Player.OnPause':
      case 'Player.OnStop':
      case 'Player.OnSeek':
      case 'Player.OnAVStart':
      case 'Player.OnSpeedChanged':
         await updateKodiState();
         break;
      case 'Input.OnInputRequested':
         document.getElementById('kodi-input').value = event?.params?.data?.value ?? '';
         document.getElementById('kodi-textinput').showModal();
         break;
      case 'Input.OnInputFinished':
         document.getElementById('kodi-textinput').close();
         break;
      default:
         console.debug('not handled kodi event', event);
   }
}

let kodiConnecting = false;

async function connect_to_kodi() {
   if (kodi?.isConnected() || kodiConnecting) {
      return;
   }
   kodiConnecting = true;
   try {
      kodi?.close();
      console.info('connecting kodi..');
      kodi = new Kodi(config.kodi_url);
      await kodi.connect();
      console.info('connected to kodi');
      document.getElementById('kodi-status').classList.add('connected');
      const connection = kodi;
      kodi.onclose = () => {
         if (connection !== kodi) return;
         document.getElementById('kodi-status').classList.remove('connected');
         ++kodiStateVersion;
         renderKodiPlayback(null);
         document.getElementById('kodi-player-status').textContent = 'Keine Verbindung zu Kodi.';
         console.debug('kodi connection closed');
      };
      kodi.eventHandler = handleKodiEvent;
      if (window.SWITCH_TV_ON) {
         kodi.switchOnTv();
         delete window.SWITCH_TV_ON;
      }
      window.kodi = kodi;
      await updateKodiState();
   } catch (error) {
      console.error('Failed to connect to Kodi', error);
      document.getElementById('kodi-player-status').textContent = 'Keine Verbindung zu Kodi.';
   } finally {
      kodiConnecting = false;
   }
}

// initialization
var config = {};
var tvheadend;
var kodi;

async function init() {
   console.log('App initialization starting...');
   try {
      var request = await fetch('config.json');
      config = JSON.parse(await request.text());
      config.kodi_url = config.kodi_url.replaceAll('${hostname}', location.hostname);
      config.tvh_url = config.tvh_url.replaceAll('${hostname}', location.hostname);
   } catch (error) {
      console.error('Failed to load or parse config.json:', error);
      return;
   }
   tvheadend = new TVH(config.tvh_url);
   buildChannelList(config.channel_list);
   delete config.channel_list;
   loadCachedEpg();
   const elementKodi = document.getElementById('kodi');
   // elementKodi.querySelector('.channel-icon').src = '';
   elementKodi.querySelector('.channel-icon').addEventListener('click', async () => {
      if (tv?.connected) {
         await tv.switchInput('HDMI_1');
      }
   });
   document.getElementById('power').addEventListener('click', async () => {
      if (window.tv) {
         tv.turnOff();
      } else if (kodi) {
         kodi.switchOnTv();
         connect_to_tv();
      } else {
         window.SWITCH_TV_ON = true;
      }
   });
   connect_to_tv();
   document.getElementById('kodi-input-send').addEventListener('click', async e => {
      var text = document.getElementById('kodi-input').value;
      await kodi.sendText(text);
   });
   document.getElementById('kodi-input-cancel').addEventListener('click', async () => {
      document.getElementById('kodi-textinput').close();
      await kodi.sendKey('escape');
   });
   var epgDialog = document.getElementById('epgdetail')
   epgDialog.addEventListener('click', (e) => {
      epgDialog.close();
   });
   epgDialog.addEventListener('close', () => {
      document.body.style.overflow = '';
      if (history.state?.epgDetail) {
         history.back();
      }
   });
   window.addEventListener('popstate', () => {
      if (epgDialog.open) {
         epgDialog.close();
      }
   });
   document.getElementById('nextEpg').addEventListener('click', async (e) => {
      e.stopPropagation();
      var eventId = e.target.parentElement.dataset.eventId;
      var channel = getChannel(e.target.parentElement.dataset.channel);
      var epg = channel.epg;
      var index = epg.findIndex((e) => e.eventId == eventId);
      var broadcast = (index != -1) ? epg[index + 1] : null;
      if (!broadcast) {
         broadcast = await getEpgByEventId(epg[epg.length - 1].nextEventId);
      }
      showBroadcast(broadcast);
   });
   document.getElementById('prevEpg').addEventListener('click', async (e) => {
      e.stopPropagation();
      var eventId = e.target.parentElement.dataset.eventId;
      var channel = getChannel(e.target.parentElement.dataset.channel);
      var epg = channel.epg;
      var broadcast = epg.find((e) => e.nextEventId == eventId);
      if (broadcast) {
         showBroadcast(broadcast);
      }
   });
   var swipeStart = null;
   epgDialog.addEventListener('touchstart', (e) => {
      var t = e.changedTouches[0];
      swipeStart = { x: t.clientX, y: t.clientY };
   }, { passive: true });
   epgDialog.addEventListener('touchend', (e) => {
      if (!swipeStart) return;
      var t = e.changedTouches[0];
      var dx = t.clientX - swipeStart.x;
      var dy = t.clientY - swipeStart.y;
      swipeStart = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) {
         e.preventDefault(); // suppress the click that would close the dialog
         document.getElementById(dx < 0 ? 'nextEpg' : 'prevEpg').click();
      }
   });
   connect_to_kodi();
   loadEpg();
};

(async () => await init())();

document.addEventListener('visibilitychange', async () => {
   if (document.visibilityState === 'visible') {
      loadCachedEpg();
      loadEpg();
      connect_to_kodi();
      connect_to_tv();
   }
});
