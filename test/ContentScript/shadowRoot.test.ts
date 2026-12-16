/**
 * @jest-environment jsdom
 */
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
import {getShadowRoot} from '../../source/ContentScript/util';
import {attachRoot, installClosedRoots} from './shadowMocks';

const closedRoots = installClosedRoots();

beforeEach(() => {
  document.body.innerHTML = '';
});

test('gets the closed root of a host in the document', () => {
  // Given
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = attachRoot(closedRoots, host, 'closed');
  // When / Then
  expect(getShadowRoot(host)).toBe(root);
});

test('gets the closed root of a host in a frame', () => {
  // Given: the elements of the frame are of another realm
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  const frameDocument = frame.contentDocument as Document;
  const host = frameDocument.createElement('div');
  frameDocument.body.appendChild(host);
  const root = attachRoot(closedRoots, host, 'closed');
  expect(host instanceof HTMLElement).toBe(false);
  // When / Then
  expect(getShadowRoot(host)).toBe(root);
});
