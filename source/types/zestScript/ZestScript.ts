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
import {profileSync} from '../../utils/profileStorage';

const DEFAULT_STATEMENT_DELAY = 1000;

interface ZestScriptMessage {
  script: string;
  title: string;
  statementCount: number;
}

class ZestScript {
  private zestStatements: string[] = [];

  private curIndex = 1;

  private title: string;

  private statementDelay = 0;

  constructor(title = '') {
    this.title = title;
  }

  addStatement(statement: string): string {
    const zestStatement = JSON.parse(statement);
    zestStatement.index = this.getNextIndex();
    this.zestStatements.push(JSON.stringify(zestStatement));
    return JSON.stringify(zestStatement);
  }

  getNextIndex(): number {
    this.curIndex += 1;
    return this.curIndex - 1;
  }

  reset(): void {
    this.zestStatements = [];
    this.curIndex = 1;
  }

  /**
   * Works out the statements, numbered from 1, that would replace the current
   * ones, without changing the script. Use restoreStatements to apply them
   * once they have been persisted.
   * @throws if the statements are not a list of objects.
   */
  prepareStatements(statements: unknown): {
    statements: string[];
    curIndex: number;
  } {
    if (
      !Array.isArray(statements) ||
      !statements.every(
        (s) => s !== null && typeof s === 'object' && !Array.isArray(s)
      )
    ) {
      throw new Error('The statements must be a list of objects');
    }
    return {
      statements: statements.map((statement, i) =>
        JSON.stringify({...statement, index: i + 1})
      ),
      curIndex: statements.length + 1,
    };
  }

  getStatements(): string[] {
    return [...this.zestStatements];
  }

  getCurIndex(): number {
    return this.curIndex;
  }

  restoreStatements(statements: string[], curIndex: number): void {
    this.zestStatements = statements;
    this.curIndex = curIndex;
  }

  getZestStatementCount(): number {
    return this.zestStatements.length;
  }

  getTitle(): string {
    return this.title;
  }

  toJSON(): string {
    const script: Record<string, unknown> = {
      about:
        'This is a Zest script. For more details about Zest visit https://github.com/zaproxy/zest/',
      zestVersion: '0.3',
      title: this.title,
      description: '',
      prefix: '',
      type: 'StandAlone',
      parameters: {
        tokenStart: '{{',
        tokenEnd: '}}',
        tokens: {},
        elementType: 'ZestVariables',
      },
      statements: this.zestStatements.map((statement) => JSON.parse(statement)),
      authentication: [],
      index: 0,
      enabled: true,
      elementType: 'ZestScript',
    };
    if (this.statementDelay > 0) {
      script.options = {statementDelay: String(this.statementDelay)};
    }
    return JSON.stringify(script, null, 2);
  }

  getZestScript(): Promise<ZestScriptMessage> {
    // A failure to read the settings must reject, not leave the caller waiting
    return profileSync
      .get({
        zapscriptname: this.title,
        zapstatementdelay: DEFAULT_STATEMENT_DELAY,
      })
      .then((items) => {
        this.title = items.zapscriptname as string;
        this.statementDelay = items.zapstatementdelay as number;
        return {
          script: this.toJSON(),
          title: this.title,
          statementCount: this.getZestStatementCount(),
        };
      });
  }
}

export {ZestScript, DEFAULT_STATEMENT_DELAY};
export type {ZestScriptMessage};
