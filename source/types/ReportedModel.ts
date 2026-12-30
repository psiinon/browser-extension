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
import {ElementLocator} from './zestScript/ZestStatement';
import {
  getAttr,
  getAttrNS,
  getId,
  getLocalName,
  getNamespaceURI,
  getNodeName,
  getTagName,
  getTextContent,
  hasAttr,
} from '../utils/domProperties';
import {SVG_NAMESPACE, XLINK_NAMESPACE} from '../utils/constants';

/** Tells whether the element is an SVG A element, a link if it has an href. */
function isSvgLink(element: Element): boolean {
  return (
    getNamespaceURI(element) === SVG_NAMESPACE && getLocalName(element) === 'a'
  );
}

/**
 * Gets the href of a link (e.g. AREA or SVG A element), SVG A elements might use the deprecated
 * xlink:href.
 */
function getLinkHref(element: Element): string | null {
  return (
    getAttr(element, 'href') ?? getAttrNS(element, XLINK_NAMESPACE, 'href')
  );
}

/**
 * Resolves the given (possibly relative) href against the base URI, so that ZAP gets the full URL
 * as it does for HTML A elements. The href is returned as is if it can not be resolved.
 */
function resolveHref(href: string, baseUri: string): string {
  try {
    return new URL(href, baseUri).toString();
  } catch {
    return href;
  }
}

interface InteractableState {
  visible: boolean;
  enabled: boolean;
  pointer: boolean;
}

class ReportedObject {
  public timestamp: number;

  public type: string;

  public tagName: string;

  public id: string;

  public nodeName: string;

  public url: string;

  public href: string | null;

  public text: string | null;

  public constructor(
    type: string,
    tagName: string,
    id: string,
    nodeName: string,
    text: string | null,
    url: string
  ) {
    this.timestamp = Date.now();
    this.type = type;
    this.tagName = tagName;
    this.id = id;
    this.nodeName = nodeName;
    this.text = text;
    this.url = url;
  }

  public toString(): string {
    return JSON.stringify(this);
  }

  public toShortString(): string {
    return JSON.stringify(this);
  }

  // Use this for tests
  public toNonTimestampString(): string {
    return JSON.stringify(this, function replacer(k: string, v: string) {
      if (k === 'timestamp') {
        return undefined;
      }
      return v;
    });
  }
}

class ReportedStorage extends ReportedObject {
  public toShortString(): string {
    return JSON.stringify(this, function replacer(k: string, v: string) {
      if (
        k === 'href' ||
        k === 'timestamp' ||
        (k === 'url' && !(this.type === 'cookies'))
      ) {
        // Storage events are not time or URL specific
        return undefined;
      }
      return v;
    });
  }
}

class ReportedElement extends ReportedObject {
  public tagType: string | null;

  public formId: number | null;

  public interactable: InteractableState | undefined;

  public elementLocator: ElementLocator | undefined;

  public constructor(element: Element, url: string, type = 'nodeAdded') {
    const tagName = getTagName(element);
    super(
      type,
      tagName,
      getId(element),
      getNodeName(element),
      getTextContent(element),
      url
    );
    if (tagName === 'A' || tagName === 'AREA') {
      // This gets the full URL rather than a relative one
      const a = element as HTMLAnchorElement | HTMLAreaElement;
      this.href = a.toString();
    } else if (tagName === 'FORM') {
      this.formId = Array.prototype.slice.call(document.forms).indexOf(element);
    } else if (tagName === 'INPUT') {
      // Capture extra useful info for input elements
      const input: HTMLInputElement = element as HTMLInputElement;
      this.tagType = input.type;
      this.text = input.value;
      const {form} = input;
      if (form) {
        // This will not work if form tags are not used
        this.formId = Array.prototype.slice.call(document.forms).indexOf(form);
      }
    } else if (tagName === 'TEXTAREA') {
      const textarea: HTMLTextAreaElement = element as HTMLTextAreaElement;
      this.text = textarea.value;
      const {form} = textarea;
      if (form) {
        this.formId = Array.prototype.slice.call(document.forms).indexOf(form);
      }
    } else if (tagName === 'SELECT') {
      const select: HTMLSelectElement = element as HTMLSelectElement;
      this.text = select.value;
      const {form} = select;
      if (form) {
        this.formId = Array.prototype.slice.call(document.forms).indexOf(form);
      }
    } else if (isSvgLink(element)) {
      const href = getLinkHref(element);
      if (href !== null) {
        this.href = resolveHref(href, element.baseURI);
      }
    } else if (hasAttr(element, 'href')) {
      // Not resolved, ZAP would request it, the href of other elements (e.g. SVG use or image)
      // is usually a resource, not a page.
      this.href = getAttr(element, 'href');
    }
  }

  public toShortString(): string {
    return JSON.stringify(this, function replacer(k: string, v: string) {
      if (k === 'timestamp' || k === 'interactable' || k === 'elementLocator') {
        // No point reporting the same element lots of times
        return undefined;
      }
      return v;
    });
  }
}

class ReportedEvent {
  public timestamp: number;

  public eventName: string;

  public url: string;

  public count: number;

  public constructor(eventName: string) {
    this.timestamp = Date.now();
    this.eventName = eventName;
    this.url = window.location.href;
    this.count = 1;
  }

  public toString(): string {
    return JSON.stringify(this);
  }
}

export {
  ReportedElement,
  ReportedObject,
  ReportedStorage,
  ReportedEvent,
  getLinkHref,
  isSvgLink,
};
export type {InteractableState};
