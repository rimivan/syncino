import { browser } from 'wxt/browser';

const TRANSIENT_RUNTIME_MESSAGE_ERRORS = [
  'Receiving end does not exist',
  'message port closed',
  'Could not establish connection',
];

function sleep(delayMs: number) {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, delayMs);
  });
}

function getRuntimeMessageError(response: unknown) {
  if (
    typeof response === 'object' &&
    response !== null &&
    'error' in response &&
    typeof (response as { error?: unknown }).error === 'string'
  ) {
    return (response as { error: string }).error;
  }

  return null;
}

export function isTransientRuntimeMessageError(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);

  return TRANSIENT_RUNTIME_MESSAGE_ERRORS.some((snippet) => text.includes(snippet));
}

export async function sendRuntimeMessageWithRetry<TResponse = unknown>(
  message: unknown,
  { attempts = 8, delayMs = 120 }: { attempts?: number; delayMs?: number } = {},
) {
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = (await browser.runtime.sendMessage(message)) as TResponse;
      const responseError = getRuntimeMessageError(response);

      if (responseError) {
        throw new Error(responseError);
      }

      return response;
    } catch (error) {
      lastError = error;

      if (!isTransientRuntimeMessageError(error) || attempt === attempts - 1) {
        throw error;
      }

      await sleep(delayMs);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Unable to deliver the runtime message.');
}
