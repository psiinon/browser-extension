/*
 * Zed Attack Proxy (ZAP) and its related source files.
 *
 * ZAP is an HTTP/HTTPS proxy for assessing web application security.
 *
 * Copyright 2025 The ZAP Development Team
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

function downloadJson(json: string, title: string): void {
  const blob = new Blob([json], {type: 'application/json'});
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = title;
  link.style.display = 'none';

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}

/**
 * Waits for the given time. If a signal is given then it stops waiting as soon
 * as the signal is aborted, so callers should check for that afterwards.
 */
function sleep(msec: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const state: {timer?: ReturnType<typeof setTimeout>; wake?: () => void} =
      {};
    state.wake = (): void => {
      clearTimeout(state.timer);
      resolve();
    };
    state.timer = setTimeout(() => {
      signal?.removeEventListener('abort', state.wake as () => void);
      resolve();
    }, msec);
    signal?.addEventListener('abort', state.wake, {once: true});
  });
}

/**
 * Quotes the text so that it is matched literally by a Java regular
 * expression, the same as Java's Pattern.quote.
 */
function quoteRegex(text: string): string {
  return `\\Q${text.split('\\E').join('\\E\\\\E\\Q')}\\E`;
}

/**
 * Converts the quoted parts (\Q...\E) of a Java regular expression, which
 * JavaScript does not support, into escaped text.
 */
function toJsRegex(pattern: string): string {
  return pattern.replace(/\\Q([\s\S]*?)(?:\\E|$)/g, (_, text: string) =>
    text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  );
}

/** The element as shown to the user, marked if in shadow DOM. */
function describeShadowElement(element: string, shadowPath: unknown): string {
  return Array.isArray(shadowPath) && shadowPath.length > 0
    ? `[Shadow DOM] ${element}`
    : element;
}

export {describeShadowElement, downloadJson, quoteRegex, sleep, toJsRegex};
