# Awakened PoE Trade (Wayland)

An unofficial fork of [Awakened PoE Trade](https://github.com/SnosMe/awakened-poe-trade) that works while Path of Exile runs as a **native Wayland window on GNOME**, for example under Proton with Wine's Wayland driver (`PROTON_ENABLE_WAYLAND=1`).

It has the same features as upstream; the only change is how it talks to the game. On a Wayland session, apps can't see other windows, grab global hotkeys or type into another window, so stock Awakened PoE Trade can't reach a game that doesn't run under XWayland. This fork does those three things through a small GNOME Shell extension, **PoE Overlay Bridge**, which only acts on the game window:

- it grabs the app's hotkeys only while the game window is focused;
- it types only a fixed set of keys (copy, paste, chat, search) and only into the focused game window;
- it only targets windows with a known game title (editable in the extension's preferences).

The app itself still runs under XWayland, like upstream on Linux.

If your game runs under XWayland, or you're on Windows or macOS, use [upstream Awakened PoE Trade](https://github.com/SnosMe/awakened-poe-trade) instead.

## Requirements

- GNOME Shell 51 on Wayland
- Path of Exile running as a native Wayland window

## Install

1. Install the **PoE Overlay Bridge** extension, either from [extensions.gnome.org](https://extensions.gnome.org/) or from the zip in the [latest release](https://github.com/eduser25/awakened-poe-trade-wayland/releases/latest):
   ```sh
   gnome-extensions install --force poe-overlay-bridge@eduser25.github.io.shell-extension.zip
   ```
   Then log out and back in, and enable it:
   ```sh
   gnome-extensions enable poe-overlay-bridge@eduser25.github.io
   ```
2. Download the AppImage from the [latest release](https://github.com/eduser25/awakened-poe-trade-wayland/releases/latest), make it executable, and run it.

The fork uses the same settings folder as upstream (`~/.config/awakened-poe-trade`), so your settings carry over. Run only one of the two at a time.

## Status

Tested: price check (hold and locked), overlay toggle, chat commands.
Not tested yet: stash search and the other widgets.
Not supported yet: stash tab scrolling with the mouse wheel.

Versions are `<upstream version>-wayland.<n>`: `3.30.103-wayland.1` is upstream 3.30.103 plus the Wayland support. The app updates itself from this fork's releases only.

Report problems with the Wayland/GNOME support [here](https://github.com/eduser25/awakened-poe-trade-wayland/issues), not upstream.

---

*Upstream README follows.*

# ![Awakener's Orb](https://web.poecdn.com/image/Art/2DItems/Currency/TransferOrb.png) Awakened PoE Trade

[![](https://user-images.githubusercontent.com/4292308/153364874-dde23599-278c-4350-8d86-dadbc4b978b3.svg)](https://somsubhra.github.io/github-release-stats/?username=SnosMe&repository=awakened-poe-trade)
[![](https://user-images.githubusercontent.com/4292308/153364769-e4fe1e82-1bbc-46ac-8a3c-f5a98a5667cc.svg)](https://patreon.com/awakened_poe_trade)
[![](https://user-images.githubusercontent.com/4292308/153364565-7a545d26-e617-4a33-a919-ff90d8feda3d.svg)](https://github.com/SnosMe/awakened-poe-trade/issues/22)


➡ [Download for Windows & Linux](https://snosme.github.io/awakened-poe-trade/download) ⬅

## Tool showcase

| Gem | Rare | Unique | Currency |
|-----|------|--------|----------|
| ![](https://i.imgur.com/LTsH2DZ.png) | ![](https://i.imgur.com/2XL5Wl8.png) | ![](https://i.imgur.com/UTV6prE.png) | ![](https://i.imgur.com/dQ9Sns6.png) |

### Development

See [DEVELOPING.md](./DEVELOPING.md)

### Acknowledgments

- [libuiohook](https://github.com/kwhat/libuiohook)
- [RePoE](https://github.com/brather1ng/RePoE)
- [poeprices.info](https://www.poeprices.info/)
- [poe.ninja](https://poe.ninja/)

![](https://i.imgur.com/MATqhv7.png)
