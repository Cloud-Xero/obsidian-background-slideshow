# Background Slideshow

An [Obsidian](https://obsidian.md) plugin that displays background image slideshows with smooth fade transitions.

## Screenshots

| Light theme | Dark theme |
|-------------|------------|
| ![Slideshow background in light theme](https://raw.githubusercontent.com/Cloud-Xero/obsidian-background-slideshow/cd8852afef7a5a89df8eeb4bc0fff35485e15fdb/assets/readme/hero-light.jpg) | ![Slideshow background in dark theme](https://raw.githubusercontent.com/Cloud-Xero/obsidian-background-slideshow/cd8852afef7a5a89df8eeb4bc0fff35485e15fdb/assets/readme/hero-dark.jpg) |

![Plugin settings](https://raw.githubusercontent.com/Cloud-Xero/obsidian-background-slideshow/cd8852afef7a5a89df8eeb4bc0fff35485e15fdb/assets/readme/settings.jpg)

![Fade transition between background images](https://raw.githubusercontent.com/Cloud-Xero/obsidian-background-slideshow/cd8852afef7a5a89df8eeb4bc0fff35485e15fdb/assets/readme/fade-transition.gif)

## Features

- Background image slideshow with configurable fade transitions
- Supports local vault images, web URLs, and random photos from [Lorem Picsum](https://picsum.photos)
- Different image sets for light and dark themes (per-entry theme selector)
- Adjustable display duration and fade time
- Per-pane transparency controls (pane, UI, tabs)
- Drag & drop image reordering
- Toggle on/off via command palette
- Pauses while the window is hidden or unfocused, so no images are switched or downloaded in the background
- Optional slow-zoom (Ken Burns) effect while an image is displayed; disabled automatically when the OS "reduce motion" setting is on

## Usage

1. Enable the plugin in **Settings → Community Plugins**
2. Open **Settings → Background Slideshow**
3. Choose a mode:
   - **Random images**: Automatically fetches photos from Lorem Picsum
   - **Manual**: Add local vault images or web URLs

In manual mode, each image or folder entry has a theme dropdown: **Both themes** (the default), **Light theme**, or **Dark theme**. Only entries matching the current theme are shown, and the slideshow rebuilds automatically when the theme changes. In random image mode the image list is not used, so per-entry theme settings do not apply.

## Settings

| Setting | Description | Default |
|---------|-------------|---------|
| Enable slideshow | Toggle the slideshow on/off | On |
| Duration (seconds) | How long each image is displayed | 60 |
| Fade time (seconds) | Duration of fade transition | 5 |
| Use random images | Use random photos from Lorem Picsum | On |
| Shuffle images | Play registered images in a shuffled order (manual mode only) | Off |
| Image blur | Blur applied to the background image in pixels (0–20) | 0 |
| Image brightness | Brightness of the background image (0–2) | 1 |
| Image effect | Effect applied while an image is displayed — None or Slow zoom | None |
| Pane opacity | Opacity of editor pane backgrounds | 0.85 |
| UI opacity | Opacity of UI element backgrounds | 0.85 |
| Tab opacity | Opacity of tab backgrounds | 0.85 |

## Commands

- **Toggle background slideshow**: Enable or disable the slideshow
- **Next image**: Show the next image and restart the display timer
- **Previous image**: Show the previous image and restart the display timer (in random image mode, goes back through the recently shown images)
- **Toggle pause**: Pause or resume automatic image switching

## Feedback

Found a bug or have an idea? Please open an issue on GitHub:

- [Report a bug](https://github.com/Cloud-Xero/obsidian-background-slideshow/issues/new?template=bug_report.yml): include your Obsidian version, OS, theme, and other appearance plugins so the problem can be reproduced.
- [Request a feature](https://github.com/Cloud-Xero/obsidian-background-slideshow/issues/new?template=feature_request.yml): describe the problem you want to solve and your idea.
- [Open a blank issue](https://github.com/Cloud-Xero/obsidian-background-slideshow/issues/new): for anything else.

## Network use and privacy

This plugin loads background images over the network in the following cases:

- **Use random images** is On (the default): random photos are loaded from [Lorem Picsum](https://picsum.photos) (`picsum.photos`). The requested image size is matched to your window size and pixel density, so portrait windows get portrait images and high-density screens get sharper images. The images may be delivered from other hosts that Lorem Picsum uses.
- **Use random images** is Off and you add an image URL: the image is loaded from that URL.

Images from your vault are loaded locally and are never sent anywhere. The plugin does not send telemetry or analytics.

While the Obsidian window is hidden or unfocused — minimized, in the background on mobile, or while another app or window has focus — the slideshow pauses: no images are switched or loaded until the window becomes visible again.

### Vault file list

**Add image from vault** reads the list of all files in your vault when you open its dialog. The list is used only to show image files as choices. It is not saved or sent anywhere, and it is discarded when the dialog closes. The only things saved in the plugin settings are the paths of the entries you add, whether each entry is a file or a folder, whether each entry is enabled, and which theme each entry applies to.

**Add folder from vault** reads the list of folders in your vault when you open its dialog. While a folder entry is enabled, the plugin reads the image files inside that folder and its subfolders, and watches for files being added, deleted, or renamed in it to refresh the slideshow. The vault root folder cannot be selected, and only the folders you add are read.

## Installation

### Community Plugins (Recommended)

1. Open **Settings → Community Plugins**
2. Search for "Background Slideshow"
3. Click **Install**, then **Enable**

### Manual

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/Cloud-Xero/obsidian-background-slideshow/releases)
2. Copy the files to `<vault>/.obsidian/plugins/background-slideshow/`
3. Enable the plugin in **Settings → Community Plugins**

## License

[0BSD](LICENSE)
