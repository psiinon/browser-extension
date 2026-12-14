/*
 * Zed Attack Proxy (ZAP) and its related source files.
 *
 * ZAP is an HTTP/HTTPS proxy for assessing web application security.
 *
 * Copyright 2023 The ZAP Development Team
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import Browser from 'webextension-polyfill';
import './styles.scss';
import i18n from '../utils/i18n';

import {
  GET_ZEST_SCRIPT,
  REFRESH_SCRIPT_VIEW,
  RESET_ZEST_SCRIPT,
  STOP_RECORDING,
  UPDATE_TITLE,
  ZAP_START_RECORDING,
  ZAP_STOP_RECORDING,
} from '../utils/constants';
import {downloadJson} from '../utils/util';
import showOrCreateTab, {openInBackgroundIfClosed} from '../utils/tabs';
import {profileSync} from '../utils/profileStorage';
import {ZestScriptMessage} from '../types/zestScript/ZestScript';

const STOP = i18n.t('stop');
const START = i18n.t('start');
const OPTIONS = i18n.t('options');
const DOWNLOAD = i18n.t('download');
const VIEW = i18n.t('view');
const HELP = i18n.t('help');
const LOGIN_URL = i18n.t('loginUrl');
const SCRIPT_NAME = i18n.t('scriptName');

const play = document.querySelector('.play');
const pause = document.querySelector('.pause');
const wave1 = document.querySelector('.record__back-1');
const wave2 = document.querySelector('.record__back-2');
const done = document.querySelector('.done');
const optionsIcon = document.querySelector('.settings') as HTMLImageElement;
const downloadIcon = document.querySelector('.download') as HTMLImageElement;
const viewIcon = document.querySelector('.view') as HTMLImageElement;
const helpIcon = document.querySelector('.help') as HTMLImageElement;
const zapIcon = document.querySelector('.zapicon') as HTMLImageElement;

const zapImageDark = './assets/icons/ZAP_by_Checkmarx_logo-dark.png';
const zapImageLight = './assets/icons/ZAP_by_Checkmarx_logo.png';

const recordButton = document.getElementById('record-btn');
const configureButton = document.getElementById('configure-btn');
const viewButton = document.getElementById('view-btn');
const helpButton = document.getElementById('help-btn');
const saveScript = document.getElementById('save-script');
const loginUrlInput = document.getElementById(
  'login-url-input'
) as HTMLInputElement;
const scriptNameInput = document.getElementById(
  'script-name-input'
) as HTMLInputElement;

let startTab: Browser.Tabs.Tab | undefined;

function sendMessageToContentScript(message: string, data = ''): void {
  if (startTab?.id) {
    Browser.tabs.sendMessage(startTab?.id, {type: message, data});
    startTab = undefined;
  } else {
    Browser.tabs.query({active: true, currentWindow: true}).then((tabs) => {
      const activeTab = tabs[0];
      if (activeTab?.id) {
        Browser.tabs.sendMessage(activeTab.id, {type: message, data});
      }
    });
  }
}

function stoppedAnimation(): void {
  pause?.classList.add('visibility');
  play?.classList.add('visibility');
  recordButton?.classList.add('shadow');
  wave1?.classList.add('paused');
  wave2?.classList.add('paused');
  (play as HTMLImageElement).title = START;
}

function startedAnimation(): void {
  pause?.classList.remove('visibility');
  play?.classList.remove('visibility');
  recordButton?.classList.remove('shadow');
  wave1?.classList.remove('paused');
  wave2?.classList.remove('paused');
  (play as HTMLImageElement).title = STOP;
}

async function restoreState(): Promise<void> {
  console.log('Restore state');
  optionsIcon.title = OPTIONS;
  downloadIcon.title = DOWNLOAD;
  viewIcon.title = VIEW;
  viewButton?.setAttribute('aria-label', VIEW);
  helpIcon.title = HELP;
  loginUrlInput.placeholder = LOGIN_URL;
  scriptNameInput.placeholder = SCRIPT_NAME;
  profileSync
    .get({
      zaprecordingactive: false,
      zapscriptname: '',
    })
    .then((items) => {
      if (items.zaprecordingactive) {
        startedAnimation();
      } else {
        stoppedAnimation();
      }
      scriptNameInput.value = items.zapscriptname as string;
      if (items.zapclosewindowhandle) {
        done?.classList.remove('invisible');
      } else {
        done?.classList.add('invisible');
      }
    });
}

function closePopup(): void {
  setTimeout(() => {
    window.close();
  }, 500);
}

function stopRecording(): void {
  console.log('Recording stopped ...');
  stoppedAnimation();
  sendMessageToContentScript(ZAP_STOP_RECORDING);
  Browser.runtime.sendMessage({type: STOP_RECORDING});
  profileSync.set({
    zaprecordingactive: false,
  });
}

/**
 * The window the popup is in, if it can be known.
 */
function currentWindowId(): Promise<number | undefined> {
  return Browser.windows.getCurrent().then(
    (win) => win.id,
    () => undefined
  );
}

function startRecording(windowId?: number): void {
  startedAnimation();
  profileSync.set({
    initScript: true,
    loginUrl: loginUrlInput.value,
    startTime: loginUrlInput.value !== '' ? Date.now() : 0,
  });
  sendMessageToContentScript(ZAP_START_RECORDING);
  Browser.runtime.sendMessage({type: RESET_ZEST_SCRIPT});
  profileSync.set({
    zaprecordingactive: true,
  });
  // Show the script as it is recorded, but without taking the user away from
  // the page that they are recording
  openInBackgroundIfClosed('script.html', windowId).catch((error) =>
    console.log(`Could not open the script viewer: ${error}`)
  );
}

function toggleRecording(e: Event): void {
  e.preventDefault();
  profileSync.get({zaprecordingactive: false}).then((items) => {
    if (items.zaprecordingactive) {
      stopRecording();
      console.log('active');
    } else {
      const loginUrl = loginUrlInput.value;
      if (loginUrl !== '') {
        Browser.tabs
          .create({
            active: false,
            url: loginUrl,
          })
          .then(
            (tab) => {
              startTab = tab;
              startRecording(tab.windowId);
              Browser.tabs.update(tab.id, {active: true});
              closePopup();
            },
            (error) => {
              console.log(`Error: ${error}`);
            }
          );
      } else {
        currentWindowId().then((windowId) => {
          startRecording(windowId);
          closePopup();
        });
      }
    }
  });
}

function openOptionsPage(): void {
  Browser.tabs.create({url: 'options.html', active: true});
  closePopup();
}

async function openScriptPage(): Promise<void> {
  const {tab, existed} = await showOrCreateTab(
    'script.html',
    await currentWindowId()
  );
  if (existed && tab.id !== undefined) {
    // Show the latest script in the tab that was already open
    // The viewer is an extension page, so it is reached by runtime messaging
    Browser.runtime.sendMessage({type: REFRESH_SCRIPT_VIEW}).catch(() => {});
  }
  closePopup();
}

function openHelpPage(): void {
  Browser.tabs.create({url: 'help.html', active: true});
  closePopup();
}

function downloadZestScript(
  zestScriptJSON: string,
  title: string,
  statementCount: number
): void {
  if (statementCount === 0) {
    return;
  }
  if (title === '') {
    scriptNameInput?.focus();
    return;
  }
  downloadJson(
    zestScriptJSON,
    title + (title.slice(-4) === '.zst' ? '' : '.zst')
  );

  Browser.runtime.sendMessage({type: RESET_ZEST_SCRIPT});
  profileSync.set({
    zaprecordingactive: false,
  });
  closePopup();
}

/*
  The script name is stored as it is typed. The writes are done one at a time,
  each with the latest name, as otherwise they can finish in any order (seen in
  Firefox) and leave an older name, e.g. without the last characters, stored.
*/
let scriptNameStored: Promise<void> = Promise.resolve();
let unstoredScriptName: string | undefined;

function storeScriptName(name: string): void {
  unstoredScriptName = name;
  scriptNameStored = scriptNameStored
    .then(() => {
      if (unstoredScriptName === undefined) {
        // Already stored by an earlier write
        return undefined;
      }
      const latest = unstoredScriptName;
      unstoredScriptName = undefined;
      return profileSync.set({zapscriptname: latest});
    })
    .catch((e) => {
      console.log('ZAP could not store the script name', e);
    });
}

async function handleSaveScript(): Promise<void> {
  // The script is downloaded with the stored name, so it must be the one typed
  await scriptNameStored;
  const storageItems = await profileSync.get({
    zaprecordingactive: false,
  });
  if (storageItems.zaprecordingactive) {
    sendMessageToContentScript(ZAP_STOP_RECORDING);
    await Browser.runtime.sendMessage({type: STOP_RECORDING});
  }
  Browser.runtime.sendMessage({type: GET_ZEST_SCRIPT}).then((items) => {
    const msg = items as ZestScriptMessage;
    downloadZestScript(msg.script, msg.title, msg.statementCount);
  });
}

function handleScriptNameChange(e: Event): void {
  const {value} = e.target as HTMLInputElement;
  storeScriptName(value);
  sendMessageToContentScript(UPDATE_TITLE, value);
}

document.addEventListener('DOMContentLoaded', restoreState);
document.addEventListener('load', restoreState);

recordButton?.addEventListener('click', toggleRecording);
saveScript?.addEventListener('click', handleSaveScript);
scriptNameInput?.addEventListener('input', handleScriptNameChange);

if (
  window.matchMedia &&
  window.matchMedia('(prefers-color-scheme: dark)').matches
) {
  zapIcon.src = zapImageDark;
}

window
  .matchMedia('(prefers-color-scheme: dark)')
  .addEventListener('change', (e) => {
    if (e.matches) {
      zapIcon.src = zapImageDark;
    } else {
      zapIcon.src = zapImageLight;
    }
  });

if (configureButton) {
  configureButton.addEventListener('click', openOptionsPage);
}
if (viewButton) {
  viewButton.addEventListener('click', openScriptPage);
}
if (helpButton) {
  helpButton.addEventListener('click', openHelpPage);
}
