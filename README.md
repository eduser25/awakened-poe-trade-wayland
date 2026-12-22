# Awakened PoE Trade (Wayland)

An unofficial fork of [Awakened PoE Trade](https://github.com/SnosMe/awakened-poe-trade) that works while Path of Exile runs as a **native Wayland window on GNOME**, for example under Proton with Wine's Wayland driver (`PROTON_ENABLE_WAYLAND=1`).

The Wayland support (the GNOME Shell extension and the app changes) was built with AI assistance (Claude), and tested in game on GNOME 51.

It has the same features as upstream; the only change is how it talks to the game. On a Wayland session, apps can't see other windows, grab global hotkeys or type into another window, so stock Awakened PoE Trade can't reach a game that doesn't run under XWayland. This fork does those three things through a small GNOME Shell extension, **PoE Overlay Bridge**, which only acts on the game window:

- it grabs the app's hotkeys only while the game window is focused;
- it types only a fixed set of keys (copy, paste, chat, search) and only into the focused game window;
- it only targets windows with a known game title (editable in the extension's preferences).

The app itself still runs under XWayland, like upstream on Linux.

If your game runs under XWayland, or you're on Windows or macOS, use [upstream Awakened PoE Trade](https://github.com/SnosMe/awakened-poe-trade) instead.

For Path of Exile 2 there is [Exiled Exchange 2 (Wayland)](https://github.com/eduser25/exiled-exchange-2-wayland), which uses the same extension.

## Requirements

- GNOME Shell 51 on Wayland
- Path of Exile running as a native Wayland window. With Proton, set the launch option `PROTON_ENABLE_WAYLAND=1 %command%` (Proton 10 or newer). The game needs no X11 access, so this also works when the game runs in a sandbox without X11.

## Install

1. **Extension.** Install **PoE Overlay Bridge** from [extensions.gnome.org](https://extensions.gnome.org/) once it's approved there (review pending), or from the `poe-overlay-bridge@eduser25.github.io.shell-extension.zip` in the [latest release](https://github.com/eduser25/awakened-poe-trade-wayland/releases/latest):
   ```sh
   gnome-extensions install --force poe-overlay-bridge@eduser25.github.io.shell-extension.zip
   gnome-extensions enable poe-overlay-bridge@eduser25.github.io
   ```
   Then log out and back in: GNOME on Wayland only loads newly installed extensions at login.
2. **App.** Download `Awakened-PoE-Trade-<version>.AppImage` from the [latest release](https://github.com/eduser25/awakened-poe-trade-wayland/releases/latest), then:
   ```sh
   chmod +x Awakened-PoE-Trade-*.AppImage
   ./Awakened-PoE-Trade-*.AppImage
   ```
   It updates itself from this fork's releases.

The fork uses the same settings folder as upstream (`~/.config/awakened-poe-trade`), so your settings carry over. Run only one of the two at a time.

### Localized game clients

The extension only works with windows whose title is exactly `Path of Exile` or `Path of Exile 2`. If your client's window title is different, add it in the extension's preferences (`gnome-extensions prefs poe-overlay-bridge@eduser25.github.io`) and set the same title in the app's settings (General → PoE window title, then restart the app).

## Status

Tested: price check (hold and locked), overlay toggle, chat commands.
Not tested yet: stash search and the other widgets.
Not supported yet: stash tab scrolling with the mouse wheel.

## Troubleshooting

- The app log (tray menu → Open config folder → `logs.txt`) says `Using GNOME extension "PoE Overlay Bridge"` when the extension was found. If it says the extension was not found, check `gnome-extensions info poe-overlay-bridge@eduser25.github.io`.
- The extension logs to the journal: `journalctl --user -b | grep poe-overlay-bridge`.
- `APT_GNOME_BRIDGE=0` makes the app ignore the extension and use upstream's X11 input path, for games running under XWayland.

Report problems with the Wayland/GNOME support [here](https://github.com/eduser25/awakened-poe-trade-wayland/issues), not upstream.

## How it fits together

- `gnome-extension/poe-overlay-bridge@eduser25.github.io/`: the GNOME Shell extension. It exports `org.gnome.Shell.Extensions.PoeOverlayBridge` on the session bus (via `org.gnome.Shell`). `gnome-extension/pack.sh` builds the zip.
- `main/src/platform/`: the app's input backends, `UiohookInput` (upstream behaviour) and `GnomeInput` (through the extension), chosen at startup.
- Everything else is upstream. See [DEVELOPING.md](./DEVELOPING.md) for building.

Versions are `<upstream version>-wayland.<n>`: `3.30.103-wayland.1` is upstream 3.30.103 plus the Wayland support.

## License and credits

MIT, like upstream. Awakened PoE Trade is by [Alexander Drozdov (SnosMe)](https://github.com/SnosMe/awakened-poe-trade); this fork only adds the Wayland/GNOME support and is not affiliated with upstream or with Grinding Gear Games.

---

*Upstream README follows. Its download link is for upstream, which does not include the Wayland support.*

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
