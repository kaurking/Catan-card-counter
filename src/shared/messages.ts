import type { LogRow } from './types';

/** Content script -> extension: new or changed rows. */
export interface RowsMessage {
  type: 'ccc/rows';
  gameId: string;
  rows: LogRow[];
}

/** Content script -> extension: a different game started in this tab; drop old rows. */
export interface ResetMessage {
  type: 'ccc/reset';
  gameId: string;
}

/** Extension -> content script: send every row captured so far. */
export interface GetAllMessage {
  type: 'ccc/getAll';
}

/** Extension -> content script: the user says a new game started; forget old rows. */
export interface ResetGameMessage {
  type: 'ccc/resetGame';
}

export interface GetAllResponse {
  gameId: string;
  rows: LogRow[];
}

export type ContentMessage = RowsMessage | ResetMessage;
export type PanelMessage = GetAllMessage | ResetGameMessage;
