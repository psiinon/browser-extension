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
import Browser, {Runtime} from 'webextension-polyfill';
import {profileSync} from '../utils/profileStorage';
import {
  ReportedElement,
  ReportedObject,
  ReportedStorage,
  ReportedEvent,
  InteractableState,
} from '../types/ReportedModel';
import {
  getElementsByTagNameOf,
  getNodeType,
  querySelectorAllOf,
} from '../utils/domProperties';
import Recorder from './recorder';
import Replayer from './replayer';
import {
  hasPointerStyle,
  getInteractableState,
  getPath,
  hasInteractableTagAncestor,
  isInteractableTag,
} from './util';
import {
  DEFAULT_WINDOW_HANDLE,
  IS_FULL_EXTENSION,
  LOCAL_STORAGE,
  LOCAL_ZAP_CONFIGURED,
  LOCAL_ZAP_ENABLE,
  LOCAL_ZAP_RECORD,
  REPORT_EVENT,
  REPLAY_ABORT,
  REPLAY_FINISHED,
  REPLAY_PAUSE,
  REPLAY_PING,
  REPLAY_STATEMENT,
  REPORT_OBJECT,
  SESSION_STORAGE,
  URL_ZAP_ENABLE,
  URL_ZAP_RECORD,
  ZAP_REGISTER_POPUP,
  ZAP_START_RECORDING,
  ZAP_STOP_RECORDING,
} from '../utils/constants';

const reportedObjects = new Set<string>();

const reportedEvents: {[key: string]: ReportedEvent} = {};

const elementInteractableState = new WeakMap<Element, InteractableState>();

let trackedElementRefs: WeakRef<Element>[] = [];

const recorder = new Recorder();

const replayer = new Replayer();

function reportStorage(
  name: string,
  storage: Storage,
  fn: (re: ReportedStorage) => void
): void {
  if (IS_FULL_EXTENSION) {
    const url = window.location.href;
    for (const key of Object.keys(storage)) {
      fn(new ReportedStorage(name, '', key, '', storage.getItem(key), url));
    }
  }
}

async function sendEventToZAP(obj: ReportedEvent): Promise<number> {
  if (IS_FULL_EXTENSION) {
    return Browser.runtime.sendMessage({
      type: REPORT_EVENT,
      data: obj.toString(),
    });
  }
  return -1;
}

async function sendObjectToZAP(obj: ReportedObject): Promise<number> {
  if (IS_FULL_EXTENSION) {
    return Browser.runtime.sendMessage({
      type: REPORT_OBJECT,
      data: obj.toString(),
    });
  }
  return -1;
}

function reportObject(repObj: ReportedObject): void {
  const repObjStr = repObj.toShortString();
  if (!reportedObjects.has(repObjStr)) {
    sendObjectToZAP(repObj);
    reportedObjects.add(repObjStr);
  }
}

function reportAllStorage(): void {
  reportStorage(LOCAL_STORAGE, localStorage, reportObject);
  reportStorage(SESSION_STORAGE, sessionStorage, reportObject);
}

function withZapEnableSetting(fn: () => void): void {
  profileSync.get({zapenable: false}).then((items) => {
    console.log(`ZAP withZapEnableSetting ${items.zapenable}`);
    if (items.zapenable) {
      fn();
    }
  });
}

function withZapRecordingActive(fn: () => void): void {
  profileSync.get({zaprecordingactive: false}).then((items) => {
    console.log(`ZAP withZapRecordingActive ${items.zaprecordingactive}`);
    if (items.zaprecordingactive) {
      fn();
    }
  });
}

function reportPageUnloaded(): void {
  withZapEnableSetting(() => {
    Browser.runtime.sendMessage({
      type: REPORT_EVENT,
      data: new ReportedEvent('pageUnload').toString(),
    });
    for (const value of Object.values(reportedEvents)) {
      sendEventToZAP(value);
    }
    reportAllStorage();
  });
}

function reportEvent(event: ReportedEvent): void {
  let existingEvent: ReportedEvent;
  existingEvent = reportedEvents[event.eventName];
  if (!existingEvent) {
    existingEvent = new ReportedEvent(event.eventName);
    reportedEvents[event.eventName] = event;
    sendEventToZAP(existingEvent);
  } else if (existingEvent.url !== window.location.href) {
    // The fragment has changed - report the old one and start a new count
    sendEventToZAP(existingEvent);
    existingEvent = new ReportedEvent(event.eventName);
    reportedEvents[event.eventName] = event;
    sendEventToZAP(existingEvent);
  } else {
    // eslint-disable-next-line no-plusplus
    existingEvent.count++;
  }
}

function trackInteractableElement(re: ReportedElement, element: Element): void {
  const state = getInteractableState(element);
  re.interactable = state;

  if (!elementInteractableState.has(element)) {
    elementInteractableState.set(element, state);
    trackedElementRefs.push(new WeakRef(element));
  }
}

function reportPageForms(
  doc: Document,
  fn: (re: ReportedObject) => void
): void {
  const url = window.location.href;
  Array.prototype.forEach.call(doc.forms, (form: HTMLFormElement) => {
    const re = new ReportedElement(form, url);
    re.elementLocator = getPath(form, doc);
    trackInteractableElement(re, form);
    fn(re);
  });
}

// Matches HTML A and AREA elements and also SVG A elements, which are not in document.links, the
// latter might use the deprecated xlink:href, thus any namespace.
const LINK_SELECTOR = 'a[*|href], area[href]';

/**
 * A link parsed from a NOSCRIPT element. Not deduplicated with a link in the DOM with the same text
 * and href, which might be reported later, with its locator and state.
 */
class ReportedNoscriptLink extends ReportedElement {
  public toShortString(): string {
    return `noscript:${super.toShortString()}`;
  }
}

interface ParsedNoscript {
  url: string;
  baseUri: string;
  markup: string;
}

// The NOSCRIPT elements already parsed, along with the URLs used, to not parse them on each
// mutation but still report them again after the URL changes (e.g. pushState).
const parsedNoscripts = new WeakMap<Element, ParsedNoscript>();

function isParsedNoscript(
  noscript: Element,
  url: string,
  baseUri: string,
  markup: string
): boolean {
  const parsed = parsedNoscripts.get(noscript);
  return (
    parsed !== undefined &&
    parsed.url === url &&
    parsed.baseUri === baseUri &&
    parsed.markup === markup
  );
}

/**
 * Reports the links inside NOSCRIPT elements. When scripting is enabled the browser does not parse
 * the content of those elements, it is just text, so it's parsed here (inertly) to find the links.
 */
function reportNoscriptLinks(
  doc: Document,
  url: string,
  fn: (re: ReportedObject) => void
): void {
  doc.querySelectorAll('noscript').forEach((noscript) => {
    if (noscript.childElementCount > 0) {
      // Scripting disabled, the links are already in the DOM.
      return;
    }
    const markup = noscript.textContent;
    const baseUri = doc.baseURI;
    if (
      !markup ||
      !markup.includes('<') ||
      isParsedNoscript(noscript, url, baseUri, markup)
    ) {
      return;
    }
    parsedNoscripts.set(noscript, {url, baseUri, markup});
    let parsed: Document;
    try {
      parsed = new DOMParser().parseFromString(markup, 'text/html');
    } catch (e) {
      // For example, if not allowed by the Trusted Types of the page, the other elements should
      // still be reported.
      console.log('ZAP failed to parse noscript content', e);
      return;
    }
    const base = parsed.createElement('base');
    base.href = baseUri;
    parsed.head.prepend(base);
    parsed.querySelectorAll(LINK_SELECTOR).forEach((link) => {
      const re = new ReportedNoscriptLink(link, url);
      // Not in the DOM, so ZAP should just request the URL, not try to click it.
      re.interactable = {visible: false, enabled: false, pointer: false};
      fn(re);
    });
  });
}

function reportPageLinks(
  doc: Document,
  fn: (re: ReportedObject) => void
): void {
  const url = window.location.href;
  doc.querySelectorAll(LINK_SELECTOR).forEach((link) => {
    const re = new ReportedElement(link, url);
    re.elementLocator = getPath(link as HTMLElement, doc);
    trackInteractableElement(re, link);
    fn(re);
  });
  reportNoscriptLinks(doc, url, fn);
}

function reportElements(
  collection: HTMLCollection,
  fn: (re: ReportedObject) => void
): void {
  const url = window.location.href;
  Array.prototype.forEach.call(collection, (element: Element) => {
    const re = new ReportedElement(element, url);
    re.elementLocator = getPath(element as HTMLElement, document);
    trackInteractableElement(re, element);
    fn(re);
  });
}

function reportNodeElements(
  node: Node,
  tagName: string,
  fn: (re: ReportedObject) => void
): void {
  if (getNodeType(node) === Node.ELEMENT_NODE) {
    reportElements(getElementsByTagNameOf(node as Element, tagName), fn);
  }
}

function reportPointerElements(
  source: Element | Document,
  fn: (re: ReportedObject) => void
): void {
  querySelectorAllOf(source, '*').forEach((element) => {
    const url = window.location.href;
    if (!isInteractableTag(element) && !hasInteractableTagAncestor(element)) {
      if (hasPointerStyle(element)) {
        const re = new ReportedElement(element, url);
        re.elementLocator = getPath(element as HTMLElement, document);
        trackInteractableElement(re, element);
        fn(re);
      }
    }
  });
}

function reportPageLoaded(
  doc: Document,
  fn: (re: ReportedObject) => void
): void {
  Browser.runtime.sendMessage({
    type: REPORT_EVENT,
    data: new ReportedEvent('pageLoad').toString(),
  });

  reportPageLinks(doc, fn);
  reportPageForms(doc, fn);
  reportElements(doc.getElementsByTagName('input'), fn);
  reportElements(doc.getElementsByTagName('textarea'), fn);
  reportElements(doc.getElementsByTagName('select'), fn);
  reportElements(doc.getElementsByTagName('button'), fn);
  reportElements(doc.getElementsByTagName('summary'), fn);
  reportPointerElements(doc, fn);
  reportStorage(LOCAL_STORAGE, localStorage, fn);
  reportStorage(SESSION_STORAGE, sessionStorage, fn);
}

const domMutated = function domMutation(
  mutationList: MutationRecord[],
  _obs: MutationObserver
): void {
  withZapEnableSetting(() => {
    reportEvent(new ReportedEvent('domMutation'));
    reportPageLinks(document, reportObject);
    reportPageForms(document, reportObject);
    reportPointerElements(document, reportObject);
    for (const mutation of mutationList) {
      if (mutation.type === 'childList') {
        reportNodeElements(mutation.target, 'input', reportObject);
        reportNodeElements(mutation.target, 'textarea', reportObject);
        reportNodeElements(mutation.target, 'select', reportObject);
        reportNodeElements(mutation.target, 'button', reportObject);
        reportNodeElements(mutation.target, 'summary', reportObject);
        if (getNodeType(mutation.target) === Node.ELEMENT_NODE) {
          reportPointerElements(mutation.target as Element, reportObject);
        }
      }
    }
  });
};

function isConfigurationRequest(): boolean {
  return window.location.href.startsWith('https://zap/zapCallBackUrl/');
}

function onLoadEventListener(): void {
  if (isConfigurationRequest()) {
    return;
  }

  withZapEnableSetting(() => {
    reportPageLoaded(document, reportObject);
  });
}

function enableExtension(): void {
  window.addEventListener('load', onLoadEventListener, false);
  window.onbeforeunload = reportPageUnloaded;

  const observer = new MutationObserver(domMutated);
  observer.observe(document, {
    attributes: false,
    childList: true,
    subtree: true,
  });

  const attributeObserver = new MutationObserver(() => {
    withZapEnableSetting(async () => {
      const pendingAnimations = document.getAnimations().map((a) => a.finished);
      if (pendingAnimations.length > 0) {
        await Promise.race([
          Promise.all(pendingAnimations),
          new Promise<void>((resolve) => {
            setTimeout(resolve, 2000);
          }),
        ]);
      }

      const alive: WeakRef<Element>[] = [];
      for (const ref of trackedElementRefs) {
        const el = ref.deref();
        if (el) {
          alive.push(ref);
          const newState = getInteractableState(el);
          const prevState = elementInteractableState.get(el);
          if (
            prevState !== undefined &&
            (prevState.visible !== newState.visible ||
              prevState.enabled !== newState.enabled ||
              prevState.pointer !== newState.pointer)
          ) {
            elementInteractableState.set(el, newState);
            const re = new ReportedElement(
              el,
              window.location.href,
              'nodeChanged'
            );
            re.interactable = newState;
            re.elementLocator = getPath(el as HTMLElement, document);
            sendObjectToZAP(re);
          }
        }
      }
      trackedElementRefs = alive;
    });
  });
  attributeObserver.observe(document, {
    attributes: true,
    attributeFilter: [
      'aria-disabled',
      'aria-hidden',
      'class',
      'disabled',
      'hidden',
      'href',
      'style',
    ],
    subtree: true,
  });

  setInterval(() => {
    // Have to poll to pickup storage changes in a timely fashion
    reportAllStorage();
  }, 500);

  // This is needed for more traditional apps
  reportPageLoaded(document, reportObject);
}

async function configureExtension(): Promise<void> {
  if (isConfigurationRequest()) {
    // The Browser has been launched from ZAP - use this URL for configuration
    const params = new URLSearchParams(window.location.search);
    const enable =
      localStorage.getItem(LOCAL_ZAP_ENABLE) === 'true' ||
      params.has(URL_ZAP_ENABLE);
    const record =
      localStorage.getItem(LOCAL_ZAP_RECORD) === 'true' ||
      params.has(URL_ZAP_RECORD);

    console.log('ZAP Configure', enable, record);
    try {
      await profileSync.set({
        zapurl: window.location.href.split('?')[0],
        zapenable: enable,
        zaprecordingactive: record,
      });
    } catch (e) {
      console.error('ZAP Configure failed to write sync storage', e);
      return;
    }
    try {
      localStorage.setItem(LOCAL_ZAP_CONFIGURED, 'true');
    } catch (e) {
      console.error('ZAP Configure failed to write localStorage flag', e);
    }
  }
}

async function injectScript(): Promise<boolean> {
  await configureExtension();
  withZapRecordingActive(() => {
    profileSync
      .get({initScript: false, loginUrl: '', startTime: 0})
      .then(async (items) => {
        const initScript = items.initScript === true;
        // Detect popup windows using window.opener: if non-null, this page was
        // opened via window.open() (e.g. OAuth login popup). This works in all
        // modes (private, normal) and all browsers, unlike background-side
        // detection. A page that starts the recording is the main window, even
        // if it has an opener.
        const isWindowPopup = !initScript && window.opener !== null;
        const windowHandle: string = isWindowPopup
          ? await Browser.runtime
              .sendMessage({
                type: ZAP_REGISTER_POPUP,
                url: window.location.href,
              })
              .then((handle: unknown) =>
                typeof handle === 'string' && handle !== ''
                  ? handle
                  : DEFAULT_WINDOW_HANDLE
              )
              .catch(() => DEFAULT_WINDOW_HANDLE)
          : DEFAULT_WINDOW_HANDLE;
        console.log(
          `ZAP injectScript items ${items.initScript} ${items.loginUrl} handle=${windowHandle} popup=${isWindowPopup}`
        );
        if (isWindowPopup) {
          recorder.setWindowHandle(windowHandle);
        }
        recorder.recordUserInteractions(
          initScript,
          items.loginUrl as string,
          items.startTime as number
        );
      });
  });
  withZapEnableSetting(() => {
    enableExtension();
  });
  return false;
}

injectScript();

/* eslint-disable  @typescript-eslint/no-explicit-any */
Browser.runtime.onMessage.addListener(
  (
    message: any,
    _sender: Runtime.MessageSender,
    _sendResponse: (response?: any) => void
  ): any => {
    if (message.type === REPLAY_STATEMENT) {
      return replayer.execute(message.data, message.display);
    }
    if (message.type === REPLAY_PING) {
      // Lets the player know that the page is ready to be sent statements
      return Promise.resolve(true);
    }
    if (message.type === REPLAY_ABORT) {
      replayer.abort();
      return Promise.resolve(true);
    }
    if (message.type === REPLAY_PAUSE) {
      replayer.pause(message.data);
      return Promise.resolve(true);
    }
    if (message.type === REPLAY_FINISHED) {
      replayer.finish(message.data);
      return Promise.resolve(true);
    }
    if (message.type === ZAP_START_RECORDING) {
      configureExtension();
      recorder.recordUserInteractions();
    } else if (message.type === ZAP_STOP_RECORDING) {
      recorder.stopRecordingUserInteractions();
    }

    // Returning `true` keeps the message channel open for async responses
    return true;
  }
);

export {
  reportPageLinks,
  reportPageLoaded,
  reportPageForms,
  reportNodeElements,
  reportStorage,
  ReportedElement,
  ReportedObject,
  ReportedStorage,
  ReportedEvent,
  injectScript,
  enableExtension,
};
