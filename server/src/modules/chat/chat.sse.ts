import type { Response } from 'express';
import type { ChatStreamEvent } from './chat.types.js';

export interface SseWriter {
  send(event: ChatStreamEvent): void;
  /** Writes the `[DONE]` sentinel and closes the stream. */
  close(): void;
}

/** Switches the response into a Server-Sent Events stream and returns a writer for `data:` frames. */
export const openSseStream = (res: Response): SseWriter => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();

  // `compression` style middlewares add flush(); it is not part of express' Response type.
  const flushable = res as Response & { flush?: () => void };

  return {
    send(event) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
      flushable.flush?.();
    },
    close() {
      res.write('data: [DONE]\n\n');
      res.end();
    },
  };
};
