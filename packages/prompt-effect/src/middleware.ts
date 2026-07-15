import type { AskRequest } from "./effects/ask.js";
import type { Session } from "./session.js";

export interface RunContext {
  session: Session;
  input: unknown;
  signal?: AbortSignal;
}

export interface SessionEndContext extends RunContext {
  result: unknown;
}

export type AskNext = (request: AskRequest) => Promise<void>;

export interface Middleware {
  handle?: (request: AskRequest, next: AskNext) => Promise<void>;
  onSessionStart?: (context: RunContext) => void | Promise<void>;
  onSessionEnd?: (context: SessionEndContext) => void | Promise<void>;
}

export function defineMiddleware(middleware: Middleware): Middleware {
  return middleware;
}

export async function invokeSessionStart(
  middleware: readonly Middleware[],
  context: RunContext,
): Promise<void> {
  for (const layer of middleware) {
    await layer.onSessionStart?.(context);
  }
}

export async function invokeSessionEnd(
  middleware: readonly Middleware[],
  context: SessionEndContext,
): Promise<void> {
  for (const layer of middleware) {
    await layer.onSessionEnd?.(context);
  }
}
