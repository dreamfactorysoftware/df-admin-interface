/** Stored with a key that was made for an agent, so that every page knows it
 *  as one, also before it is connected through a server. */
export const FOR_AGENT = 'For an AI agent';

export const isForAgent = (description?: string | null): boolean =>
  /\bAI (agent|assistant)\b/i.test(description ?? '');
