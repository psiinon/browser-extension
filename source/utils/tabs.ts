/*
 * Zed Attack Proxy (ZAP) and its related source files.
 *
 * ZAP is an HTTP/HTTPS proxy for assessing web application security.
 *
 * Copyright 2026 The ZAP Development Team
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
import {isSeparateProfile, isSplitMode} from './profileStorage';

/**
 * Looks for a tab already showing one of the extension's pages, of the profile
 * the caller is in, preferring the one in the given window, if any. Any problem
 * looking for them (e.g. the browser not supporting the query) is treated as
 * there being none.
 */
async function findTab(
  page: string,
  windowId?: number
): Promise<Browser.Tabs.Tab | undefined> {
  try {
    const found = await Browser.tabs.query({
      url: Browser.runtime.getURL(page),
    });
    const tabs = isSplitMode()
      ? found.filter((t) => t.incognito === isSeparateProfile())
      : found;
    return tabs.find((t) => t.windowId === windowId) ?? tabs[0];
  } catch (e) {
    console.log('ZAP could not look for an existing tab', e);
    return undefined;
  }
}

async function createTab(
  page: string,
  active: boolean,
  windowId?: number
): Promise<Browser.Tabs.Tab> {
  if (windowId !== undefined) {
    try {
      return await Browser.tabs.create({url: page, active, windowId});
    } catch (e) {
      console.log('ZAP could not open the tab in the window', e);
    }
  }
  return Browser.tabs.create({url: page, active});
}

/**
 * Brings the given tab, and its window, to the front, returning undefined if
 * the tab could not be shown (e.g. it was closed meanwhile).
 */
async function showTab(
  tab: Browser.Tabs.Tab
): Promise<Browser.Tabs.Tab | undefined> {
  if (tab.id === undefined) {
    return undefined;
  }
  let updated: Browser.Tabs.Tab | undefined;
  try {
    updated = await Browser.tabs.update(tab.id, {active: true});
  } catch (e) {
    console.log('ZAP could not show the existing tab', e);
    return undefined;
  }
  if (tab.windowId !== undefined) {
    try {
      await Browser.windows.update(tab.windowId, {focused: true});
    } catch {
      // The tab is shown, it just may not be in front
    }
  }
  return updated ?? tab;
}

/**
 * Shows the tab for one of the extension's pages if it is already open,
 * otherwise opens it in a new tab, in the given window if any.
 */
async function showOrCreateTab(
  page: string,
  windowId?: number
): Promise<{tab: Browser.Tabs.Tab; existed: boolean}> {
  const existing = await findTab(page, windowId);
  const shown = existing && (await showTab(existing));
  if (shown) {
    return {tab: shown, existed: true};
  }
  return {tab: await createTab(page, true, windowId), existed: false};
}

/**
 * Makes sure that one of the extension's pages is open, by opening it in a tab
 * behind the current one (in the given window, if any) if it is not. This
 * never switches to the page, so the user stays where they are.
 */
async function openInBackgroundIfClosed(
  page: string,
  windowId?: number
): Promise<void> {
  if (!(await findTab(page, windowId))) {
    await createTab(page, false, windowId);
  }
}

export default showOrCreateTab;
export {openInBackgroundIfClosed};
