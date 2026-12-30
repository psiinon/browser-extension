# Changelog
All notable changes to the full browser extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## 0.3.5 - 2026-12-30
### Added
- Report links in SVG and `noscript` elements.
- Report `summary` elements, the elements inside them are no longer reported as pointer elements.

### Changed
- Frame switches are recorded with the frame's name, when it has a unique one, instead of its index.

### Fixed
- Relative `href`s of `area` and SVG `a` elements were reported as is, instead of as full URLs.
- SVG elements were always reported as not visible, not enabled and without a pointer cursor.
- Elements inside SVG `a` elements were reported as separate pointer elements.
- Locators of SVG elements, recorded or reported, did not match them.
- `a` elements without an `href`, and their child elements, were not reported as pointer elements.
- Forms with controls named like form properties (e.g. `name`, `id`) were not reported, located, or submitted correctly (Issue 442).

## 0.3.4 - 2026-12-16
### Added
- Record actions on elements in open/closed shadow DOMs.

### Changed
- Clicks on a label are recorded once, not also as a click on its checkbox or radio button.
- Changes to checkboxes and radio buttons are no longer recorded as sending keys, a click is recorded if one was not already, for example when toggled with the keyboard.
- Labels are located by their `for` attribute, when they have no id.

### Fixed
- Statements recorded one right after the other could be saved in the wrong order, mainly in Firefox.
- The script name typed in the popup could be saved without its last characters, mainly in Firefox.
- Clicks on custom styled checkboxes and radio buttons, whose input is transparent, are recorded as a click on their label.
- Selecting an option in a custom styled dropdown, whose select is transparent, is recorded.

## 0.3.3 - 2026-12-15
### Fixed
- The window the recording started in is no longer recorded as a popup window after it redirects.
- Closing a popup window is recorded before what is done right after in another window.
- The close of a popup window is no longer lost if the extension's background is restarted while recording it.
- Replaying, in the Script Viewer, the close of a popup window that the main window had already closed.

## 0.3.2 - 2026-12-14
### Added
- Record interactions in popup windows, with their own window handle, and replay them in the Script Viewer.

### Changed
- In Chrome, recordings in incognito windows are kept separate from the ones in normal windows, so each has its own recording and Script Viewer.

## 0.3.1 - 2026-10-29
### Fixed
- Shadow DOM workaround when replaying.

## 0.3.0 - 2026-10-20
### Added
- Script Viewer, opened from the new "View Script" button, which allows a recorded script to be viewed, edited
  (add, move, edit, delete), replayed in a new window or tab (with optional step through), loaded and saved.

## 0.2.4 - 2026-10-08
### Fixed
- Record text fields updated via JS with no associated events.

## 0.2.3 - 2026-08-26
### Fixed
- Record a clear statement before send keys when a text element has a preexisting value.
- Handle background script unloads while recording, to prevent loss of recorded data.

## 0.2.2 - 2026-08-14
### Fixed
- Correct and signal when auto-configuration is done.

## 0.2.1 - 2026-08-10
### Fixed
- Handle cross-origin frames.
- Record actions in non-src frames.

## 0.2.0 - 2026-06-26
### Added
- Report `textarea` and `select` elements.
- Report interactable state and locator of elements.

### Changed
- Ignore cursor pointer style elements whose ancestor is already handled (e.g. `a`, `button`), as they should be only for decoration/aesthetic purposes of the latter.
- Use more specific element locators.

## 0.1.9 - 2026-05-15

### Added
- Report elements that have cursor pointer style.
- Recorder: statement delay option.

### Fixed
- Do not use class to identify elements if it is seen to change.
- Recording: handle sites which catch and regenerate clicks.
- Recording of select statements.

## 0.1.8 - 2025-12-12

### Changed
- Do not notify synthetic scroll to statements, which are only added to help with replay not as direct result of user actions.

### Fixed
- Ignore events on non-visible elements, which will fail on replay.
- Ignore click after submit, since the former is a side effect of the latter.

## 0.1.7 - 2025-11-28

### Added
- Support for dark mode

### Fixed
- Record all clicks even when the site stops the events from bubbling.

## 0.1.6 - 2025-08-04

### Fixed
- Record interactions on replaced frames.
- Correct recording with start URL in Chrome/Edge which could lead to missing browser launch.

## 0.1.5 - 2025-07-28

### Changed
- Do not record frame switches on mouse over events as they are not currently recorded.

### Fixed
- Include start URL loading time in `waitForMsec` of the first recorded action.
- Correct the position of the notification dialog when the page being recorded uses frames.
- Record submitted inputs dynamically added to frames.
- Correct recording of frames not immediately loaded.

## 0.1.4 - 2025-06-30

### Fixed
- Do not record empty elements.
- Correct `waitForMsec` for synthetic scroll to events.

## 0.1.3 - 2025-06-18

### Fixed
- Download on script completion on Chrome.
- Download file date string.
- Download via popup on Edge.
- Close notification dialog when script downloaded directly.

## 0.1.2 - 2025-06-17

### Added
- 'ZAP' prefix to all content script console.log messages.

### Fixed
- Recording could break when launched from ZAP.

## 0.1.1 - 2025-06-10

### Added
- Help for the notification panel.

### Fixed
- Ignore the ZAP notification panel when calculating xpaths of interacted elements.

## 0.1.0 - 2025-06-06

### Added
- Help screen

### Changed
- Auto-download the script if stopped from the notification panel.

## 0.0.15 - 2025-05-28

### Added
- Allow to provide the login URL through the recording panel.

## 0.0.14 - 2025-05-23

### Fixed
- Initialize the Zest script also when injecting the content script to record the page accessed after starting the recording, as opposed to starting after accessing the page.

## 0.0.13 - 2025-05-09

### Added
- Zest comment including the extension version when recording.
- New recorder extension, which is a cut down version of the full one, without the capability to talk to ZAP.
- Support for incognito mode.

## 0.0.12 - 2025-05-05

### Changed
- When recording scroll to statements will be added prior to and associated with typing, clicks, and submissions.
- Where practical statements are now recorded including a waitForMsec property value rounded up to the nearest 5sec.

### Removed
- Clear statements before inputting text, they were not needed and could cause problems.

## 0.0.11 - 2025-01-17

### Added
- Option to start recording when the browser is launched.

### Changed
- The default to not send data to ZAP.

## 0.0.10 - 2024-12-20

### Changed
- Report index of the forms.

## 0.0.9 - 2024-11-28

### Added
- Support for Enter key in input fields.

### Changed
- Branding to ZAP by Checkmarx.

## 0.0.8 - 2023-12-01

### Added
- Input field type and form index.

### Changed
- Poll for storage changes.

## 0.0.7 - 2023-10-23

### Changed
- Init ZAP URL to http://zap/ instead of http://localhost:8080/

### Fixed
- Same links continually reported on domMutation events (Issue 81).

## 0.0.6 - 2023-09-19

### Fixed
- Storage events not being reported.
