# LG TV Remote HTML

A browser-based remote for LG Smart TVs and Kodi, with TV listings from TVHeadend.

## Features

- TV and Kodi remote controls
- Kodi playback information and seeking
- TV program guide and program details

Click a channel icon in the program guide to switch to that TV channel.

Android Back closes the program guide or Kodi view. Kodi content scrolls within
the view, keeping its close button visible.

Kodi's seek button opens a keypad. Select a digit to overwrite it, then select
Springen or close the dialog. Playback positions start at the current progress;
positions under 10 hours use one hour digit. ARD und ZDF time-shift streams use
clock time and start at the current program's EPG time.

## Getting started

Configure the application for your devices and open it in a browser on the same
network. See [AGENTS.md](AGENTS.md) for setup and implementation details.

## Requirements

- LG Smart TV
- Kodi
- TVHeadend
- A desktop or mobile web browser
