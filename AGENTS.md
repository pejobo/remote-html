# Project details

## Setup

- The application uses plain HTML, CSS, and JavaScript without a framework.
- Configure `config.json` using `config.template.json` as a reference. It contains
  the TV address, Kodi and TVHeadend URLs, and channel mappings. `${hostname}`
  in the Kodi and TVHeadend URLs is replaced with the page hostname.
- The application can be hosted as static files, for example in TVHeadend's
  static directory. The directory location varies by installation.
- TVHeadend access assumes no authentication. Its HTTP CORS origin setting must
  allow the application's origin; the existing setup uses `*`.
- Kodi thumbnails require its HTTP server to be enabled and reachable by the
  browser on the same host as the Kodi WebSocket.

## Connections

- `client.js` and `tv.js` communicate with the LG TV. `kodi.js` uses Kodi's
  JSON-RPC API. `wsproxy.js` opens their proxied WebSockets through a hidden
  data-URL iframe; the TV pointer input socket is opened directly.
- `tvh.js` retrieves EPG data from the TVHeadend REST API. `app.js` caches EPG
  data in local storage and refreshes it when the application becomes visible.

## Remote and program guide

- The area beside the Kodi icon opens the remote overlay with Home, Back, Menu,
  and Kodi playback controls on one row. A direct TV Menu button and the colored
  TV buttons appear below the channel list.
- The calendar button opens the program grid, initially positioned 30 minutes
  before the current time. Touch, mouse drag, and keyboard scrolling are
  supported. Current programs are highlighted; selecting an entry opens its
  details.

## Kodi playback

- Seeking requires a seekable stream with a known duration. Duration and finish
  time are hidden for live channels, ARD time-shift streams, and unknown
  durations. Hours and minutes support direct entry and touch buttons. Titles
  prefer Kodi's `player.title`, then item title and label.
- ARD und ZDF time-shift detection checks for `plugin.video.ardundzdf` in the
  thumbnail and a rounded duration matching `kodiArdTimeShiftDurations` in
  `app.js`. The duration comes from `Player.GetProperties.totaltime`, falling
  back to `Player.GetItem.duration`.
- For these streams the seek input is a clock time within the available buffer,
  including across midnight. The current program's EPG start is prefilled when
  available. `kodiArdSeekLeadSeconds` in `app.js` controls the lead time and is
  currently zero. Manual edits are retained across playback and EPG refreshes.
- Artwork URLs use Kodi's discovered HTTP server port. `kodi-format.js` renders
  Kodi plot markup, including line breaks, styles, tabs, and supported colors;
  unsupported skin-defined colors remain text. `[color=...]` and bare `[COLOR]`
  tags are stripped without removing their contents.

## Tests

Run the JavaScript tests with:

```sh
node --test tests/*.test.js
```
