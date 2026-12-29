const text = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Firefox, Chrome and Safari each word a request that never got an answer in their own way. */
export const offline = (error: unknown) => /NetworkError|Failed to fetch|Load failed/i.test(text(error));

export const message = (error: unknown) =>
  offline(error) ? "Il servizio non è raggiungibile. Controlla la connessione e riprova." : text(error);
