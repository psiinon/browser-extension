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
import RawStatement from '../types/zestScript/RawStatement';
import {sleep, toJsRegex} from '../utils/util';
import {
  DEFAULT_WINDOW_HANDLE,
  REPLAY_ABORT,
  REPLAY_FINISHED,
  REPLAY_PAUSE,
  REPLAY_PING,
  REPLAY_STATEMENT,
  ZEST_ACTION_SLEEP,
  ZEST_CLIENT_LAUNCH,
  ZEST_CLIENT_WINDOW_CLOSE,
  ZEST_CLIENT_WINDOW_HANDLE,
  ZEST_COMMENT,
} from '../utils/constants';
import i18n from '../utils/i18n';
import {isReplayableUrl} from '../utils/zestEdit';
import {summarizeStatement} from '../utils/zestSummary';
import type {
  ReplayDisplay,
  ReplayFinishDisplay,
  ReplayPauseDisplay,
  ReplayResult,
} from '../ContentScript/replayer';

type RunMode = 'window' | 'tab';

type StatementState = 'running' | 'ok' | 'failed' | 'skipped';

const TAB_LOAD_TIMEOUT_MSEC = 30000;
const SEND_RETRIES = 20;
const SEND_RETRY_MSEC = 250;
// Gives a page a chance to start navigating after an action
const SETTLE_MSEC = 200;
// How long to wait for a page to load before showing how the script finished
const FINISH_WAIT_MSEC = 2000;
// How long to wait for a window, e.g. a popup opened by the page
const WINDOW_WAIT_MSEC = 30000;
const WINDOW_POLL_MSEC = 250;

function t(key: string, options?: Record<string, unknown>): string {
  return i18n.t(key, options ?? {}) as string;
}

/**
 * Waits for the tab to finish loading, giving up if it takes too long or if
 * the signal is aborted. The timer and listener are always cleaned up.
 */
function waitForTabLoad(
  tabId: number,
  signal?: AbortSignal,
  timeoutMsec = TAB_LOAD_TIMEOUT_MSEC
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error(t('script.error.stopped')));
      return;
    }
    const state: {
      timer?: ReturnType<typeof setTimeout>;
      onUpdated?: (id: number, info: {status?: string}) => void;
      onAbort?: () => void;
    } = {};
    const finish = (error?: Error): void => {
      clearTimeout(state.timer);
      if (state.onUpdated) {
        Browser.tabs.onUpdated.removeListener(state.onUpdated);
      }
      if (state.onAbort) {
        signal?.removeEventListener('abort', state.onAbort);
      }
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    };
    state.onUpdated = (id, info): void => {
      if (id === tabId && info.status === 'complete') {
        finish();
      }
    };
    state.onAbort = (): void => finish(new Error(t('script.error.stopped')));
    state.timer = setTimeout(
      () => finish(new Error(t('script.error.loadTimeout'))),
      timeoutMsec
    );
    Browser.tabs.onUpdated.addListener(state.onUpdated);
    signal?.addEventListener('abort', state.onAbort);
    Browser.tabs.get(tabId).then(
      (tab) => state.onUpdated?.(tabId, tab),
      (error) => finish(error)
    );
  });
}

function handleOf(statement: RawStatement): string {
  const handle = statement.windowHandle;
  return typeof handle === 'string' && handle !== ''
    ? handle
    : DEFAULT_WINDOW_HANDLE;
}

function urlMatches(statement: RawStatement, url?: string): boolean {
  if (url === undefined) {
    return false;
  }
  const wanted = String(statement.url ?? '');
  if (statement.regex === false) {
    return url === wanted;
  }
  try {
    return new RegExp(toJsRegex(wanted)).test(url);
  } catch {
    return false;
  }
}

/**
 * Replays a Zest script in a new window or tab. The first launch statement
 * creates it and everything else runs against it, or against the window
 * (e.g. a popup) with the statement's window handle. Comment statements and
 * closing the main window are ignored.
 */
class ScriptPlayer {
  private mode: RunMode;

  private stepThrough: boolean;

  private resumeNext?: () => void;

  /** Called when the player starts or stops waiting for the user to press Next. */
  onPauseChange?: (paused: boolean, nextStatement: string) => void;

  private stopped = false;

  // Aborted when the script is stopped, to end any waits at once
  private aborter = new AbortController();

  // The tabs of the windows that the script uses, by window handle
  private handles = new Map<string, number>();

  // The tab that was last used, to show how the script finished if the main one was closed
  private lastTabId?: number;

  // The tabs open before the script started, which are not windows it opens
  private existingTabs: number[] = [];

  constructor(mode: RunMode = 'window', stepThrough = false) {
    this.mode = mode;
    this.stepThrough = stepThrough;
  }

  stop(): void {
    this.stopped = true;
    this.aborter.abort();
    this.resumeNext?.();
    // Stops a statement that is waiting for its element or about to act
    this.handles.forEach((tabId) => {
      Browser.tabs.sendMessage(tabId, {type: REPLAY_ABORT}).catch(() => {});
    });
  }

  /** Whether the tab is one that this player is replaying the script in. */
  ownsTab(tabId?: number): boolean {
    return (
      tabId !== undefined && Array.from(this.handles.values()).includes(tabId)
    );
  }

  /** Runs the next statement when stepping through the script. */
  next(): void {
    this.resumeNext?.();
  }

  private get mainTabId(): number | undefined {
    return this.handles.get(DEFAULT_WINDOW_HANDLE);
  }

  private tabFor(statement: RawStatement): number {
    const handle = handleOf(statement);
    const tabId = this.handles.get(handle);
    if (tabId === undefined) {
      if (this.handles.size === 0) {
        throw new Error(t('script.error.noLaunch'));
      }
      throw new Error(t('script.error.noWindow', {handle}));
    }
    return tabId;
  }

  // Best effort - the controls are also available in the script tab
  private async showStepControls(
    tabId: number,
    display: ReplayPauseDisplay,
    signal: AbortSignal
  ): Promise<void> {
    try {
      await waitForTabLoad(tabId, signal);
      if (!this.resumeNext) {
        // Next or Stop was used while the page was loading
        return;
      }
      await Browser.tabs.sendMessage(tabId, {
        type: REPLAY_PAUSE,
        data: display,
      });
    } catch {
      // Ignore, e.g. the tab has been closed
    }
  }

  private async waitForNext(
    statement: RawStatement,
    statementText: string,
    display: ReplayPauseDisplay
  ): Promise<void> {
    const resumed = new Promise<void>((resolve) => {
      this.resumeNext = resolve;
    });
    this.onPauseChange?.(true, statementText);
    // Ends the wait for the page to show the buttons, once they are not needed
    const paused = new AbortController();
    // In the window of the next statement, if it is already open
    const tabId = this.handles.get(handleOf(statement)) ?? this.lastTabId;
    if (tabId !== undefined) {
      this.showStepControls(tabId, display, paused.signal);
    }
    await resumed;
    paused.abort();
    this.resumeNext = undefined;
    this.onPauseChange?.(false, statementText);
    this.checkNotStopped();
  }

  /**
   * Waits until the content script in the page answers. This is done with a
   * message that has no effect, so that it is safe to repeat.
   */
  private async waitForPage(tabId: number): Promise<void> {
    let lastError: unknown;
    for (let i = 0; i < SEND_RETRIES; i += 1) {
      this.checkNotStopped();
      try {
        // eslint-disable-next-line no-await-in-loop
        await Browser.tabs.sendMessage(tabId, {
          type: REPLAY_PING,
        });
        return;
      } catch (e) {
        // The content script may not be ready yet
        lastError = e;
        // eslint-disable-next-line no-await-in-loop
        await sleep(SEND_RETRY_MSEC, this.aborter.signal);
      }
    }
    throw new Error(t('script.error.talkFailed', {error: lastError}));
  }

  private static async tabExists(tabId: number): Promise<boolean> {
    try {
      await Browser.tabs.get(tabId);
      return true;
    } catch {
      return false;
    }
  }

  private async sendToTab(
    tabId: number,
    statement: RawStatement,
    display: ReplayDisplay
  ): Promise<ReplayResult> {
    await this.waitForPage(tabId);
    this.checkNotStopped();
    // The statement is only ever sent once, as it may have had an effect, even
    // if there was no answer
    try {
      return (await Browser.tabs.sendMessage(tabId, {
        type: REPLAY_STATEMENT,
        data: statement,
        display,
      })) as ReplayResult;
    } catch (e) {
      if (await ScriptPlayer.tabExists(tabId)) {
        // The page was replaced, e.g. by a click that loads another page, which
        // closes the channel the answer would have used
        return {ok: true};
      }
      if (handleOf(statement) !== DEFAULT_WINDOW_HANDLE) {
        // A popup that closed itself, e.g. once a login finished
        return {ok: true};
      }
      throw new Error(t('script.error.talkFailed', {error: e}));
    }
  }

  private checkNotStopped(): void {
    if (this.stopped) {
      throw new Error(t('script.error.stopped'));
    }
  }

  private async launch(statement: RawStatement): Promise<number> {
    const url = String(statement.url);
    if (!isReplayableUrl(url)) {
      throw new Error(t('script.error.badUrl', {url}));
    }
    const handle = handleOf(statement);
    let tabId = this.handles.get(handle);
    if (tabId !== undefined) {
      await Browser.tabs.update(tabId, {url});
      return tabId;
    }
    if (this.handles.size === 0) {
      this.existingTabs = await ScriptPlayer.listTabs();
    }
    if (this.handles.size === 0 && this.mode === 'window') {
      const win = await Browser.windows.create({url, focused: true});
      tabId = win.tabs?.[0]?.id;
    } else {
      const tab = await Browser.tabs.create({url, active: true});
      tabId = tab.id;
    }
    if (tabId === undefined) {
      throw new Error(t('script.error.openFailed'));
    }
    this.handles.set(handle, tabId);
    return tabId;
  }

  private static async listTabs(): Promise<number[]> {
    try {
      const tabs = await Browser.tabs.query({});
      return tabs.flatMap((tab) => (tab.id === undefined ? [] : [tab.id]));
    } catch {
      return [];
    }
  }

  /**
   * Finds the window that the page opened, e.g. a popup, by its URL. The
   * windows already in use are not considered, as a popup often has the same
   * origin as the page that opened it, nor the ones open before the script
   * started, e.g. the popup that was recorded.
   */
  private async findWindow(statement: RawStatement): Promise<number> {
    const handle = handleOf(statement);
    const used = Array.from(this.handles.values());
    const deadline = Date.now() + WINDOW_WAIT_MSEC;
    for (;;) {
      this.checkNotStopped();
      // eslint-disable-next-line no-await-in-loop
      const tabs = await Browser.tabs.query({});
      const matches = tabs.filter(
        (tab) =>
          tab.id !== undefined &&
          !used.includes(tab.id) &&
          !this.existingTabs.includes(tab.id) &&
          urlMatches(statement, tab.url)
      );
      const match =
        matches.find(
          (tab) =>
            tab.openerTabId !== undefined && used.includes(tab.openerTabId)
        ) ?? matches[0];
      if (match?.id !== undefined) {
        this.handles.set(handle, match.id);
        return match.id;
      }
      if (Date.now() >= deadline) {
        throw new Error(t('script.error.noWindow', {handle}));
      }
      // eslint-disable-next-line no-await-in-loop
      await sleep(WINDOW_POLL_MSEC, this.aborter.signal);
    }
  }

  private async closeWindow(statement: RawStatement): Promise<void> {
    const handle = handleOf(statement);
    const tabId = this.handles.get(handle);
    if (tabId === undefined) {
      throw new Error(t('script.error.noWindow', {handle}));
    }
    this.handles.delete(handle);
    try {
      await Browser.tabs.remove(tabId);
    } catch {
      // Already closed, e.g. by the page itself
    }
  }

  /** Statements that are not run, which includes closing the main window. */
  private static isSkipped(statement: RawStatement): boolean {
    return (
      statement.enabled === false ||
      statement.elementType === ZEST_COMMENT ||
      (statement.elementType === ZEST_CLIENT_WINDOW_CLOSE &&
        handleOf(statement) === DEFAULT_WINDOW_HANDLE)
    );
  }

  /**
   * @param next the statement run after this one, if any.
   */
  private async runStatement(
    statement: RawStatement,
    display: ReplayDisplay,
    next?: RawStatement
  ): Promise<void> {
    this.checkNotStopped();
    switch (statement.elementType) {
      case ZEST_CLIENT_LAUNCH: {
        const tabId = await this.launch(statement);
        this.lastTabId = tabId;
        await waitForTabLoad(tabId, this.aborter.signal);
        this.checkNotStopped();
        return;
      }
      case ZEST_ACTION_SLEEP:
        await sleep(Number(statement.milliseconds) || 0, this.aborter.signal);
        this.checkNotStopped();
        return;
      case ZEST_CLIENT_WINDOW_HANDLE: {
        if (this.handles.size === 0) {
          throw new Error(t('script.error.noLaunch'));
        }
        const mapped = this.handles.get(handleOf(statement));
        if (mapped !== undefined) {
          // Switching back to a window found before
          if (!(await ScriptPlayer.tabExists(mapped))) {
            if (
              next?.elementType === ZEST_CLIENT_WINDOW_CLOSE &&
              handleOf(next) === handleOf(statement)
            ) {
              // Only switched to, to close it, but it was already closed, e.g.
              // by the main window
              return;
            }
            throw new Error(
              t('script.error.noWindow', {handle: handleOf(statement)})
            );
          }
          this.lastTabId = mapped;
          return;
        }
        const tabId = await this.findWindow(statement);
        this.lastTabId = tabId;
        await waitForTabLoad(tabId, this.aborter.signal);
        this.checkNotStopped();
        return;
      }
      case ZEST_CLIENT_WINDOW_CLOSE:
        await this.closeWindow(statement);
        return;
      default:
        break;
    }
    const tabId = this.tabFor(statement);
    this.lastTabId = tabId;
    await waitForTabLoad(tabId, this.aborter.signal);
    const result = await this.sendToTab(tabId, statement, display);
    // A statement that finished after the script was stopped is not a success
    this.checkNotStopped();
    if (!result.ok) {
      throw new Error(
        t(result.errorKey ?? 'script.error.unexpected', result.errorParams)
      );
    }
    await sleep(SETTLE_MSEC, this.aborter.signal);
    this.checkNotStopped();
  }

  // Best effort - the overlay is purely informational
  private async notifyFinished(ok: boolean, message: string): Promise<void> {
    let tabId = this.mainTabId;
    if (tabId === undefined || !(await ScriptPlayer.tabExists(tabId))) {
      tabId = this.lastTabId;
    }
    if (tabId === undefined) {
      return;
    }
    const display: ReplayFinishDisplay = {
      ok,
      message,
      title: t('script.overlayTitle'),
      heading: ok ? t('script.complete') : t('script.failedHeading'),
    };
    try {
      if (!this.stopped) {
        // Only for a short time, as nothing depends on this being shown
        await waitForTabLoad(tabId, undefined, FINISH_WAIT_MSEC);
      }
    } catch {
      // Try to show it anyway
    }
    try {
      await Browser.tabs.sendMessage(tabId, {
        type: REPLAY_FINISHED,
        data: display,
      });
    } catch {
      // Ignore, e.g. the tab has been closed
    }
  }

  /**
   * Runs the statements in order, stopping at the first failure.
   * @returns true if all of the statements ran successfully.
   */
  async play(
    statements: RawStatement[],
    delayMsec: number,
    onState: (position: number, state: StatementState, message?: string) => void
  ): Promise<boolean> {
    this.stopped = false;
    this.aborter = new AbortController();
    this.handles = new Map();
    this.lastTabId = undefined;
    this.existingTabs = [];
    let first = true;
    for (let i = 0; i < statements.length; i += 1) {
      const statement = statements[i];
      if (ScriptPlayer.isSkipped(statement)) {
        onState(i, 'skipped');
      } else {
        onState(i, 'running');
        try {
          const text = summarizeStatement(statement);
          const counts = {position: i + 1, total: statements.length};
          const display: ReplayDisplay = {
            title: t('script.overlayTitle'),
            heading: t('script.step', counts),
            text,
          };
          if (!first && this.stepThrough) {
            // eslint-disable-next-line no-await-in-loop
            await this.waitForNext(statement, text, {
              title: display.title,
              heading: t('script.stepPaused', counts),
              text: t('script.nextStatement', {statement: text}),
              nextLabel: t('script.next'),
              cancelLabel: t('script.cancel'),
            });
          } else if (!first && delayMsec > 0) {
            // eslint-disable-next-line no-await-in-loop
            await sleep(delayMsec, this.aborter.signal);
            this.checkNotStopped();
          }
          first = false;
          // eslint-disable-next-line no-await-in-loop
          await this.runStatement(statement, display, statements[i + 1]);
          onState(i, 'ok');
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          onState(i, 'failed', message);
          // eslint-disable-next-line no-await-in-loop
          await this.notifyFinished(false, message);
          return false;
        }
      }
    }
    await this.notifyFinished(true, t('script.completed'));
    return true;
  }
}

export default ScriptPlayer;
export type {RunMode, StatementState};
