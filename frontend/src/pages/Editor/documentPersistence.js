import * as Y from 'yjs';
import { readVarString } from 'lib0/decoding';

export const PERSISTENCE_MESSAGE = 4;

// This handler only receives server WebSocket frames. Awareness metadata is
// deliberately ignored: any collaborator can publish arbitrary Awareness fields.
export const createPersistenceTracker = (provider, ydoc) => {
  let checkpoint = null;
  let serverStatus = null;
  let status = 'waiting';
  const listeners = new Set();
  const previousHandler = provider.messageHandlers[PERSISTENCE_MESSAGE];
  const refresh = () => {
    let next;
    if (!provider.wsconnected) next = 'offline';
    else if (serverStatus === 'error') next = 'error';
    else if (serverStatus === 'unverified') next = 'unverified';
    else if (!provider.synced || !checkpoint) next = 'waiting';
    else
      next = Y.equalSnapshots(checkpoint, Y.snapshot(ydoc))
        ? 'saved'
        : 'saving';
    if (next !== status) {
      status = next;
      listeners.forEach((listener) => listener());
    }
  };
  provider.messageHandlers[PERSISTENCE_MESSAGE] = (_encoder, decoder) => {
    try {
      const message = JSON.parse(readVarString(decoder));
      if (message.version !== 1 || !['saved', 'error'].includes(message.status))
        throw new Error('Invalid persistence status');
      if (message.status === 'saved') {
        if (
          typeof message.checkpoint !== 'string' ||
          message.checkpoint.length > 1024 * 1024
        )
          throw new Error('Invalid persistence checkpoint');
        checkpoint = Y.decodeSnapshot(
          Uint8Array.from(atob(message.checkpoint), (character) =>
            character.charCodeAt(0)
          )
        );
      }
      serverStatus = message.status;
    } catch {
      serverStatus = 'unverified';
    }
    refresh();
  };
  const onStatus = ({ status: connectionStatus }) => {
    if (connectionStatus !== 'connected') {
      checkpoint = null;
      serverStatus = null;
    }
    refresh();
  };
  provider.on('status', onStatus);
  provider.on('sync', refresh);
  ydoc.on('update', refresh);
  refresh();
  return {
    getSnapshot: () => status,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy: () => {
      provider.off('status', onStatus);
      provider.off('sync', refresh);
      ydoc.off('update', refresh);
      provider.messageHandlers[PERSISTENCE_MESSAGE] = previousHandler;
      listeners.clear();
    },
  };
};
